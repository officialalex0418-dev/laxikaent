import mongoose from 'mongoose';
import { env } from './env.js';
import { seedData } from '../seed/seed.js';

let mongod = null;

export async function connectDB() {
  mongoose.set('strictQuery', true);

  let uri = env.mongoUri;
  let isMemory = false;

  if (!uri || uri.includes('<user>')) {
    uri = 'mongodb://127.0.0.1:27017/business_sarthi';
  }

  try {
    const conn = await mongoose.connect(uri, {
      autoIndex: !env.isProd,
      maxPoolSize: 20,
      minPoolSize: 2,
      maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 3000,
      connectTimeoutMS: 3000,
      socketTimeoutMS: 45000,
    });

    console.log('========================================');
    console.log('✅ MongoDB connected successfully');
    console.log(`📍 Host: ${conn.connection.host}`);
    console.log(`🗄️ Database: ${conn.connection.name}`);
    console.log('========================================');
  } catch (err) {
    if (env.isProd) {
      console.error('❌ Could not connect to production MongoDB:', err.message);
      process.exit(1);
    }
    console.warn('⚠️ Could not connect to local/configured MongoDB. Starting in-memory MongoDB server...');
    try {
      const { MongoMemoryServer, MongoMemoryReplSet } = await import('mongodb-memory-server');
      try {
        mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
      } catch {
        mongod = await MongoMemoryServer.create();
      }
      uri = mongod.getUri();
      env.mongoUri = uri;
      const conn = await mongoose.connect(uri);
      isMemory = true;
      console.log('========================================');
      console.log('🧠 In-Memory MongoDB Server started successfully');
      console.log(`📍 URI: ${uri}`);
      console.log('========================================');
    } catch (memErr) {
      console.error('❌ Failed to start MongoDB Server:', memErr.message);
      process.exit(1);
    }
  }

  // Ensure default base accounts exist without wiping data on normal connect
  try {
    await seedData(false);
  } catch (seedErr) {
    console.warn('⚠️ Auto-seeding warning:', seedErr.message);
  }

  mongoose.connection.on('connected', () => {
    console.log('🟢 MongoDB connection established');
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('🟠 MongoDB disconnected');
  });

  mongoose.connection.on('reconnected', () => {
    console.log('🔄 MongoDB reconnected');
  });

  mongoose.connection.on('error', (err) => {
    console.error('❌ MongoDB connection error:', err.message);
  });
}
