const {
  parseValidFee,
  resolveDoctorConsultationFee,
  calculateAuthoritativeAmounts,
} = require('../utils/consultationFee');

describe('Section 6 Backend: Authoritative consultation fee calculation', () => {
  test.each([
    [500, 'in_person', { valid: true, amount: 500 }],
    ['350', 'in_person', { valid: true, amount: 350 }],
    [0, 'in_person', { valid: true, amount: 0 }],
    ['0', 'in_person', { valid: true, amount: 0 }],
    [450.5, 'in_person', { valid: true, amount: 450.5 }],
    [-50, 'in_person', { valid: false, amount: null }],
    ['invalid', 'in_person', { valid: false, amount: null }],
    [undefined, 'in_person', { valid: false, amount: null }],
  ])('resolves doctor consultationFee %p cleanly', (val, mode, expected) => {
    expect(resolveDoctorConsultationFee({ consultationFee: val }, mode)).toEqual(expected);
  });

  test('separates online virtualConsultationFee from clinic consultationFee without inventing default ₹500', () => {
    const doc = {
      consultationFee: 600,
      consultationSettings: { virtualConsultationFee: 250 },
    };
    expect(resolveDoctorConsultationFee(doc, 'in_person')).toEqual({ valid: true, amount: 600 });
    expect(resolveDoctorConsultationFee(doc, 'online')).toEqual({ valid: true, amount: 250 });

    const invalidDoc = { consultationFee: null, fee: '' };
    expect(resolveDoctorConsultationFee(invalidDoc, 'in_person')).toEqual({ valid: false, amount: null });
    expect(parseValidFee(Infinity)).toBeNull();
  });

  test('computes authoritative zero-fee and standard breakdown amounts cleanly', () => {
    expect(calculateAuthoritativeAmounts(0)).toEqual({
      consultationFee: 0,
      gst: 0,
      platformFee: 0,
      total: 0,
      totalInPaise: 0,
    });

    expect(calculateAuthoritativeAmounts(400, { platformRate: 5, gstRate: 0 })).toEqual({
      consultationFee: 400,
      gst: 0,
      platformFee: 20,
      total: 420,
      totalInPaise: 42000,
    });

    expect(() => calculateAuthoritativeAmounts(-10)).toThrow('Invalid or missing consultation fee');
  });
});
