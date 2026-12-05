import { MongoClient } from 'mongodb';

declare global {
  var reelStudioMongoClientPromise: Promise<MongoClient> | undefined;
}

export async function getMongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI is not configured.');

  if (!globalThis.reelStudioMongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 10_000,
    });
    globalThis.reelStudioMongoClientPromise = client.connect();
  }

  try {
    return await globalThis.reelStudioMongoClientPromise;
  } catch (error) {
    globalThis.reelStudioMongoClientPromise = undefined;
    throw error;
  }
}

export async function getMongoDb() {
  const client = await getMongoClient();
  return client.db(process.env.MONGODB_DB_NAME?.trim() || 'reelstudio');
}
