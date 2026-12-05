// api/bookmydocket/rate.js
import { checkServiceability, isConfigured } from '../../shared/bookmydocket.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { pincode, weightGrams = 500, paymentMode = 'prepaid', orderValue = 0, pickupPincode = null } = req.body || {};

  const pin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(pin)) return res.status(400).json({ ok: false, error: 'Invalid pincode' });

  if (!isConfigured()) return res.json({ ok: false, configured: false, error: 'BookMyDocket not connected' });

  try {
    const result = await checkServiceability(pin, {
      pickupPincode: pickupPincode || pin,
      weight: Math.max(0.5, weightGrams / 1000),
      paymentMode,
      shipmentValue: orderValue,
    });

    if (!result.ok) return res.json({ ok: false, serviceable: false, error: result.error });

    // Use BookMyDocket's actual rates (from available_services)
    if (result.shippingCost != null) {
      return res.json({
        ok: true,
        serviceable: true,
        shippingCost: result.shippingCost,
        expectedDelivery: result.estimatedDays || null,
        via: result.courier || 'BookMyDocket',
        raw: result.raw,
      });
    }

    // No service available
    return res.json({ ok: false, serviceable: false, error: 'No courier service available for this route' });
  } catch (err) {
    console.error('bookmydocket rate error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Rate check failed' });
  }
}