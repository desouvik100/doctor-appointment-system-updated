function parseValidFeeValue(value) {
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

export function resolveDoctorFee(doctor, consultationType = 'in_person') {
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
    const parsed = parseValidFeeValue(candidate);
    if (parsed !== null) {
      return { valid: true, amount: parsed };
    }
  }

  return { valid: false, amount: null };
}

export function formatFeeAmount(amount) {
  const parsed = parseValidFeeValue(amount);
  if (parsed === null) return 'Fee unavailable';
  if (parsed === 0) return 'Free';
  return Number.isInteger(parsed) ? `₹${parsed}` : `₹${parsed.toFixed(2)}`;
}

export function formatDoctorFee(doctor, consultationType = 'in_person') {
  const { valid, amount } = resolveDoctorFee(doctor, consultationType);
  return valid ? formatFeeAmount(amount) : 'Fee unavailable';
}

export function calculateFeeBreakdown(
  feeOrDoctor,
  { consultationType = 'in_person', discount = 0, platformRate = 0.05, gstRate = 0 } = {}
) {
  const base =
    feeOrDoctor && typeof feeOrDoctor === 'object'
      ? resolveDoctorFee(feeOrDoctor, consultationType).amount
      : parseValidFeeValue(feeOrDoctor);

  if (base === null) {
    return {
      valid: false,
      consultationFee: null,
      platformFee: 0,
      gst: 0,
      discount: 0,
      total: null,
    };
  }

  const platformFee = base === 0 ? 0 : Math.round(base * platformRate);
  const gst = base === 0 ? 0 : Math.round(base * gstRate);
  const safeDiscount = Math.max(0, Number(discount) || 0);
  const total = Math.max(0, base + platformFee + gst - safeDiscount);

  return {
    valid: true,
    consultationFee: base,
    platformFee,
    gst,
    discount: safeDiscount,
    total,
  };
}
