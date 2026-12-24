import { getBookingsCollection, getServicesCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";
import { getTechnicianProfile } from "../../utils/technicians.js";
import { createNotification } from "../users/notification.controller.js";

const BOOKING_STATUSES = [
  "requested",
  "accepted",
  "in-progress",
  "completed",
  "rejected",
  "cancelled",
];

/** A booking in one of these states still counts as an active request. */
const ACTIVE_BOOKING_STATUSES = ["requested", "accepted", "in-progress"];

/**
 * Allowed status changes per role. The booking status is the key, the
 * value lists the statuses it may move to. Technicians and customers can
 * only use these on their own bookings (checked in updateBookingStatus).
 */
const CUSTOMER_TRANSITIONS = {
  requested: ["cancelled"],
};

const TECHNICIAN_TRANSITIONS = {
  requested: ["accepted", "rejected"],
  accepted: ["in-progress"],
  "in-progress": ["completed"],
};

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * POST /api/bookings — a customer requests one of the approved services.
 * The customer identity comes from the verified session, never the body.
 */
export async function createBooking(req, res) {
  const serviceId = toObjectId(req.body?.serviceId);
  if (!serviceId) {
    throw new ApiError(400, "Invalid service id");
  }

  const service = await getServicesCollection().findOne({
    _id: serviceId,
    approvalStatus: "approved",
    isAvailable: true,
  });
  if (!service) {
    throw new ApiError(404, "Service not found or no longer available");
  }

  const technician = await getTechnicianProfile(service.technicianId);

  const phone = cleanString(req.body?.phone);
  if (phone.length < 6 || phone.length > 20) {
    throw new ApiError(400, "Phone number must be 6-20 characters");
  }

  const address = cleanString(req.body?.address);
  if (address.length < 10 || address.length > 300) {
    throw new ApiError(400, "Address must be 10-300 characters");
  }

  const issueDescription = cleanString(req.body?.issueDescription);
  if (issueDescription.length < 20 || issueDescription.length > 1000) {
    throw new ApiError(400, "Issue description must be 20-1000 characters");
  }

  const preferredDate = cleanString(req.body?.preferredDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) {
    throw new ApiError(400, "Preferred date must use the YYYY-MM-DD format");
  }
  const requestedDate = new Date(`${preferredDate}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (Number.isNaN(requestedDate.getTime()) || requestedDate < today) {
    throw new ApiError(400, "Preferred date cannot be in the past");
  }

  const now = new Date();

  // Business rule: one active request per customer and service. Finished or
  // cancelled bookings do not block a new request.
  const existingBooking = await getBookingsCollection().findOne({
    customerEmail: req.user.email,
    serviceId: serviceId.toString(),
    status: { $in: ACTIVE_BOOKING_STATUSES },
  });
  if (existingBooking) {
    throw new ApiError(409, "You already have an active request for this service");
  }

  const document = {
    serviceId: serviceId.toString(),
    serviceTitle: service.title,
    serviceCategory: service.category,
    serviceImage: service.image ?? null,
    startingPrice: service.startingPrice ?? null,
    technicianId: service.technicianId ?? null,
    technicianName: service.technicianName ?? technician?.name ?? null,
    technicianEmail: technician?.email ?? null,
    customerId: req.user.id,
    customerName: req.user.name,
    customerEmail: req.user.email,
    phone,
    address,
    preferredDate,
    issueDescription,
    status: "requested",
    paymentStatus: "unpaid",
    finalAmount: null,
    // Timeline shown in My Bookings. One entry per lifecycle event:
    // created (here), every status change, and "Paid" on payment.
    statusHistory: [{ status: "requested", changedAt: now }],
    // Customer <-> technician conversation. Embedded on purpose: one
    // booking document owns its messages (no extra collection).
    messages: [],
    createdAt: now,
    updatedAt: now,
  };

  const result = await getBookingsCollection().insertOne(document);
  if (service.technicianId) {
    await createNotification(service.technicianId, {
      type: "new_booking_request",
      title: "New booking request",
      message: `${req.user.name} requested ${service.title}`,
      bookingId: result.insertedId.toString(),
      dedupeKey: `new_booking_request:${result.insertedId.toString()}`,
    });
  }
  return res
    .status(201)
    .json(
      new ApiResponse(201, "Booking request sent", withStringId({ ...document, _id: result.insertedId }))
    );
}

/** GET /api/bookings/mine — the signed-in customer's bookings, newest first. */
export async function getMyBookings(req, res) {
  const bookings = await getBookingsCollection()
    .find({ customerId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Your bookings fetched successfully", bookings.map(withStringId)));
}

/** GET /api/bookings/technician — requests assigned to this technician. */
export async function getTechnicianBookings(req, res) {
  const bookings = await getBookingsCollection()
    .find({ technicianId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Booking requests fetched successfully", bookings.map(withStringId)));
}

/**
 * PATCH /api/bookings/:id/status — move a booking through its lifecycle.
 *
 * Allowed transitions (the server is the only authority for this):
 *   technician (own booking): requested -> accepted|rejected,
 *                             accepted  -> in-progress,
 *                             in-progress -> completed (+ finalAmount)
 *   customer   (own booking): requested -> cancelled
 *   admin:                    any other status
 */
export async function updateBookingStatus(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid booking id");
  }

  const status = cleanString(req.body?.status);
  if (!BOOKING_STATUSES.includes(status)) {
    throw new ApiError(400, "Invalid booking status");
  }

  const bookings = getBookingsCollection();
  const booking = await bookings.findOne({ _id: id });
  if (!booking) {
    throw new ApiError(404, "Booking not found");
  }

  const { role, id: userId } = req.user;

  // 1. Ownership first: a different user gets 403, never a state error.
  const isOwner =
    (role === "technician" && booking.technicianId === userId) ||
    (role === "customer" && booking.customerId === userId);
  const isAdmin = role === "admin";
  if (!isAdmin && !isOwner) {
    throw new ApiError(403, "You can only update your own bookings");
  }

  // 2. Then the status pipeline for the caller's role (admin may set any
  //    status, but repeating the current one is pointless -> 409).
  const transitions =
    role === "technician"
      ? TECHNICIAN_TRANSITIONS
      : role === "customer"
        ? CUSTOMER_TRANSITIONS
        : null;
  if (transitions && !(transitions[booking.status] ?? []).includes(status)) {
    throw new ApiError(
      409,
      `A "${booking.status}" booking cannot be changed to "${status}"`
    );
  }
  if (isAdmin && status === booking.status) {
    throw new ApiError(409, "The booking already has this status");
  }

  const updates = { status, updatedAt: new Date() };

  // Completing a job requires the amount the customer has to pay, and it is
  // validated and stored here - never trusted from the frontend as-is.
  if (status === "completed") {
    const finalAmount = Number(req.body?.finalAmount);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      throw new ApiError(400, "Final amount must be a number greater than 0");
    }
    updates.finalAmount = finalAmount;
  }

  // 3. Atomic update: the filter still contains the status (and owner) we
  //    checked above, so of two simultaneous requests only one can match.
  //    The loser gets 409 instead of silently overwriting the winner.
  const filter = { _id: id, status: booking.status };
  if (role === "technician") filter.technicianId = userId;
  if (role === "customer") filter.customerId = userId;

  // $push records the change for the timeline in the SAME atomic update
  // (old bookings may have no array yet, MongoDB creates it).
  const updated = await bookings.findOneAndUpdate(
    filter,
    {
      $set: updates,
      $push: {
        statusHistory: { status, changedAt: updates.updatedAt },
      },
    },
    { returnDocument: "after" }
  );
  if (!updated) {
    throw new ApiError(
      409,
      "This booking was already updated by another request. Refresh and try again."
    );
  }

  if (updated.customerId) {
    const titleMap = {
      accepted: "Booking accepted",
      rejected: "Booking rejected",
      "in-progress": "Work started",
      completed: "Work completed",
    };
    if (titleMap[status]) {
      await createNotification(updated.customerId, {
        type: `booking_${status}`,
        title: titleMap[status],
        message: `Your booking for ${updated.serviceTitle} is now ${status}.`,
        bookingId: id.toString(),
        dedupeKey: `booking_${status}:${id.toString()}`,
      });
    }
  }

  return res
    .status(200)
    .json(new ApiResponse(200, "Booking status updated", withStringId(updated)));
}
