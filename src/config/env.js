import dotenv from "dotenv";

// Load variables from the server's .env file into process.env.
dotenv.config();

// Central place for every environment variable the server uses.
// Import { env } from here instead of reading process.env everywhere.
export const env = Object.freeze({
  port: process.env.PORT || 5000,
  clientOrigin: process.env.CLIENT_ORIGIN,
  mongoUri: process.env.MONGODB_URI,
  mongoDbName: process.env.MONGODB_DB_NAME || "fixmate",
});
