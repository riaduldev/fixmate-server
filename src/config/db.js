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

  // Revive a closed topology: a failed connect (server-selection timeout,
  // transient network failure, a frozen serverless instance thawing with
  // stale sockets) closes the topology, and every later operation then
  // throws MongoTopologyClosedError until connect() runs again — connect()
  // creates a fresh topology whenever the client is not connected. Without
  // this, one transient failure poisons every API route for the rest of
  // the instance's life.
  const connected = client.topology?.isConnected?.() ?? false;
  if (!connected) {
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

/** Repair requests sent by customers. */
export function getBookingsCollection() {
  return getDb().collection("bookings");
}

/** Payment records (written by the payment provider flow, read by admin). */
export function getPaymentsCollection() {
  return getDb().collection("payments");
}

/** One rating + review per paid booking (written by the review endpoint). */
export function getReviewsCollection() {
  return getDb().collection("reviews");
}

/**
 * The app's users live in the "user" collection managed by Better Auth
 * (see fix-mate-client/src/lib/auth.ts) - never create a second one.
 */
export function getUsersCollection() {
  return getDb().collection("user");
}

/**
 * Unique indexes that make payment fulfilment idempotent: one payment per
 * Stripe Checkout session and one payment per booking. A duplicate key error
 * from these indexes means the payment is already saved.
 *
 * Safe to call on every startup - createIndex is a no-op when it exists.
 */
export async function ensurePaymentIndexes() {
  const payments = getPaymentsCollection();
  await payments.createIndex({ stripeSessionId: 1 }, { unique: true });
  await payments.createIndex({ bookingId: 1 }, { unique: true });
}
