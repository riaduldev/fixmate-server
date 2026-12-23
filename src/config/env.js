import dotenv from "dotenv";

// Load variables from the server's .env file into process.env.
dotenv.config();

// Central place for every environment variable the server uses.
// Import { env } from here instead of reading process.env everywhere.
export const env = Object.freeze({
  port: process.env.PORT || 5000,
  clientOrigin: process.env.CLIENT_ORIGIN,
  // Base URL used inside Stripe redirect links. CLIENT_URL is the documented
  // name; CLIENT_ORIGIN is kept as a fallback for existing deployments.
  clientUrl: process.env.CLIENT_URL || process.env.CLIENT_ORIGIN,
  mongoUri: process.env.MONGODB_URI,
  mongoDbName: process.env.MONGODB_DB_NAME || "fixmate",
  imageBbApiKey: process.env.IMAGE_BB_API_KEY,
  stripeSecretKey: process.env.STRIPE_SECRET_KEY,
  stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
});
