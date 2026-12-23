import Stripe from "stripe";
import { env } from "./env.js";
import { ApiError } from "../utils/ApiError.js";

// The Stripe client is only created when a secret key is configured, so the
// server can still start (and every other feature works) without one.
export const stripe = env.stripeSecretKey ? new Stripe(env.stripeSecretKey) : null;

/** Return the Stripe client or fail with a clear API error. */
export function requireStripe() {
  if (!stripe) {
    throw new ApiError(500, "Payments are not configured on the server");
  }
  return stripe;
}
