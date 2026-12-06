
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDB, closePool, getPool } = require('../config/database');
const { createTables } = require('../config/initDatabase');
const TenantManager = require('../utils/tenantManager');
const UserPostgres = require('../models/UserPostgres');

const mongoUserSchema = new mongoose.Schema({
  name: String,
  email: String,
  password: String,
  passwordHash: String,
  role: String,
  clinicId: mongoose.Schema.Types.ObjectId,
}, { timestamps: true });
const MongoUser = mongoose.model('User', mongoUserSchema);

const migrateUserData = async () => {
  let mongoConnection = null;
  
  try {
    console.log('🚀 Starting user data migration from MongoDB to PostgreSQL...');

   console.log('📡 Connecting to PostgreSQL...');
    await connectDB();

    console.log('🔧 Ensuring PostgreSQL tables exist...');
    await createTables();

    console.log('📡 Connecting to MongoDB...');
    mongoConnection = await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
    console.log('✅ Connected to MongoDB');

   let defaultTenant = await TenantManager.getDefaultTenant();
    if (!defaultTenant) {
      console.log('🏢 Creating default tenant...');
      defaultTenant = await TenantManager.createTenant({
        name: 'Default Organization',
        subdomain: 'default',
        settings: { isDefault: true }
      });
   }
    
    console.log(`✅ Using tenant: ${defaultTenant.name} (${defaultTenant.id})`);

    console.log('📥 Fetching users from MongoDB...');
   const mongoUsers = await MongoUser.find({}).lean();
    console.log(`Found ${mongoUsers.length} users in MongoDB`);
    
    if (mongoUsers.length === 0) {
      console.log('ℹ️  No users found in MongoDB to migrate');
      return;
    }

    const existingUsers = await UserPostgres.findAll(defaultTenant.id);
 
    console.log(`Found ${existingUsers.length} existing users in PostgreSQL`);
    
    if (existingUsers.length > 0) {
      const shouldContinue = process.argv.includes('--force');
      if (!shouldContinue) {
        console.log('⚠️  Users already exist in PostgreSQL. Use --force to migrate anyway');
        return;
      }
    }

    let migratedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    
    for (const mongoUser of mongoUsers) {
      try {
        // Check if user already exists in PostgreSQL
        const existingUser = await UserPostgres.findByEmail(mongoUser.email, defaultTenant.id);
        
        if (existingUser) {
          console.log(`⏭️  User ${mongoUser.email} already exists, skipping...`);
          skippedCount++;
          continue;
        }
        
        const hash = mongoUser.password || mongoUser.passwordHash;
        if (typeof hash !== 'string' || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash)) {
          throw new Error('Account has no supported bcrypt hash');
        }
        await getPool().query(
          'INSERT INTO users (tenant_id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)',
          [defaultTenant.id, mongoUser.name, mongoUser.email.trim().toLowerCase(), hash, mongoUser.role || 'patient']
        );
        migratedCount++;
        
      } catch (error) {
        console.error(`❌ Failed to migrate user ${mongoUser.email}:`, error.message);
        errorCount++;
      }
    }
    
    console.log('\n🎉 Migration completed!');
    console.log(`📊 Summary:`);
    console.log(`  - Migrated: ${migratedCount} users`);
    console.log(`  - Skipped: ${skippedCount} users`);
    console.log(`  - Errors: ${errorCount} users`);
    
    if (errorCount) process.exitCode = 1;
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exitCode = 1;
  } finally {
    // Close connections
    if (mongoConnection) {
      await mongoose.disconnect();
      console.log('✅ Disconnected from MongoDB');
    }
    await closePool();
    console.log('✅ Disconnected from PostgreSQL');

  }
};

// Create admin user helper
const createAdminUser = async () => {
  try {
    console.log('👑 Creating admin user...');
    
    await connectDB();
    await createTables();
    
    let defaultTenant = await TenantManager.getDefaultTenant();
    if (!defaultTenant) {
      defaultTenant = await TenantManager.createTenant({
        name: 'Default Organization',
        subdomain: 'default',
        settings: { isDefault: true }
      });
    }
    
    const adminData = {
      name: 'System Administrator',
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      role: 'admin'
    };
    
    if (!adminData.email || !adminData.password || adminData.password.length < 16 || Buffer.byteLength(adminData.password) > 72) {
      throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (16 characters minimum, 72 bytes maximum)');
    }
    const existingAdmin = await UserPostgres.findByEmail(adminData.email, defaultTenant.id);
    if (existingAdmin) {
      console.log('ℹ️  Admin user already exists');
      return;
    }
    
    const admin = await UserPostgres.create(adminData, defaultTenant.id);
    console.log(`✅ Admin user created: ${admin.email}`);
    
  } catch (error) {
    console.error('❌ Failed to create admin user:', error.message);
    process.exitCode = 1;
  } finally {
    await closePool();

  }
};

// Run based on command line argument
if (require.main === module) {
  const command = process.argv[2];
  
  switch (command) {
    case 'users':
      migrateUserData();
      break;
    case 'admin':
      createAdminUser();
      break;
    default:
      console.log('Usage: node migrateUserData.js [users|admin]');
      console.log('  users - Migrate users from MongoDB to PostgreSQL');
      console.log('  admin - Create admin user in PostgreSQL');
      console.log('\nOptions:');
      console.log('  --force - Force migration even if users already exist');
      process.exitCode = 1;
  }
}

module.exports = { migrateUserData, createAdminUser };
