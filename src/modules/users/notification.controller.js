import { getUsersCollection } from "../../config/db.js";
import { toObjectId } from "../../utils/mappers.js";
import { ApiError } from "../../utils/ApiError.js";

const MAX_NOTIFICATIONS = 100;

export async function createNotification(userId, { type, title, message, bookingId = null, dedupeKey = null }) {
  const users = getUsersCollection();
  const userObjectId = toObjectId(userId);
  if (!userObjectId) return null;
  const key = dedupeKey || `${type}:${bookingId || "none"}`;
  const notification = {
    id: new (await import("mongodb")).ObjectId().toString(),
    type,
    title,
    message,
    bookingId: bookingId ? String(bookingId) : null,
    isRead: false,
    createdAt: new Date(),
    dedupeKey: key,
  };
  // Prevent duplicates by dedupeKey
  const result = await users.updateOne(
    { _id: userObjectId, "notifications.dedupeKey": { $ne: key } },
    {
      $push: {
        notifications: {
          $each: [notification],
          $slice: -MAX_NOTIFICATIONS,
        },
      },
    }
  );
  if (result.modifiedCount === 0) return null; // duplicate
  return notification;
}

export async function getNotifications(req, res) {
  const users = getUsersCollection();
  const user = await users.findOne({ _id: toObjectId(req.user.id) }, { projection: { notifications: 1 } });
  const notifications = (user?.notifications || []).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.status(200).json({ success: true, data: notifications });
}

export async function getUnreadCount(req, res) {
  const users = getUsersCollection();
  const user = await users.findOne({ _id: toObjectId(req.user.id) }, { projection: { notifications: 1 } });
  const count = (user?.notifications || []).filter((n) => !n.isRead).length;
  res.status(200).json({ success: true, data: { count } });
}

export async function markRead(req, res) {
  const id = req.params.id;
  if (!toObjectId(id)) throw new ApiError(400, "Invalid notification id");
  const users = getUsersCollection();
  const result = await users.updateOne(
    { _id: toObjectId(req.user.id), "notifications.id": id },
    { $set: { "notifications.$.isRead": true } }
  );
  if (result.matchedCount === 0) throw new ApiError(404, "Notification not found");
  res.status(200).json({ success: true, message: "Marked as read" });
}

export async function markAllRead(req, res) {
  const users = getUsersCollection();
  await users.updateOne(
    { _id: toObjectId(req.user.id) },
    { $set: { "notifications.$[].isRead": true } }
  );
  res.status(200).json({ success: true, message: "All marked as read" });
}
