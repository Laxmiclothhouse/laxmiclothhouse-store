// api/bookmydocket/rate.js
import { checkServiceability, isConfigured } from '../../shared/bookmydocket.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { pincode, weightGrams = 500, paymentMode = 'prepaid', orderValue = 0, rateCard = null, pickupPincode = null, state = '' } = req.body || {};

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

    // If BookMyDocket returned actual rates, use them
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

    // Fallback: rate card (if configured)
    let shippingCost = null;
    if (rateCard && rateCard.zones) {
      const zones = rateCard.zones;
      let zone = zones[`pin:${pin}`];
      if (!zone) zone = zones[String(state).toLowerCase()];
      if (!zone) zone = zones['default'];
      if (zone) {
        const kg = Math.max(0.5, weightGrams / 1000);
        const slabs = Math.ceil(kg / 0.5);
        shippingCost = Number(zone.same || 0) + (slabs - 1) * Number(zone.per500g || 0);
        if (String(paymentMode).toLowerCase() === 'cod') shippingCost += Number(zone.codExtra || 0);
        if (Number(zone.minCharge || 0) > shippingCost) shippingCost = Number(zone.minCharge);
        if (Number(zone.freeAbove || 0) > 0 && orderValue >= Number(zone.freeAbove)) shippingCost = 0;
        shippingCost = Math.round(shippingCost);
      }
    }

    // Final fallback: weight-based estimate
    if (shippingCost === null) {
      const kg = Math.max(0.5, weightGrams / 1000);
      let base = 0;
      if (kg <= 0.5) base = 40;
      else if (kg <= 1) base = 55;
      else if (kg <= 2) base = 75;
      else if (kg <= 5) base = 110;
      else base = 110 + (kg - 5) * 18;
      const codSurcharge = String(paymentMode).toLowerCase() === 'cod' ? Math.max(15, base * 0.02) : 0;
      shippingCost = Math.round(base + codSurcharge);
    }

    return res.json({ ok: true, serviceable: true, shippingCost, expectedDelivery: null, via: 'BookMyDocket (fallback)', raw: result.raw });
  } catch (err) {
    console.error('bookmydocket rate error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Rate check failed' });
  }
}