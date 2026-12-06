const { createHmac, randomBytes, randomInt } = require('node:crypto');
const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: String,
  digest: String,
  proof: String,
  attempts: Number,
  expiresAt: { type: Date, expires: 0 }
});
const Challenge = mongoose.model('AuthChallenge', schema);

const keyFor = (email, purpose) => JSON.stringify([email.toLowerCase().trim(), purpose]);
const digestFor = (key, value) => createHmac('sha256', process.env.JWT_SECRET)
  .update(JSON.stringify([key, value])).digest('hex');

async function issue(email, purpose) {
  const key = keyFor(email, purpose);
  const otp = String(randomInt(100000, 1000000));
  await Challenge.updateOne({ _id: key }, {
    $set: { digest: digestFor(key, otp), attempts: 0, expiresAt: new Date(Date.now() + 600000) },
    $unset: { proof: 1 }
  }, { upsert: true });
  return otp;
}

async function discard(email, purpose, otp) {
  const key = keyFor(email, purpose);
  await Challenge.deleteOne({ _id: key, digest: digestFor(key, otp) });
}

async function verify(email, otp, purpose) {
  const key = keyFor(email, purpose);
  const filter = { _id: key, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } };
  const code = String(otp ?? '').trim();
  const digest = digestFor(key, code);
  const proof = randomBytes(32).toString('hex');
  if (/^\d{6}$/.test(code)) {
    const verified = await Challenge.findOneAndUpdate({ ...filter, digest }, {
      $set: { proof: digestFor(key, proof) },
      $unset: { digest: 1 }
    });
    if (verified) return { success: true, proof, message: 'OTP verified successfully' };
  }
  await Challenge.updateOne({ ...filter, digest: { $exists: true, $ne: digest } }, {
    $inc: { attempts: 1 }
  });
  return { success: false, message: 'Invalid or expired OTP. Request a new code if needed.' };
}

async function consume(email, purpose, proof) {
  if (typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof)) return false;
  const key = keyFor(email, purpose);
  const result = await Challenge.deleteOne({
    _id: key, proof: digestFor(key, proof), expiresAt: { $gt: new Date() }
  });
  return result.deletedCount === 1;
}

module.exports = { issue, discard, verify, consume };
