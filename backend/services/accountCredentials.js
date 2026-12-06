const bcrypt = require('bcryptjs');
const otpChallenge = require('./otpChallenge');

const validEmail = (email) => typeof email === 'string' &&
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
const validPassword = (password) => typeof password === 'string' &&
  password.length >= 8 && Buffer.byteLength(password) <= 72;

function changePassword(Model, purpose, roles, setupOnly = false) {
  return async (req, res) => {
    try {
      const { email, proof, otp, newPassword, password } = req.body;
      const value = setupOnly ? password : newPassword;
      if (!validEmail(email) || !validPassword(value)) {
        return res.status(400).json({ success: false, message: 'Enter a valid email and a password of at least 8 characters and at most 72 bytes' });
      }

      const query = { email: email.toLowerCase().trim() };
      if (roles) query.role = { $in: roles };
      if (setupOnly) query.password = { $in: [null, ''] };

      const credential = proof ?? (await otpChallenge.verify(email, otp, purpose)).proof;
      if (!await otpChallenge.consume(email, purpose, credential)) {
        return res.status(400).json({ success: false, message: 'A valid verification code is required' });
      }

      const updated = await Model.findOneAndUpdate(query, {
        $set: { password: await bcrypt.hash(value, 12), forceLogoutAt: new Date() }
      });
      if (!updated) {
        return res.status(400).json({ success: false, message: 'Unable to update this account' });
      }
      return res.json({ success: true, message: 'Password updated. Please sign in again.' });
    } catch (error) {
      console.error('Password update failed', error.name);
      return res.status(500).json({ success: false, message: 'Password update failed' });
    }
  };
}

module.exports = { changePassword, validPassword, validEmail };
