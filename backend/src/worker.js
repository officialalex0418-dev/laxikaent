import serverless from 'serverless-http';
import app from './app.js';
import { connectDB } from './config/db.js';

let isDbConnected = false;

const handler = serverless(app);

export default {
  async fetch(request, env, ctx) {
    if (env) {
      for (const key of Object.keys(env)) {
        if (typeof env[key] === 'string') {
          process.env[key] = env[key];
        }
      }
    }

    if (!isDbConnected && process.env.MONGO_URI) {
      try {
        await connectDB();
        isDbConnected = true;
      } catch (err) {
        console.error('Database connection error in Worker:', err);
      }
    }

    return handler(request, env, ctx);
  }
};
