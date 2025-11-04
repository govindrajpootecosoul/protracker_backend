const mongoose = require('mongoose');

const DEFAULT_OPTIONS = {
  autoIndex: true,
  serverSelectionTimeoutMS: 10000,
  maxPoolSize: 10,
};

let isConnected = false;

async function connectDatabase(uri, options = {}) {
  const mongoUri = uri || process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is not defined');
  }

  const mergedOptions = { ...DEFAULT_OPTIONS, ...options };

  const attemptConnection = async (attempt = 1) => {
    try {
      await mongoose.connect(mongoUri, mergedOptions);
      isConnected = true;
      /* eslint-disable no-console */
      const dbName = mongoose.connection.db.databaseName;
      console.log(`✅ MongoDB connected (attempt ${attempt})`);
      console.log(`📊 Database: ${dbName}`);
      console.log(`📁 Collections will auto-create when first document is inserted`);
      /* eslint-enable no-console */
      return mongoose.connection;
    } catch (error) {
      /* eslint-disable no-console */
      console.error(`❌ MongoDB connection error (attempt ${attempt}):`, error.message);
      /* eslint-enable no-console */
      if (attempt >= 5) throw error;
      const backoffMs = Math.min(30000, 1000 * 2 ** attempt);
      await new Promise((res) => setTimeout(res, backoffMs));
      return attemptConnection(attempt + 1);
    }
  };

  const connection = await attemptConnection();

  mongoose.connection.on('disconnected', () => {
    isConnected = false;
    /* eslint-disable no-console */
    console.warn('⚠️  MongoDB disconnected');
    /* eslint-enable no-console */
  });

  mongoose.connection.on('reconnected', () => {
    isConnected = true;
    /* eslint-disable no-console */
    console.log('🔁 MongoDB reconnected');
    /* eslint-enable no-console */
  });

  process.on('SIGINT', async () => {
    await mongoose.connection.close();
    /* eslint-disable no-console */
    console.log('🔌 MongoDB connection closed due to app termination');
    /* eslint-enable no-console */
    process.exit(0);
  });

  return connection;
}

function getDatabaseConnectionState() {
  return { isConnected, readyState: mongoose.connection.readyState };
}

module.exports = {
  connectDatabase,
  getDatabaseConnectionState,
};


