import express from "express";
import cors from "cors";
import { env } from "./src/config/env.js";
import { connectDB } from "./src/config/db.js";
import serviceRoutes from "./src/modules/services/service.routes.js";

const app = express();
const PORT = env.port;

// Middleware
app.use(
  cors({
    origin: env.clientOrigin,
    credentials: true,
  })
);

app.use(express.json());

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

// Services API (public list of approved, available services)
app.use("/api/services", serviceRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
  });
});

// Start server (connect to MongoDB first; keep running even if the DB is
// unreachable so /health still responds — services endpoints will error).
async function startServer() {
  try {
    await connectDB();
    console.log("Connected to MongoDB");
  } catch (error) {
    console.error("Failed to connect to MongoDB:", error.message);
  }

  app.listen(PORT, () => {
    console.log(`FixMate server running on http://localhost:${PORT}`);
  });
}

startServer();