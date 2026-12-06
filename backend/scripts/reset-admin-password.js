require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { validEmail, validPassword } = require('../services/accountCredentials');

async function resetAdminPassword() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, MONGODB_URI } = process.env;
  if (!validEmail(ADMIN_EMAIL) || !validPassword(ADMIN_PASSWORD) || ADMIN_PASSWORD.length < 16) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (16 characters minimum and 72 bytes maximum)');
  }
  try {
    await mongoose.connect(MONGODB_URI);
    const result = await User.updateOne({ email: ADMIN_EMAIL.trim().toLowerCase(), role: 'admin' }, {
      $set: { password: await bcrypt.hash(ADMIN_PASSWORD, 12), forceLogoutAt: new Date() }
    });
    if (!result.matchedCount) throw new Error('Admin account was not found');
    console.log('Admin password updated and previous sessions invalidated');
  } finally {
    await mongoose.disconnect();
  }
}

resetAdminPassword().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
