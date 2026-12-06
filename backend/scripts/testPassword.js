require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

async function testPassword() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, MONGODB_URI } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD');
  try {
    await mongoose.connect(MONGODB_URI);
    const admin = await User.findOne({
      email: ADMIN_EMAIL.trim().toLowerCase(), role: 'admin'
    }).select('+password');
    if (!admin?.password || !await bcrypt.compare(ADMIN_PASSWORD, admin.password)) {
      throw new Error('Admin credentials did not match');
    }
    console.log('Admin credentials matched');
  } finally {
    await mongoose.disconnect();
  }
}

testPassword().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
