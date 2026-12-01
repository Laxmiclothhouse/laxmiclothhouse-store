export async function fetchBookMyDocketTrack(awb) {
  try {
    const res = await fetch(`/api/bookmydocket?action=track&awb=${encodeURIComponent(String(awb || '').trim())}`);
    const data = await res.json();
    return { ...data, http: res.status };
  } catch {
    return { ok: false, configured: true, error: 'Network error while fetching tracking' };
  }
}

export async function bookBookMyDocketShipment(order) {
  try {
    const res = await fetch('/api/bookmydocket?action=create-shipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order }),
    });
    const data = await res.json();
    return { ...data, http: res.status };
  } catch {
    return { ok: false, configured: true, error: 'Network error while booking the shipment' };
  }
}

export function isBookMyDocketOrder(order) {
  const o = order || {};
  return /bookmydocket/i.test(String(o.courier || '')) || Boolean(o.delhivery?.awb && /bookmydocket/i.test(String(o.courier || '')));
}
