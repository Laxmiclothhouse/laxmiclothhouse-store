export async function fetchBookMyDocketTrack(awb) {
  try {
    const res = await fetch(`/api/bookmydocket?action=track&awb=${encodeURIComponent(String(awb || '').trim())}`);
    const data = await res.json();
    return { ...data, http: res.status };
  } catch {
    return { ok: false, configured: true, error: 'Network error while fetching tracking' };
  }
}

export async function bookBookMyDocketShipment(order, settings = {}) {
  try {
    const res = await fetch('/api/bookmydocket?action=create-shipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order, pickup: { storePincode: settings.storePincode, pickupName: settings.pickupName, pickupPhone: settings.pickupPhone, pickupAddress: settings.pickupAddress, pickupCity: settings.pickupCity, pickupState: settings.pickupState, pickupPincode: settings.pickupPincode, preferredCourier: settings.preferredCourier } }),
    });
    const data = await res.json();
    return { ...data, http: res.status };
  } catch {
    return { ok: false, configured: true, error: 'Network error while booking the shipment' };
  }
}

export function isBookMyDocketOrder(order) {
  const o = order || {};
  return /bookmydocket/i.test(String(o.courier || ''));
}

export async function cancelBookMyDocketShipment(awb, reason = 'Cancelled by admin') {
  try {
    const res = await fetch('/api/bookmydocket?action=cancel-shipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ awb, reason }),
    });
    const data = await res.json();
    return { ...data, http: res.status };
  } catch {
    return { ok: false, configured: true, error: 'Network error while cancelling shipment' };
  }
}

export function scansStale(order) {
  const t = order?.delhivery?.lastSyncedAt;
  if (!t) return true;
  return Date.now() - new Date(t).getTime() > 10 * 60 * 1000;
}
