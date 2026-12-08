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
    const token = raw?.data?.token || raw?.token || raw?.access_token || raw?.data?.access_token;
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

  // Fetch pickup addresses from BookMyDocket and use the default one
  let pickupAddressId = order.pickupAddressId || order.pickup?.pickupAddressId;
  let pickupAddress = null;
  try {
    const pickupResult = await getPickupAddresses();
    if (pickupResult.ok && pickupResult.addresses?.length > 0) {
      const defaultAddr = pickupResult.addresses.find(a => a.is_default) || pickupResult.addresses[0];
      pickupAddressId = defaultAddr.id || pickupAddressId;
      pickupAddress = {
        name: defaultAddr.name || defaultAddr.contact_name || 'Store',
        phone: String(defaultAddr.phone || defaultAddr.contact_phone || '').replace(/\D/g, '').slice(-10),
        address: defaultAddr.address || defaultAddr.address_line1 || '',
        city: defaultAddr.city || '',
        state: defaultAddr.state || '',
        pincode: String(defaultAddr.pincode || defaultAddr.pin_code || '').slice(0, 6),
        country: 'India',
      };
    }
  } catch (e) {
    console.warn('[BookMyDocket] Could not fetch pickup addresses:', e?.message);
  }

  // Fallback: build pickup address from order data if not fetched
  if (!pickupAddress) {
    const pickupInfo = order.pickup || {};
    const ship = order.shipping || {};
    const storePincode = order.storePincode || pickupInfo.pincode || String(ship.pincode || '').slice(0, 6);
    pickupAddress = {
      name: pickupInfo.sellerName || order.storeName || 'Store',
      phone: pickupInfo.phone || String((order.customer || {}).phone || '').replace(/\D/g, '').slice(-10),
      address: pickupInfo.address || ship.address || '',
      city: pickupInfo.city || ship.city || '',
      state: pickupInfo.state || ship.state || '',
      pincode: storePincode,
      country: 'India',
    };
  }

  // Build delivery address - ensure all required fields
  const ship = order.shipping || {};
  const customer = order.customer || {};
  const deliveryAddress = {
    name: customer.name || 'Customer',
    phone: String(customer.phone || '').replace(/\D/g, '').slice(-10),
    email: customer.email || '',
    address: ship.address || '',
    city: ship.city || '',
    state: ship.state || '',
    pincode: String(ship.pincode || '').slice(0, 6),
    country: 'India',
  };

  // Validate required delivery address fields
  if (!deliveryAddress.name || deliveryAddress.name === 'Customer') {
    console.warn('[BookMyDocket] Missing customer name, using fallback');
  }
  if (!deliveryAddress.phone || deliveryAddress.phone.length < 10) {
    console.warn('[BookMyDocket] Missing/invalid customer phone');
  }
  if (!deliveryAddress.address) {
    console.warn('[BookMyDocket] Missing delivery address');
  }
  if (!deliveryAddress.city) {
    console.warn('[BookMyDocket] Missing delivery city');
  }
  if (!deliveryAddress.state) {
    console.warn('[BookMyDocket] Missing delivery state');
  }
  if (!deliveryAddress.pincode || deliveryAddress.pincode.length !== 6) {
    console.warn('[BookMyDocket] Missing/invalid delivery pincode');
  }

  // Calculate weight in grams from items
  const weightGrams = Math.max(1, (order.items || []).reduce((s, it) => s + (Number(it.qty) || 1), 0) * 500);

  const payload = {
    order_id: order.id,
    order_value: Number(order.total) || 0,
    payment_mode: String(order.payment?.mode || '').toLowerCase() === 'cod' ? 'cod' : 'prepaid',
    weight: weightGrams,
    length: 15,
    breadth: 10,
    height: 5,
    pickup_address_id: pickupAddressId || undefined,
    pickup_address: pickupAddress || undefined,
    delivery_address: deliveryAddress,
    products: (order.items || []).map((it) => ({
      name: it.name,
      quantity: Number(it.qty) || 1,
      price: Number(it.price) || 0,
      sku: it.sku || it.id || undefined,
      hsn: it.hsn || undefined,
    })),
  };

  // Remove undefined fields
  Object.keys(payload).forEach((k) => payload[k] === undefined && delete payload[k]);
  if (payload.pickup_address) Object.keys(payload.pickup_address).forEach((k) => payload.pickup_address[k] === undefined && delete payload.pickup_address[k]);
  if (payload.delivery_address) Object.keys(payload.delivery_address).forEach((k) => payload.delivery_address[k] === undefined && delete payload.delivery_address[k]);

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
    return { ok: true, awb: String(awb), labelUrl: String(labelUrl), courier: d.courier_name || '', serviceName: d.service_name || '', status: d.status || '', raw };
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
    const res = await fetch(`${BASE}/api/v1/shipments/track`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ awb_number: wbn }) });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    const d = raw?.data || {};
    const status = d.current_status || d.status || '';
    const scans = (d.timeline || []).map((s) => ({ status: s.status || '', detail: s.details || s.activity || '', location: s.location || '', time: s.timestamp || '' }));
    return { ok: true, awb: d.awb_number || wbn, orderId: d.order_id || '', status: String(status), storeStatus: mapToStoreStatus(status), scans, lastScan: scans[0] || null, expectedDelivery: null, trackingUrl: d.tracking_url || '', courier: d.courier_name || '', origin: d.origin || {}, destination: d.destination || {}, raw };
  } catch (err) {
    return { ok: false, error: err.message || 'Network error' };
  }
}

export async function cancelShipment(awb, reason = 'Cancelled via API') {
  const wbn = String(awb || '').trim();
  if (!wbn) return { ok: false, error: 'awb required' };
  if (!isConfigured()) return { ok: false, error: 'BookMyDocket not configured', configured: false };
  const t = await getToken();
  if (!t) return { ok: false, error: 'BookMyDocket login failed' };
  try {
    const res = await fetch(`${BASE}/api/v1/shipments/cancel`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ awb_number: wbn, reason }) });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    return { ok: true, raw };
  } catch (err) {
    return { ok: false, error: err.message || 'Network error' };
  }
}

export async function getPickupAddresses() {
  if (!isConfigured()) return { ok: false, error: 'BookMyDocket not configured', configured: false };
  const t = await getToken();
  if (!t) return { ok: false, error: 'BookMyDocket login failed' };
  try {
    const res = await fetch(`${BASE}/api/v1/pickup-addresses/list`, { method: 'GET', headers: authHeaders() });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    return { ok: true, addresses: raw?.data?.addresses || [], raw };
  } catch (err) {
    return { ok: false, error: err.message || 'Network error' };
  }
}

export async function getWalletBalance() {
  if (!isConfigured()) return { ok: false, error: 'BookMyDocket not configured', configured: false };
  const t = await getToken();
  if (!t) return { ok: false, error: 'BookMyDocket login failed' };
  try {
    const res = await fetch(`${BASE}/api/v1/wallet/balance`, { method: 'GET', headers: authHeaders() });
    const raw = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: raw?.message || raw?.error || `HTTP ${res.status}` };
    return { ok: true, balance: raw?.data?.balance || 0, isBookingAllowed: raw?.data?.is_booking_allowed || false, raw };
  } catch (err) {
    return { ok: false, error: err.message || 'Network error' };
  }
}

export function mapToStoreStatus(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('delivered')) return 'delivered';
  if (s.includes('cancel') || s.includes('rto')) return 'cancelled';
  if (s.includes('manifest') || s.includes('pickup') || s.includes('transit') || s.includes('shipped')) return 'shipped';
  return 'new';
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
    weight: Math.round((options.weight || 0.5) * 1000),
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
      estimatedDays: '5-7 Days',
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