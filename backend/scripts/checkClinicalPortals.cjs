const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const clinic = '1'.repeat(24);
const patient = '2'.repeat(24);
const person = '3'.repeat(24);
const other = '4'.repeat(24);
const doctor = { id: person, clinicId: clinic, role: 'doctor' };
const staff = { ...doctor, role: 'receptionist' };
const env = { RAZORPAY_KEY_SECRET: 'synthetic', RAZORPAY_KEY_ID: 'synthetic' };

function load(file, mocks) {
  const target = { exports: {} };
  const inject = name => {
    if (name === 'crypto') return crypto;
    if (!(name in mocks)) throw new Error('Unexpected dependency ' + name);
    return mocks[name];
  };
  new Function('module', 'require', 'process', read(file))(target, inject, { env });
  return target.exports;
}

function access(visit = false, plan = false, linked = false) {
  return load('middleware/clinicalAccess.js', {
    '../models/Appointment': { exists: filter => visit && filter.userId === patient && filter.clinicId === clinic },
    '../models/EMRSubscription': { getActiveForClinic: id => plan && id === clinic },
    '../models/User': { exists: filter => linked && filter['registeredClinics.clinicId'] === clinic },
  });
}

test('patient access is owner-only and malformed identifiers fail closed', async () => {
  const user = { role: 'patient', id: patient };
  assert.equal(await access().canReadPatient(user, patient), true);
  assert.equal(await access().canReadPatient(user, other), false);
  assert.equal(await access().canReadPatient({ role: 'admin' }, '../temp'), false);
});

test('staff chart requires same clinic relationship', async () => {
  assert.equal(await access(true).canReadPatient(staff, patient), true);
  assert.equal(await access(true).canReadPatient({ ...staff, clinicId: other }, patient), false);
  assert.equal(await access(false, true, true).canReadPatient(staff, patient), true);
  assert.equal(await access(false, false, true).canReadPatient(staff, patient), false);
  assert.equal(await access(false, true, false).canReadPatient(staff, patient), false);
});

test('doctor appointment query binds clinician and clinic', () => {
  const query = access().visitsFor(doctor);
  assert.equal(query.doctorId, person);
  assert.equal(query.clinicId, clinic);
  assert.ok(!query.status.$in.includes('cancelled'));
});

const chain = value => ({
  select() { return this; }, sort() { return this; }, limit() { return this; },
  skip() { return this; }, lean() { return value; },
});

function chartRouter(plan = true) {
  const handlers = {};
  const router = { use() {}, get(key, ...args) { handlers[key] = args.at(-1); } };
  load('routes/clinicalDirectory.js', {
    express: { Router: () => router }, '../middleware/auth': { verifyTokenWithRole() {} },
    '../middleware/clinicalAccess': access(), '../services/emrSubscriptionService': { getActiveSubscription: () => plan },
    '../models/User': {
      findOne: () => chain({ name: 'Example', vitalsHistory: [{ type: 'hr', value: '53', recordedAt: '2025-01-01' }] }),
      find: filter => {
        assert.ok(!filter.$and[0].$or[0].name.test('abc'));
        return chain([{ name: 'A.*', registeredClinics: [{ clinicId: clinic, clinicPatientId: 'X' }] }]);
      }, countDocuments: () => 1,
    },
    '../models/Appointment': { distinct: () => [], find: () => chain([{ _id: 'one', date: '2026-01-02' }]) },
    '../models/EMRVisit': { find: () => chain([{ _id: 'a', appointmentId: 'one', visitDate: '2026-01-02',
      chiefComplaint: 'Example only', vitalSigns: { pulse: { value: 80, unit: 'bpm' } } }]) },
    '../models/Prescription': { find: () => chain([]) }, '../models/LabReport': { find: () => chain([]) },
  });
  return async (user, key = '/chart/:patientId') => {
    let output;
    await handlers[key]({ user, params: { patientId: patient }, query: { search: '.*' } },
      { json(data) { output = data; } }, error => { throw error; });
    return output;
  };
}

test('directory escapes regex and respects inactive plan', async () => {
  assert.equal((await chartRouter()(staff, '/directory')).patients[0].clinicPatientId, 'X');
  assert.equal((await chartRouter(false)(staff, '/directory')).patients.length, 0);
});

test('clinic measurements win by date and appointments are deduplicated', async () => {
  const chart = await chartRouter()(doctor);
  assert.equal(chart.vitals.hr.value, '80');
  assert.equal(chart.vitals.hr.unit, 'bpm');
  assert.equal(chart.records.length, 1);
});

test('staff visit summaries exclude clinical notes and vitals', async () => {
  const chart = await chartRouter()(staff);
  assert.equal(chart.visits.length, 1);
  assert.ok(!JSON.stringify(chart).includes('Example only'));
  assert.ok(!JSON.stringify(chart).includes('vitalsHistory'));
});

function render(overrides = {}, invert = false) {
  const tags = { x00280010: 1, x00280011: 3, x00280100: 16, x00280101: 12, x00280103: 1,
    x00281053: '2', x00281052: '10', x00281050: '10.5', x00281051: '5', ...overrides };
  const dataset = { string: key => tags[key], uint16: key => tags[key],
    byteArray: Uint8Array.from([255, 15, 0, 0, 1, 0]), elements: { x7fe00010: { dataOffset: 0, length: 6 } } };
  let bytes;
  const context = { createImageData: () => ({ data: new Uint8Array(12) }), putImageData: img => { bytes = img.data; } };
  const parser = load('services/dicomParserService.js', {
    'dicom-parser': { parseDicom: () => dataset },
    canvas: { createCanvas: () => ({ getContext: () => context, toBuffer: () => bytes }) },
  });
  return parser.convertDicomToImage(dataset.byteArray, { invert });
}
test('12-bit signed grayscale with rescale, decimal window and invert', () => {
  assert.deepEqual([...render().imageBuffer].filter((_, i) => i % 4 === 0), [0, 128, 255]);
  assert.equal(render({}, true).imageBuffer[0], 255);
  assert.equal(render({ x00280004: 'MONOCHROME1' }).imageBuffer[0], 255);
});
test('unsupported scans are rejected instead of showing a misleading frame', () => {
  for (const tags of [{ x00280008: '2' }, { x00280004: 'RGB' }, { x00280011: 5 }]) {
    assert.equal(render(tags).success, false);
  }
});

function billing(changes = {}) {
  let writes = 0;
  const payment = { id: 'pay_a', order_id: 'order_b', amount: 50000, currency: 'INR', status: 'captured', ...changes };
  const row = { _id: patient, clinicId: clinic, createdBy: person,
    paymentDetails: { razorpayOrderId: 'order_b', amount: 500, currency: 'INR' } };
  const service = load('services/emrSubscriptionService.js', {
    '../middleware/clinicalAccess': access(), '../config/paymentConfig': { IS_OPERATIONAL: true },
    '../config/emrConfig': {}, '../models/Clinic': { findByIdAndUpdate() {} },
    '../models/EMRSubscription': { findOne: () => row, findOneAndUpdate: filter => {
      assert.equal(filter.status, 'pending');
      if (writes) return null;
      writes++;
      return row;
    } },
    razorpay: class { constructor() { this.payments = { fetch: () => payment }; } },
  });
  const input = { subscriptionId: patient, razorpay_order_id: 'order_b', razorpay_payment_id: 'pay_a',
    razorpay_signature: crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update('order_b|pay_a').digest('hex') };
  return { run: (fields, who) => service.verifyAndActivate({ ...input, ...fields }, { ...staff, role: 'clinic', ...who }), writes: () => writes };
}
test('uncaptured, mismatched order, amount and currency never activate', async () => {
  for (const override of [{ status: 'authorized' }, { amount: 1 }, { currency: 'USD' }, { order_id: 'other' }]) {
    const mock = billing(override);
    await assert.rejects(mock.run(), /not confirmed/);
    assert.equal(mock.writes(), 0);
  }
});
test('wrong clinic, creator or HMAC fails before activation', async () => {
  const mock = billing();
  await assert.rejects(mock.run({}, { clinicId: other }));
  await assert.rejects(mock.run({}, { id: other }));
  await assert.rejects(mock.run({ razorpay_signature: 'a'.repeat(64) }));
  assert.equal(mock.writes(), 0);
});
test('captured subscription callback can be repeated without a second activation', async () => {
  const mock = billing();
  assert.ok((await mock.run()).success);
  assert.ok((await mock.run()).success);
  assert.equal(mock.writes(), 1);
});

test('clinic path and query must agree, even when the path is authorized', () => {
  const { clinicScope } = access();
  const res = { status(code) { assert.equal(code, 403); return this; }, json() { return false; } };
  assert.equal(clinicScope({ user: staff, params: { clinicId: clinic }, query: { clinicId: other } }, res, () => true), false);
  assert.equal(clinicScope({ user: staff, params: { clinicId: clinic }, query: {} }, res, () => true), true);
});

test('renderer refuses another folder, traversal and symbolic links', t => {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'healthsync-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, patient));
  fs.mkdirSync(path.join(root, other));
  const good = path.join(root, other, 'image.dcm');
  fs.writeFileSync(good, 'synthetic');
  const code = read('routes/imagingRoutes.js');
  const resolve = new Function('fs', 'path', 'uploadDir', 'validId',
    code.slice(code.indexOf('const resolveStoredImagingFile'), code.indexOf("router.get('/render/")) +
    '; return resolveStoredImagingFile;')(fs, path, root, access().validId);
  assert.equal(resolve(other, 'image.dcm').filePath, good);
  assert.equal(resolve(patient, 'image.dcm'), null);
  assert.equal(resolve(patient, '../' + other + '/image.dcm'), null);
  assert.equal(resolve('temp', 'image.dcm'), null);
  if (process.platform !== 'win32') {
    fs.symlinkSync(good, path.join(root, patient, 'link.dcm'));
    assert.equal(resolve(patient, 'link.dcm'), null);
  }
});

test('admin overview requires a privileged role and uses transaction dates and paise', async () => {
  const routes = {};
  const router = { use(value) { assert.deepEqual(value, ['admin', 'superadmin']); },
    get(key, handler) { routes[key] = handler; } };
  const count = { countDocuments: async () => 0 };
  let calls = 0;
  load('routes/analyticsRoutes.js', {
    express: { Router: () => router }, '../middleware/auth': { verifyTokenWithRole: roles => roles },
    '../models/User': count, '../models/Doctor': count, '../models/Appointment': count,
    '../models/Clinic': count, '../models/Review': {},
    '../models/PaymentTransaction': { aggregate: pipeline => {
      assert.ok(pipeline[0].$match.capturedAt.$gte instanceof Date);
      assert.ok(!pipeline[0].$match.purpose.$in.includes('wallet_topup'));
      assert.ok(pipeline[0].$match.status.$in.includes('CAPTURED'));
      const sum = JSON.stringify(pipeline[1]);
      assert.match(sum, /amountInPaise/);
      assert.match(sum, /refundedAmountInPaise/);
      return [{ total: calls++ ? 0 : 23 }];
    } },
  });
  let result;
  await routes['/overview']({}, { json(value) { result = value; } });
  assert.equal(result.thisMonth.revenue, 23);
  assert.equal(result.thisMonth.revenueGrowth, null);
});

for (const kind of ['upgrade', 'renew']) {
  test(kind + ' uses stored amount, prior expiry and unconsumed order', async () => {
    const previousExpiry = new Date('2090-08-31T00:00:00Z');
    const row = { _id: patient, clinicId: clinic, createdBy: other,
      changeOrders: [{ kind, previousExpiry, requestedBy: person, amount: 12345, currency: 'INR',
        orderId: 'order_1', fromPlan: 'basic', plan: 'standard', duration: '6_months' }] };
    const service = load('services/emrSubscriptionService.js', {
      '../middleware/clinicalAccess': access(), '../config/paymentConfig': { IS_OPERATIONAL: true },
      '../config/emrConfig': { SUBSCRIPTION_PLANS: { standard: { limits: {} } } },
      '../models/Clinic': { findByIdAndUpdate() {} },
      '../models/EMRSubscription': { findOne: () => row, findOneAndUpdate: (filter, update) => {
        assert.equal(filter.expiryDate, previousExpiry);
        assert.equal(filter.changeOrders.$elemMatch.appliedAt, null);
        assert.equal(update.$set['changeOrders.$.paymentId'], 'pay_1');
        return { ...row, ...update.$set };
      } },
      razorpay: class { constructor() { this.payments = { fetch: () => ({
        id: 'pay_1', order_id: 'order_1', status: 'captured', amount: 12345, currency: 'INR',
      }) }; } },
    });
    const response = await service.verifyAndActivate({ subscriptionId: patient, razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1', razorpay_signature: crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET)
        .update('order_1|pay_1').digest('hex') }, { ...staff, role: 'clinic' });
    assert.equal(response.subscription.expiryDate.toISOString().slice(0, 10), kind === 'renew' ? '2091-02-28' : '2090-08-31');
  });
}

test('mobile scan resolver routes local paths through the API and keeps image settings', () => {
  const src = read('../mobile/src/components/imaging/resolveImagingUrl.js')
    .replace(/^import .*$/m, '').replaceAll('export const', 'const');
  const resolve = new Function('API_URL', src + '; return resolveImagingImageUrl;')('https://example.invalid/api');
  for (const file of ['scan.dcm', 'scan.png']) {
    assert.equal(resolve('/uploads/imaging/' + patient + '/' + file, { preset: 'bone', invert: true }),
      'https://example.invalid/api/imaging/render/' + patient + '/' + file + '?preset=bone&invert=1');
  }
});

test('clinical shortcuts and admin dashboard have matching navigator entries', () => {
  for (const [role, names] of [
    ['Doctor', ['DoctorEMR', 'Patients', 'DoctorPrescriptions', 'DoctorPatientDetail', 'DoctorCreatePrescription']],
    ['Staff', ['StaffEMR', 'StaffPatientDetail', 'StaffRegisterPatient', 'StaffBookAppointment', 'StaffPatients', 'StaffQueue', 'Appointments']],
    ['Admin', [...read('../mobile/src/screens/admin/AdminDashboardScreen.js').matchAll(/navigate\('([^']+)'/g)].map(m => m[1])],
  ]) {
    const nav = read('../mobile/src/navigation/' + role + 'TabNavigator.js');
    for (const name of names) assert.ok(nav.includes('name="' + name + '"'), name);
  }
});
