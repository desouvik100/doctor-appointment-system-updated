export function formatDoctorFee(doctor) {
  for (const value of [doctor.consultationFee, doctor.fee]) {
    if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) continue;
    const fee = Number(value);
    if (Number.isFinite(fee) && fee >= 0) return fee === 0 ? 'Free' : `₹${fee}`;
  }
  return 'Fee unavailable';
}
