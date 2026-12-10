import {
  resolveDoctorFee,
  formatFeeAmount,
  formatDoctorFee,
  calculateFeeBreakdown,
} from '../utils/doctorFee';

describe('Section 6: Consultation fee accuracy (mobile doctorFee utility)', () => {
  test.each([
    [{ consultationFee: 500 }, '₹500'],
    [{ consultationFee: '350' }, '₹350'],
    [{ consultationFee: 0 }, 'Free'],
    [{ consultationFee: '0' }, 'Free'],
    [{ consultationFee: null, fee: 400 }, '₹400'],
    [{ consultationFee: -100, fee: 300 }, '₹300'],
    [{ consultationFee: undefined }, 'Fee unavailable'],
    [{ consultationFee: '' }, 'Fee unavailable'],
    [{ consultationFee: 'invalid' }, 'Fee unavailable'],
    [{ consultationFee: 450.5 }, '₹450.50'],
    [{ consultationFee: Infinity }, 'Fee unavailable'],
    [{ consultationFee: -Infinity, fee: NaN }, 'Fee unavailable'],
    [{ consultationFee: true, fee: false }, 'Fee unavailable'],
    [null, 'Fee unavailable'],
  ])('formats %j as %s', (doctor, expected) => {
    expect(formatDoctorFee(doctor)).toBe(expected);
  });

  test('distinguishes clinic and video consultation fees when they differ', () => {
    const doc = {
      consultationFee: 600,
      consultationSettings: { virtualConsultationFee: 350 },
    };
    expect(formatDoctorFee(doc, 'in_person')).toBe('₹600');
    expect(formatDoctorFee(doc, 'online')).toBe('₹350');
  });

  test('falls back to clinic fee for online when virtualConsultationFee is not set, without fabricating ₹500', () => {
    const doc = { consultationFee: 0, consultationSettings: { virtualConsultationFee: null } };
    expect(resolveDoctorFee(doc, 'online')).toEqual({ valid: true, amount: 0 });
    expect(formatDoctorFee(doc, 'online')).toBe('Free');

    expect(resolveDoctorFee({}, 'online')).toEqual({ valid: false, amount: null });
    expect(formatFeeAmount(undefined)).toBe('Fee unavailable');
  });

  test('calculateFeeBreakdown distinguishes consultation fee, platform fee, and zero-fee consults', () => {
    expect(calculateFeeBreakdown(0)).toEqual({
      valid: true,
      consultationFee: 0,
      platformFee: 0,
      gst: 0,
      discount: 0,
      total: 0,
    });

    expect(calculateFeeBreakdown(400)).toEqual({
      valid: true,
      consultationFee: 400,
      platformFee: 20,
      gst: 0,
      discount: 0,
      total: 420,
    });

    expect(calculateFeeBreakdown(null)).toEqual({
      valid: false,
      consultationFee: null,
      platformFee: 0,
      gst: 0,
      discount: 0,
      total: null,
    });
  });
});
