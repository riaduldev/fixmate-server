import { getBookingsCollection } from "../../config/db.js";
import { createNotification } from "../users/notification.controller.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";

/** Same limit the client enforces. */
const MAX_MESSAGE_LENGTH = 1000;

/**
 * Load the booking named in the URL and make sure the signed-in user is one
 * of its two participants.
 *
 * Only the booking's customer and its assigned technician may read or send
 * messages - not other customers, not other technicians, not admins.
 * Throws 400 (bad id), 404 (missing) or 403 (not a participant).
 */
async function loadBookingForParticipant(req) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid booking id");
  }

  const booking = await getBookingsCollection().findOne({ _id: id });
  if (!booking) {
    throw new ApiError(404, "Booking not found");
  }

  const isCustomer = booking.customerId === req.user.id;
  const isTechnician =
    Boolean(booking.technicianId) && booking.technicianId === req.user.id;
  if (!isCustomer && !isTechnician) {
    throw new ApiError(403, "You can only view messages for your own bookings");
  }

  return booking;
}

/**
 * GET /api/bookings/:id/messages
 *
 * Returns the booking with its embedded `messages` array (old bookings
 * without the field get an empty array). Loading the thread is treated as
 * reading it, so every message is marked `read: true` for this participant.
 */
export async function getBookingMessages(req, res) {
  const booking = await loadBookingForParticipant(req);
  const messages = Array.isArray(booking.messages) ? booking.messages : [];

  const hasUnread = messages.some((message) => message.read !== true);
  const normalized = hasUnread
    ? messages.map((message) => ({ ...message, read: true }))
    : messages;

  if (hasUnread) {
    await getBookingsCollection().updateOne(
      { _id: booking._id },
      { $set: { messages: normalized } }
    );
  }

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        "Messages fetched successfully",
        withStringId({ ...booking, messages: normalized })
      )
    );
}

/**
 * POST /api/bookings/:id/messages
 * Body: { message: string }
 *
 * The sender identity, role and timestamp are generated here from the
 * verified token - never trusted from the request body.
 */
export async function sendBookingMessage(req, res) {
  const booking = await loadBookingForParticipant(req);

  const text =
    typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!text) {
    throw new ApiError(400, "Message cannot be empty");
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw new ApiError(
      400,
      `Message must be at most ${MAX_MESSAGE_LENGTH} characters`
    );
  }

  const message = {
    senderId: req.user.id,
    senderRole: req.user.role,
    message: text,
    createdAt: new Date(),
    // Nobody has seen it yet; GET marks it read for the participant.
    read: false,
  };

  const updated = await getBookingsCollection().findOneAndUpdate(
    { _id: booking._id },
    { $push: { messages: message } },
    { returnDocument: "after" }
  );
  if (!updated) {
    throw new ApiError(404, "Booking not found");
  }

  const recipientId =
    req.user.id === booking.customerId ? booking.technicianId : booking.customerId;
  if (recipientId) {
    await createNotification(recipientId, {
      type: "new_message",
      title: "New message",
      message: `${req.user.name}: ${text.slice(0, 80)}`,
      bookingId: booking._id.toString(),
      dedupeKey: `new_message:${booking._id.toString()}:${message.createdAt.getTime()}`,
    });
  }

  return res
    .status(201)
    .json(
      new ApiResponse(201, "Message sent", withStringId(updated))
    );
}
