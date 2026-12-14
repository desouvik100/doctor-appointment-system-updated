function parseValidFee(value) {
  if (typeof value === 'boolean' || value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  return null;
}

function resolveDoctorConsultationFee(doctor, consultationType = 'in_person') {
  if (!doctor || typeof doctor !== 'object') {
    return { valid: false, amount: null };
  }
  const mode = String(consultationType || 'in_person').toLowerCase();
  const isOnline = mode === 'online' || mode === 'virtual' || mode === 'video';

  const candidates = isOnline
    ? [
        doctor.consultationSettings?.virtualConsultationFee,
        doctor.virtualConsultationFee,
        doctor.consultationFee,
        doctor.fee,
      ]
    : [doctor.consultationFee, doctor.fee];

  for (const candidate of candidates) {
    const parsed = parseValidFee(candidate);
    if (parsed !== null) {
      return { valid: true, amount: parsed };
    }
  }
  return { valid: false, amount: null };
}

function toPaise(rupees) {
  return Math.round(Number(rupees) * 100);
}

function calculateAuthoritativeAmounts(
  consultationFee,
  {
    platformRate = parseFloat(process.env.PLATFORM_FEE_PERCENTAGE) || 5,
    gstRate = parseFloat(process.env.GST_PERCENTAGE) || 0,
    discount = 0,
  } = {}
) {
  const baseAmount = parseValidFee(consultationFee);
  if (baseAmount === null) {
    throw new Error('Invalid or missing consultation fee');
  }
  if (baseAmount === 0) {
    return {
      consultationFee: 0,
      gst: 0,
      platformFee: 0,
      total: 0,
      totalInPaise: 0,
    };
  }
  const gstAmount = Math.round((baseAmount * gstRate) / 100);
  const platformFeeAmount = Math.round((baseAmount * platformRate) / 100);
  const subtotal = baseAmount + gstAmount + platformFeeAmount;
  const safeDiscount = Math.max(0, parseValidFee(discount) ?? 0);
  const totalAmount = Math.max(0, subtotal - safeDiscount);

  return {
    consultationFee: baseAmount,
    gst: gstAmount,
    platformFee: platformFeeAmount,
    total: totalAmount,
    totalInPaise: Math.round(totalAmount * 100),
  };
}

function calculateAuthoritativeAmountsInPaise(
  consultationFee,
  {
    platformRate = parseFloat(process.env.PLATFORM_FEE_PERCENTAGE) || 5,
    gstRate = parseFloat(process.env.GST_PERCENTAGE) || 0,
    discount = 0,
    walletDeduction = 0,
  } = {}
) {
  const baseAmount = parseValidFee(consultationFee);
  if (baseAmount === null) {
    throw new Error('Invalid or missing consultation fee');
  }
  if (baseAmount === 0) {
    return {
      consultationFee: 0,
      gst: 0,
      platformFee: 0,
      discount: 0,
      walletDeduction: 0,
      total: 0,
      totalInPaise: 0,
      consultationFeePaise: 0,
      gstPaise: 0,
      platformFeePaise: 0,
      discountPaise: 0,
      walletDeductionPaise: 0,
      payablePaise: 0,
    };
  }

  const basePaise = toPaise(baseAmount);
  const gstAmount = Math.round((baseAmount * gstRate) / 100);
  const platformFeeAmount = Math.round((baseAmount * platformRate) / 100);
  const gstPaise = toPaise(gstAmount);
  const platformFeePaise = toPaise(platformFeeAmount);

  const subtotalPaise = basePaise + gstPaise + platformFeePaise;
  const safeDiscountPaise = Math.min(subtotalPaise, Math.max(0, toPaise(parseValidFee(discount) ?? 0)));
  const afterDiscountPaise = Math.max(0, subtotalPaise - safeDiscountPaise);
  const safeWalletPaise = Math.min(afterDiscountPaise, Math.max(0, toPaise(parseValidFee(walletDeduction) ?? 0)));
  const payablePaise = Math.max(0, afterDiscountPaise - safeWalletPaise);

  return {
    consultationFee: baseAmount,
    gst: gstAmount,
    platformFee: platformFeeAmount,
    discount: safeDiscountPaise / 100,
    walletDeduction: safeWalletPaise / 100,
    total: payablePaise / 100,
    totalInPaise: payablePaise,
    consultationFeePaise: basePaise,
    gstPaise,
    platformFeePaise,
    discountPaise: safeDiscountPaise,
    walletDeductionPaise: safeWalletPaise,
    payablePaise,
  };
}

module.exports = {
  parseValidFee,
  resolveDoctorConsultationFee,
  calculateAuthoritativeAmounts,
  calculateAuthoritativeAmountsInPaise,
  toPaise,
};
