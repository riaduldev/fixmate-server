import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { MongoClient } from 'mongodb';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;


const client = new MongoClient("mongodb://<db_username>:<db_password>@ac-2cxpoee-shard-00-00.ey9ljrw.mongodb.net:27017,ac-2cxpoee-shard-00-01.ey9ljrw.mongodb.net:27017,ac-2cxpoee-shard-00-02.ey9ljrw.mongodb.net:27017/?ssl=true&replicaSet=atlas-bljlko-shard-0&authSource=admin");
export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

// Middleware
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN,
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

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`FixMate server running on http://localhost:${PORT}`);
});