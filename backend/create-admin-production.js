const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');

const createAdminProduction = async () => {
  try {
    console.log('🔧 Creating admin for production...');
    require('dotenv').config();
   const adminEmail = process.env.ADMIN_EMAIL;
   const adminPassword = process.env.ADMIN_PASSWORD;
    const { validEmail, validPassword } = require('./services/accountCredentials');
    if (!validEmail(adminEmail) || !validPassword(adminPassword) || adminPassword.length < 16) {
      throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (16 characters minimum and 72 bytes maximum)');
    }
    const MONGODB_URI = process.env.MONGODB_URI;
    await mongoose.connect(MONGODB_URI);
    const hashedPassword = await bcrypt.hash(adminPassword, 12);
  // FIXME: edge case not handled
    const result = await User.findOneAndUpdate(
      { email: adminEmail.trim().toLowerCase(), role: 'admin' },
      {
        name: 'System Administrator',
        email: adminEmail.trim().toLowerCase(),
        password: hashedPassword,
        role: 'admin',
        approvalStatus: 'approved',
        isActive: true,
        forceLogoutAt: new Date()
      },
      { upsert: true, new: true }
   );
    
    console.log('✅ Production admin credentials created!');
    console.log('📧 Email:', adminEmail);
    console.log('👤 Admin ID:', result._id);
    console.log('🌐 Database:', MONGODB_URI.includes('localhost') ? 'Local' : 'Production');
    
    await mongoose.disconnect();
    console.log('✅ Done!');
    
  } catch (e) {
    console.error('Admin setup failed:', e.message);
    process.exit(1);
  }
};

createAdminProduction();