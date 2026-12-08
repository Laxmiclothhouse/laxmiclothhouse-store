// api/bookmydocket/index.js
import { createShipment, trackByAwb, cancelShipment, isConfigured, mapToStoreStatus } from '../../shared/bookmydocket.mjs';
import { getOrdersDoc, patchOrdersDoc } from '../../shared/firestoreRest.mjs';

const readBody = async (req) => {
  try { return req.body || {}; } catch {}
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '') || '{}');
  } catch { return {}; }
};

async function handleShipment(req, res) {
  const { order, pickup } = await readBody(req);
  if (!order?.id) return res.status(400).json({ error: 'order required' });
  if (!isConfigured()) return res.json({ ok: false, configured: false, error: 'BookMyDocket not connected' });
  // Attach store pincode to order for pickup address
  if (pickup?.storePincode) order.storePincode = pickup.storePincode;
  // Attach pickup details from admin settings
  if (pickup?.pickupAddress || pickup?.pickupName) {
    order.pickup = {
      ...(order.pickup || {}),
      sellerName: pickup.pickupName || order.storeName || 'Store',
      phone: pickup.pickupPhone || '',
      address: pickup.pickupAddress || '',
      city: pickup.pickupCity || '',
      state: pickup.pickupState || '',
      pincode: pickup.pickupPincode || pickup.storePincode || '',
      pickupAddressId: order.pickupAddressId,
    };
  }
  // If no pickup address ID on order, try to fetch and use default
  if (!order.pickupAddressId) {
    const pickupResult = await import('../../shared/bookmydocket.mjs').then(m => m.getPickupAddresses());
    if (pickupResult.ok && pickupResult.addresses?.length > 0) {
      const defaultAddr = pickupResult.addresses.find(a => a.is_default) || pickupResult.addresses[0];
      order.pickupAddressId = defaultAddr.id;
      console.log('[BookMyDocket] Using pickup address:', defaultAddr.id);
    }
  }
  try {
    const result = await createShipment(order, pickup || {});
    if (!result.ok) return res.status(502).json({ ok: false, configured: true, error: result.error });
    return res.json({ ok: true, configured: true, awb: result.awb, waybill: result.awb, labelUrl: result.labelUrl, courier: result.courier, serviceName: result.serviceName });
  } catch (err) { console.error('bookmydocket shipment error:', err); return res.status(500).json({ ok: false, error: err?.message || 'Failed' }); }
}

async function handleCancel(req, res) {
  const { awb, reason } = await readBody(req);
  if (!awb) return res.status(400).json({ ok: false, error: 'awb required' });
  if (!isConfigured()) return res.json({ ok: false, configured: false, error: 'BookMyDocket not connected' });
  try {
    const result = await cancelShipment(awb, reason || 'Cancelled by admin');
    if (!result.ok) return res.status(502).json({ ok: false, configured: true, error: result.error });
    return res.json({ ok: true, configured: true, ...result });
  } catch (err) { console.error('bookmydocket cancel error:', err); return res.status(500).json({ ok: false, error: err?.message || 'Failed' }); }
}

async function handleTrack(req, res) {
  const awb = String(req.query.awb || '').trim();
  if (!awb) return res.status(400).json({ ok: false, error: 'awb required' });
  if (!isConfigured()) return res.json({ ok: false, configured: false, error: 'BookMyDocket not connected' });
  try {
    const result = await trackByAwb(awb);
    if (!result.ok) return res.status(404).json(result);
    return res.json(result);
  } catch (err) { return res.status(500).json({ ok: false, error: 'Tracking failed' }); }
}

async function handleWebhook(req, res) {
  try {
    let body = await readBody(req);
    const waybill = String(body.awb || body.waybill || body.tracking_number || '').trim();
    const status = String(body.status || body.current_status || '').trim();
    if (!waybill) return res.json({ ok: true, ignored: 'no waybill' });
    if (!isConfigured()) return res.json({ ok: true, ignored: 'not configured' });
    const track = await trackByAwb(waybill);
    const ordersDoc = await getOrdersDoc();
    if (!ordersDoc.ok) return res.json({ ok: true, ignored: 'no orders doc' });
    const orders = ordersDoc.data || [];
    const idx = orders.findIndex((o) => String(o.trackingNo || '').trim() === waybill);
    if (idx === -1) return res.json({ ok: true, ignored: 'order not found' });
    const order = orders[idx];
    const now = new Date().toISOString();
    const target = track.ok ? track.storeStatus : mapToStoreStatus(status);
    const next = [...orders];
    const updated = { ...order, courier: order.courier || 'BookMyDocket', delhivery: { ...(order.delhivery || {}), awb: waybill, status: track.ok ? track.status : status, lastSyncedAt: now } };
    if (target === 'delivered' && order.status !== target) {
      updated.status = target;
      updated.statusHistory = [...(order.statusHistory || []), { status: target, label: 'Delivered', by: { name: 'BookMyDocket (auto)', role: 'courier' }, note: 'Auto-synced', at: now }];
    }
    next[idx] = updated;
    const write = await patchOrdersDoc(next);
    return res.json({ ok: true, order: order.id, status: updated.status, written: write.written });
  } catch (err) { return res.json({ ok: true, ignored: 'error' }); }
}

export default async function handler(req, res) {
  const action = String(req.query.action || '').toLowerCase();
  if (req.method === 'GET' && action === 'track') return handleTrack(req, res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  switch (action) {
    case 'create-shipment': return handleShipment(req, res);
    case 'cancel-shipment': return handleCancel(req, res);
    case 'webhook': return handleWebhook(req, res);
    default: return res.status(400).json({ error: 'Unknown action' });
  }
}
