import mongoose from 'mongoose';
import { getStorageMode, initLocalStore, setStorageMode } from './localStore.ts';

let isInitialized = false;

function isValidMongoUri(value: string | undefined): value is string {
  return Boolean(value && /^mongodb(\+srv)?:\/\/.+/.test(value));
}

export async function connectDatabase(): Promise<{ mode: 'mongodb' | 'local' }> {
  if (isInitialized) {
    return { mode: getStorageMode() };
  }

  const configuredUri = process.env.MONGODB_URI?.trim();

  if (isValidMongoUri(configuredUri)) {
    try {
      await mongoose.connect(configuredUri, {
        autoIndex: true,
        serverSelectionTimeoutMS: 5000,
      });
      setStorageMode('mongodb');
      isInitialized = true;
      console.log('Connected to MongoDB via MONGODB_URI.');
      return { mode: 'mongodb' };
    } catch (err) {
      console.warn(
        'Configured MONGODB_URI could not be reached; using built-in persistent local storage:',
        err instanceof Error ? err.message : String(err)
      );
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect().catch(() => {});
      }
    }
  } else if (configuredUri) {
    console.warn(
      'Ignoring MONGODB_URI with unsupported scheme (expected mongodb:// or mongodb+srv://); using built-in persistent local storage.'
    );
  }

  initLocalStore();
  setStorageMode('local');
  isInitialized = true;
  console.log('Initialized built-in persistent local document storage.');
  return { mode: 'local' };
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => {});
  }
  isInitialized = false;
}
