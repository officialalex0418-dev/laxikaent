import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User, Package, Stockist } from '../models/index.js';

export async function seedData(forceClean = true) {
  try {
    if (forceClean && mongoose.connection.readyState === 1) {
      console.log('🧹 Dropping database completely...');
      await mongoose.connection.db.dropDatabase();
      console.log('✨ Entire database dropped successfully.');
    }

    const upsertUser = async (email, payload) => {
      let user = await User.findOne({ email });
      if (!user) {
        user = new User({ email, ...payload });
        await user.save();
      } else {
        Object.assign(user, payload);
        if (payload.password) {
          user.markModified('password');
        }
        await user.save();
      }
      return user;
    };

    // ---- Essential Packages ----
    const packagesData = [
      {
        name: 'Starter', price: 2999, maxStaff: 10, trackingIntervalMinutes: 120,
        description: 'Basic tracking for small teams',
        features: { employeeTracking: true, inventoryManagement: false, vendorManagement: false, distributorManagement: true, payrollManagement: false, salesTracking: true },
      },
      {
        name: 'Growth', price: 7999, maxStaff: 50, trackingIntervalMinutes: 60,
        description: 'Tracking + inventory + payroll',
        features: { employeeTracking: true, inventoryManagement: true, vendorManagement: true, distributorManagement: true, payrollManagement: true, salesTracking: true },
      },
      {
        name: 'Enterprise', price: 19999, maxStaff: 500, trackingIntervalMinutes: 30,
        description: 'Everything, highest tracking frequency',
        features: { employeeTracking: true, inventoryManagement: true, vendorManagement: true, distributorManagement: true, payrollManagement: true, salesTracking: true },
      },
    ];

    const seededPackages = {};
    for (const p of packagesData) {
      const pkg = await Package.findOneAndUpdate({ name: p.name }, p, { upsert: true, new: true });
      seededPackages[p.name] = pkg._id;
    }
    console.log('✅ Standard packages seeded');

    // ---- Super Admins ----
    await upsertUser('admin@businesssarthi.com', {
      name: 'Laxika Enterprises Super Admin',
      password: 'SuperAdmin@123',
      role: 'SUPER_ADMIN',
      isEmailVerified: true,
      position: 'Platform Admin',
    });

    await upsertUser('royalconsultancyservices24@gmail.com', {
      name: 'Royal Consultancy Services',
      password: 'R0yAl>bUsin@2o26',
      role: 'SUPER_ADMIN',
      isEmailVerified: true,
      position: 'Platform Owner',
    });
    console.log('✅ Super admins seeded');

    // ---- Main Stockist ----
    let stockist = await Stockist.findOne({ email: 'stockist@businesssarthi.com' });
    if (!stockist) {
      stockist = new Stockist({
        name: 'Laxika Enterprises Stockist',
        email: 'stockist@businesssarthi.com',
        phone: '9800000000',
        address: 'Kathmandu, Nepal',
        status: 'ACTIVE',
        package: seededPackages['Growth'],
        packageAssignedAt: new Date(),
      });
      await stockist.save();
    }

    const stockistUser = await upsertUser('stockist@businesssarthi.com', {
      name: 'Laxika Enterprises Stockist',
      password: 'Stockist@123',
      role: 'STOCKIST',
      stockist: stockist._id,
      isEmailVerified: true,
      position: 'Stockist Owner',
    });

    if (!stockist.owner) {
      stockist.owner = stockistUser._id;
      await stockist.save();
    }
    console.log('✅ Stockist seeded: stockist@businesssarthi.com');

  } catch (error) {
    console.error('❌ Seeding failed:', error);
  }
}

async function runSeedStandalone() {
  try {
    await mongoose.connect(env.mongoUri || 'mongodb://127.0.0.1:27017/business_sarthi');
    console.log('Connected to MongoDB. Wiping database & starting clean seed...');
    await seedData(true);
    await mongoose.disconnect();
    console.log('🌱 Database drop & clean seed complete.');
  } catch (error) {
    console.error('❌ Standalone seeding failed:', error);
    process.exit(1);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('seed.js') || process.argv[1].endsWith('seed'))) {
  runSeedStandalone();
}
