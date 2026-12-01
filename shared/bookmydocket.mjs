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
  const payload = {
    order_id: order.id,
    consignee: {
      name: order.customer?.name || 'Customer',
      phone: String(order.customer?.phone || '').replace(/\D/g, '').slice(-10),
      address: ship.address || '',
      city: ship.city || '',
      state: ship.state || '',
      pincode: String(ship.pincode || '').slice(0, 6),
    },
    pickup: {
      name: pickup.sellerName || order.storeName || 'Store',
      address: pickup.address || ship.address || '',
      city: pickup.city || ship.city || '',
      pincode: pickup.pincode || String(ship.pincode || '').slice(0, 6),
      phone: pickup.phone || String(order.customer?.phone || '').replace(/\D/g, '').slice(-10),
    },
    package: {
      description: (items || 'Apparel').slice(0, 180),
      weight: '0.5',
      payment_mode: String(order.payment?.mode || '').toLowerCase() === 'cod' ? 'COD' : 'Prepaid',
      cod_amount: String(order.payment?.mode || '').toLowerCase() === 'cod' ? String(order.total || 0) : '0',
      declared_value: String(order.total || 0),
    },
  };
  try {
    const res = await fetch(`${BASE}/api/v1/shipments/book`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(payload) });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}`, raw };
    const awb = raw?.awb || raw?.tracking_number || raw?.data?.awb || raw?.data?.tracking_number || '';
    const labelUrl = raw?.label_url || raw?.labelUrl || raw?.data?.label_url || '';
    if (!awb) return { ok: false, error: 'No AWB in response', raw };
    return { ok: true, awb: String(awb), labelUrl: String(labelUrl), raw };
  } catch (err) {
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
    const status = raw?.status || raw?.current_status || raw?.data?.status || '';
    return { ok: true, awb: wbn, status: String(status), storeStatus: mapToStoreStatus(status), scans: raw?.scans || raw?.data?.scans || [], lastScan: null, expectedDelivery: raw?.expected_delivery || null };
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

export async function checkServiceability(pincode) {
  const pin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(pin)) return { ok: false, serviceable: false, error: 'pincode must be 6 digits' };
  if (!isConfigured()) return { ok: false, serviceable: false, configured: false, error: 'BookMyDocket not configured' };
  const t = await getToken();
  if (!t) return { ok: false, serviceable: false, error: 'BookMyDocket login failed' };
  try {
    const res = await fetch(`${BASE}/api/v1/shipments/check-serviceability`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ pincode: pin }) });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, serviceable: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    return { ok: true, serviceable: true, raw };
  } catch (err) {
    return { ok: false, serviceable: false, error: err.message || 'Network error' };
  }
}
