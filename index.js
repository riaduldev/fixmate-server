import express from "express";
import cors from "cors";
import { env } from "./src/config/env.js";
import { connectDB, ensurePaymentIndexes } from "./src/config/db.js";
import { errorHandler } from "./src/middleware/errorHandler.js";
import { notFound } from "./src/middleware/notFound.js";
import { asyncHandler } from "./src/utils/asyncHandler.js";
import serviceRoutes from "./src/modules/services/service.routes.js";
import bookingRoutes from "./src/modules/bookings/booking.routes.js";
import analyticsRoutes from "./src/modules/analytics/analytics.routes.js";
import userRoutes from "./src/modules/users/user.routes.js";
import paymentRoutes from "./src/modules/payments/payment.routes.js";
import adminRoutes from "./src/modules/admin/admin.routes.js";
import technicianRoutes from "./src/modules/technicians/technician.routes.js";
import reviewRoutes from "./src/modules/reviews/reviews.routes.js";
import uploadRoutes from "./src/modules/uploads/upload.routes.js";
import { handleStripeWebhook } from "./src/modules/payments/payment.controller.js";
import { rateLimiter } from "./src/middleware/rateLimit.js";

const app = express();
const PORT = env.port;

// Behind Vercel/Render proxies: trust the first hop so req.ip is the real
// client (the rate limiter and logs depend on it), and hide Express.
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Middleware
app.use(
  cors({
    origin: env.clientOrigin,
    credentials: true,
  })
);

// Conservative security headers on every API response (no CSP here: the
// API returns JSON/PDF only, and a CSP cannot break JSON consumers).
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
});

// Brute-force / scraping brake for the whole API (webhook exempt).
app.use("/api", rateLimiter);

// Revive a closed MongoDB topology before it can poison the API routes:
// connectDB() reconnects whenever the shared client is not connected.
// (Mounted on /api only so /health keeps responding when the DB is down.)
app.use("/api", async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// Stripe needs the RAW request body to verify its signature, so this route
// must be registered before the JSON parser below.
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  asyncHandler(handleStripeWebhook)
);

app.use(express.json({ limit: "100kb" }));

// Default route
app.get("/", (req, res) => {
  res.send("FixMate Server is Running!");
});

// Health check route
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "FixMate API is healthy",
  });
});

// API routes
app.use("/api/services", serviceRoutes); // public list/detail + technician management
app.use("/api/bookings", bookingRoutes); // customer requests + technician responses
app.use("/api/users", userRoutes); // signed-in user profile
app.use("/api/payments", paymentRoutes); // customer payment records + Stripe checkout
app.use("/api/admin", adminRoutes); // admin-only management
app.use("/api/technicians", technicianRoutes); // public technician profiles
app.use("/api/uploads", uploadRoutes); // image uploads (ImgBB proxy)
app.use("/api/analytics", analyticsRoutes); // analytics (admin / technician / customer)
app.use("/api/reviews", reviewRoutes); // public latest reviews (home page testimonials)

// 404 + global error handler must be registered LAST
app.use(notFound);
app.use(errorHandler);

// Start server (connect to MongoDB first; keep running even if the DB is
// unreachable so /health still responds — API endpoints will error).
async function startServer() {
  try {
    await connectDB();
    await ensurePaymentIndexes();
    console.log("Connected to MongoDB");
  } catch (error) {
    console.error("Failed to connect to MongoDB:", error.message);
  }

  app.listen(PORT, () => {
    console.log(`FixMate server running on http://localhost:${PORT}`);
  });
}

startServer();
