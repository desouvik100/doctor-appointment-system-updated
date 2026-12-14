const { createHash } = require('node:crypto');
const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: String,
  count: Number,
  expiresAt: { type: Date, expires: 0 }
});
const Counter = mongoose.model('AuthRateCounter', schema);

module.exports = function authRateLimiter({ scope, windowMs, perIdentity, perIp, message, refundSuccess = false }) {
  return async (req, res, next) => {
    const now = Date.now();
    const expiresAt = new Date((Math.floor(now / windowMs) + 1) * windowMs);
    const input = req.body?.email ?? req.body?.phone;
    const identity = typeof input === 'string' ? input.trim().toLowerCase().slice(0, 254) : '';
    const keyInputs = identity ? [req.ip, [req.ip, identity]] : [req.ip];
    const keys = keyInputs.map((key) =>
      createHash('sha256').update(JSON.stringify([scope, expiresAt, key])).digest('hex')
    );

    try {
      const counts = await Promise.all(keys.map((_id) => Counter.findOneAndUpdate(
        { _id }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, new: true }
      ).lean()));
      if (counts[0].count > perIp || (counts[1] && counts[1].count > perIdentity)) {
        res.set('Retry-After', String(Math.ceil((expiresAt - now) / 1000)));
        return res.status(429).json({ success: false, code: 'RATE_LIMITED', message });
      }
      if (refundSuccess) {
        res.once('finish', () => {
          if (res.statusCode < 400) {
            Counter.updateMany({ _id: { $in: keys } }, { $inc: { count: -1 } }).catch((error) =>
              console.error('Unable to release authentication rate limit', error.name)
            );
          }
        });
      }
      return next();
    } catch (error) {
      console.error('Authentication rate limit unavailable', error.name);
      return res.status(503).json({ message: 'Authentication temporarily unavailable' });
    }
  };
};
