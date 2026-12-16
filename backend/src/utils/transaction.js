import mongoose from 'mongoose';

/**
 * Executes a callback function inside a MongoDB session transaction if supported by MongoDB.
 * If MongoDB is a standalone instance (not a replica set / mongos), it gracefully falls back to executing
 * the callback without a transaction session.
 *
 * @param {Function} workFn - Callback function: async (session) => { ... }
 * @returns {Promise<any>} Result returned by workFn
 */
export async function runInTransaction(workFn) {
  let session = null;

  try {
    session = await mongoose.startSession();
  } catch (err) {
    // If sessions cannot be started, fall back to non-session execution
    return await workFn(null);
  }

  try {
    let result;
    let isStandalone = false;

    try {
      await session.withTransaction(async () => {
        result = await workFn(session);
      });
      return result;
    } catch (err) {
      const errMsg = err?.message || '';
      const isReplicaSetError =
        errMsg.includes('Transaction numbers are only allowed on a replica set member or mongos') ||
        err?.code === 20 ||
        err?.codeName === 'IllegalOperation';

      if (isReplicaSetError) {
        isStandalone = true;
      } else {
        throw err;
      }
    }

    if (isStandalone) {
      return await workFn(null);
    }
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
}
