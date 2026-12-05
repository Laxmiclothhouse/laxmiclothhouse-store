// shared/bookmydocket.mjs
const BASE = String(process.env.BOOKMYDOCKET_API_BASE || 'https://www.bookmydocket.com').replace(/\/+$/, '');

export const API_BASE = BASE;

export function isConfigured() {
  return Boolean(String(process.env.BOOKMYDOCKET_EMAIL || '').trim() && String(process.env.BOOKMYDOCKET_PASSWORD || '').trim());
}

let _token = null;
let _tokenAt = 0;
const TOKEN_TTL = 23 * 60 * 60 * 1000;

async function login() {
  const email = String(process.env.BOOKMYDOCKET_EMAIL || '').trim();
  const password = String(process.env.BOOKMYDOCKET_PASSWORD || '').trim();
  if (!email || !password) return { ok: false, error: 'BookMyDocket credentials not configured' };
  try {
    const res = await fetch(`${BASE}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || `HTTP ${res.status}` };
    const token = raw?.token || raw?.access_token || raw?.data?.token || raw?.data?.access_token;
    if (!token) return { ok: false, error: 'No token in login response' };
    _token = token;
    _tokenAt = Date.now();
    return { ok: true, token };
  } catch (err) {
    return { ok: false, error: err.message || 'Login failed' };
  }
}

async function getToken() {
  if (_token && Date.now() - _tokenAt < TOKEN_TTL) return _token;
  const r = await login();
  return r.ok ? r.token : null;
}

function authHeaders(extra = {}) {
  return { Authorization: `Bearer ${_token}`, Accept: 'application/json', 'Content-Type': 'application/json', ...extra };
}

export async function createShipment(order, pickup = {}) {
  if (!isConfigured()) return { ok: false, error: 'BookMyDocket not configured' };
  const t = await getToken();
  if (!t) return { ok: false, error: 'BookMyDocket login failed' };
  const ship = order.shipping || {};
  const items = (order.items || []).map((it) => `${it.name}${(it.colorName || it.color) ? ` (${it.colorName || it.color})` : ''} x${it.qty}`).join(', ');
  const pickupInfo = order.pickup || {};
  const pickupAddress = {
    name: pickupInfo.sellerName || order.storeName || 'Store',
    phone: pickupInfo.phone || String(order.customer?.phone || '').replace(/\D/g, '').slice(-10),
    address: pickupInfo.address || ship.address || '',
    city: pickupInfo.city || ship.city || '',
    state: pickupInfo.state || ship.state || '',
    pincode: pickupInfo.pincode || String(ship.pincode || '').slice(0, 6),
  };
  const payload = {
    order_id: order.id,
    order_value: Number(order.total) || 0,
    payment_mode: String(order.payment?.mode || '').toLowerCase() === 'cod' ? 'COD' : 'Prepaid',
    weight: Math.max(1, (order.items || []).reduce((s, it) => s + (Number(it.qty) || 1), 0) * 500 || 500),
    pickup_address: pickupAddress,
    delivery_address: {
      name: order.customer?.name || 'Customer',
      phone: String(order.customer?.phone || '').replace(/\D/g, '').slice(-10),
      address: ship.address || '',
      city: ship.city || '',
      state: ship.state || '',
      pincode: String(ship.pincode || '').slice(0, 6),
    },
    products: (order.items || []).map((it) => ({ name: it.name, quantity: Number(it.qty) || 1, price: Number(it.price) || 0 })),
  };
  try {
    console.log('[BookMyDocket] createShipment payload:', JSON.stringify(payload, null, 2));
    const res = await fetch(`${BASE}/api/v1/shipments/book`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(payload) });
    const text = await res.text();
    console.log('[BookMyDocket] createShipment response:', res.status, text);
    let raw;
    try { raw = JSON.parse(text); } catch { raw = { rawText: text }; }
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}`, raw };
    const d = raw?.data || {};
    const awb = d.awb_number || '';
    const labelUrl = d.label_url || d.tracking_url || '';
    if (!awb) return { ok: false, error: 'No AWB in response', raw };
    return { ok: true, awb: String(awb), labelUrl: String(labelUrl), courier: d.courier_name || '', raw };
  } catch (err) {
    console.error('[BookMyDocket] createShipment error:', err);
    return { ok: false, error: err.message || 'Network error' };
  }
}

export async function trackByAwb(awb) {
  const wbn = String(awb || '').trim();
  if (!wbn) return { ok: false, error: 'awb required' };
  if (!isConfigured()) return { ok: false, error: 'BookMyDocket not configured', configured: false };
  const t = await getToken();
  if (!t) return { ok: false, error: 'BookMyDocket login failed' };
  try {
    const res = await fetch(`${BASE}/api/v1/shipments/track`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ awb: wbn }) });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    const d = raw?.data || {};
    const status = d.current_status || d.status || '';
    const scans = (d.scans || []).map((s) => ({ status: s.status || '', detail: s.activity || '', location: s.location || '', time: s.timestamp || '' }));
    return { ok: true, awb: d.awb_number || wbn, status: String(status), storeStatus: mapToStoreStatus(status), scans, lastScan: scans[0] || null, expectedDelivery: null, trackingUrl: d.tracking_url || '' };
  } catch (err) {
    return { ok: false, error: err.message || 'Network error' };
  }
}

export async function cancelShipment(awb) {
  const wbn = String(awb || '').trim();
  if (!wbn) return { ok: false, error: 'awb required' };
  if (!isConfigured()) return { ok: false, error: 'BookMyDocket not configured', configured: false };
  const t = await getToken();
  if (!t) return { ok: false, error: 'BookMyDocket login failed' };
  try {
    const res = await fetch(`${BASE}/api/v1/shipments/cancel`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ awb: wbn }) });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    return { ok: true, raw };
  } catch (err) {
    return { ok: false, error: err.message || 'Network error' };
  }
}

export function mapToStoreStatus(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('delivered')) return 'delivered';
  if (s.includes('cancel') || s.includes('rto')) return 'cancelled';
  return 'shipped';
}

export async function checkServiceability(pincode, options = {}) {
  const pin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(pin)) return { ok: false, serviceable: false, error: 'pincode must be 6 digits' };
  if (!isConfigured()) return { ok: false, serviceable: false, configured: false, error: 'BookMyDocket not configured' };
  const t = await getToken();
  if (!t) return { ok: false, serviceable: false, error: 'BookMyDocket login failed' };
  const payload = {
    pickup_pincode: options.pickupPincode || pin,
    delivery_pincode: pin,
    weight: Math.round((options.weight || 0.5) * 1000), // convert kg to grams
    length: 15,
    breadth: 10,
    height: 5,
    payment_mode: options.paymentMode || 'prepaid',
    shipment_value: options.shipmentValue || 0,
  };
  try {
    const res = await fetch(`${BASE}/api/v1/shipments/check-serviceability`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(payload) });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, serviceable: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    const services = raw?.data?.available_services || [];
    if (services.length === 0) return { ok: true, serviceable: false, error: 'No courier service available for this route', raw };
    // Pick service with best (lowest) delivery days, then by cost
    const parseDays = (s) => {
      const m = String(s.estimated_delivery_days || '').match(/(\d+)/);
      return m ? parseInt(m[1], 10) : 99;
    };
    const best = services.reduce((a, b) => {
      const daysA = parseDays(a);
      const daysB = parseDays(b);
      if (daysA !== daysB) return daysA < daysB ? a : b;
      return Number(a.total) < Number(b.total) ? a : b;
    });
    return {
      ok: true,
      serviceable: true,
      shippingCost: Math.round(Number(best.total)),
      courier: best.courier_name,
      serviceName: best.service_name,
      estimatedDays: '5-7 Days', // Fixed delivery estimate
      rate: Number(best.rate),
      codCharges: Number(best.cod_charges),
      gst: Number(best.gst),
      zone: best.zone,
      raw,
    };
  } catch (err) {
    return { ok: false, serviceable: false, error: err.message || 'Network error' };
  }
}
