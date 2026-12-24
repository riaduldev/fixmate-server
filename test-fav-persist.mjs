import fs from "fs";
import "dotenv/config";
import { MongoClient } from "mongodb";

const token = fs.readFileSync("/tmp/opencode/fav-token.txt", "utf8").trim();
const base = "http://localhost:5000";
const SERVICE_ID = "6b2c7df81ac4afdc581cb173";

// Add the favorite.
const post = await fetch(`${base}/api/users/favorites/${SERVICE_ID}`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` },
});
console.log("POST status:", post.status);

// Check the user document.
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db("fixmate");
const user = await db.collection("user").findOne({ email: "favtest@example.com" });
console.log("user.favoriteServiceIds:", JSON.stringify(user?.favoriteServiceIds));

// Remove it again (cleanup).
const del = await fetch(`${base}/api/users/favorites/${SERVICE_ID}`, {
  method: "DELETE",
  headers: { Authorization: `Bearer ${token}` },
});
console.log("DELETE status:", del.status);
await client.close();
