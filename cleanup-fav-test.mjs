import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";

const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db("fixmate");

const serviceId = "6b2c7df81ac4afdc581cb173";
await db.collection("services").deleteOne({ _id: new ObjectId(serviceId) });

for (const email of ["favtest@example.com", "fachtest2@example.com"]) {
  const user = await db.collection("user").findOne({ email });
  if (user) {
    await db.collection("account").deleteMany({ userId: user._id });
    await db.collection("session").deleteMany({ userId: user._id });
    await db.collection("user").deleteOne({ _id: user._id });
  }
}

console.log("test data removed");
await client.close();
