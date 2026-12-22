import { MongoClient } from "mongodb";
import { env } from "./env.js";

// One shared MongoDB client for the whole server (created lazily on first use).
let client = null;
let connectPromise = null;

/**
 * Connect to MongoDB (only connects once, later calls reuse the connection).
 * Throws a clear error if MONGODB_URI is not set in .env.
 */
export async function connectDB() {
  if (!env.mongoUri) {
    throw new Error(
      "MONGODB_URI is not set. Add it to fix-mate-server/.env (see .env.example)."
    );
  }

  if (!client) {
    client = new MongoClient(env.mongoUri);
  }

  if (!connectPromise) {
    connectPromise = client.connect().catch((error) => {
      connectPromise = null; // allow a retry on the next request
      throw error;
    });
  }

  await connectPromise;
  return client.db(env.mongoDbName);
}

/** Get the database handle. Call connectDB() once at startup first. */
export function getDb() {
  if (!client) {
    throw new Error("Database is not connected. Call connectDB() at startup first.");
  }
  return client.db(env.mongoDbName);
}

/** Shortcut used by the services module. */
export function getServicesCollection() {
  return getDb().collection("services");
}
