import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";

const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db("fixmate");

const now = new Date();
const service = {
  _id: new ObjectId(),
  title: "Favorite Test Service",
  category: "Smartphone",
  description: "A test service for favorites QA.",
  image: null,
  startingPrice: 1000,
  serviceMode: "Home Visit",
  serviceArea: "Mirpur, Dhaka",
  technicianId: "t_fav_test",
  technicianName: "Fav Tech",
  approvalStatus: "approved",
  isAvailable: true,
  createdAt: now,
  updatedAt: now,
};
await db.collection("services").insertOne(service);
console.log("service id:", service._id.toString());
await client.close();
