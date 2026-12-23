import { getBookingsCollection, getServicesCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";
import { getTechnicianProfile } from "../../utils/technicians.js";

const BOOKING_STATUSES = ["pending", "accepted", "completed", "cancelled"];

/** A booking in one of these states still counts as an active request. */
const ACTIVE_BOOKING_STATUSES = ["pending", "accepted"];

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
    status: "pending",
    paymentStatus: "unpaid",
    createdAt: now,
    updatedAt: now,
  };

  const result = await getBookingsCollection().insertOne(document);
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
 * Allowed transitions:
 *   technician (own booking): pending -> accepted, accepted -> completed
 *   customer  (own booking):  pending|accepted -> cancelled
 *   admin:                    any status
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
  let allowed = false;

  if (role === "admin") {
    allowed = true;
  } else if (role === "technician" && booking.technicianId === userId) {
    allowed =
      (booking.status === "pending" && status === "accepted") ||
      (booking.status === "accepted" && status === "completed");
  } else if (role === "customer" && booking.customerId === userId) {
    allowed =
      (booking.status === "pending" || booking.status === "accepted") &&
      status === "cancelled";
  }

  if (!allowed) {
    throw new ApiError(403, "You cannot change this booking to that status");
  }

  const updated = await bookings.findOneAndUpdate(
    { _id: id },
    { $set: { status, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  return res
    .status(200)
    .json(new ApiResponse(200, "Booking status updated", withStringId(updated)));
}
