import { getBookingsCollection, getReviewsCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";
import { createNotification } from "../users/notification.controller.js";

const MIN_RATING = 1;
const MAX_RATING = 5;
const MAX_REVIEW_LENGTH = 300;

/**
 * PATCH /api/bookings/:id/review - a customer reviews a paid booking.
 *
 * Rules (each one has its own status code):
 *   400  invalid id / rating / review text
 *   403  someone else's booking
 *   404  booking does not exist
 *   409  the booking already has a review
 *
 * The booking's data (serviceId, customerId...) always comes from the
 * database, never from the body.
 */
export async function createReview(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid booking id");
  }

  const booking = await getBookingsCollection().findOne({ _id: id });
  if (!booking) {
    throw new ApiError(404, "Booking not found");
  }

  // Only the customer who made the booking can review it. This also means a
  // technician can never review their own service (they never own bookings).
  if (booking.customerId !== req.user.id) {
    throw new ApiError(403, "You can only review your own bookings");
  }

  // Only a finished job that has actually been paid can be reviewed.
  if (booking.status !== "completed" || booking.paymentStatus !== "paid") {
    throw new ApiError(400, "You can only review a completed and paid booking");
  }

  const reviews = getReviewsCollection();
  const existing = await reviews.findOne({ bookingId: id.toString() });
  if (existing) {
    throw new ApiError(409, "This booking already has a review");
  }

  const rating = req.body?.rating;
  if (!Number.isInteger(rating) || rating < MIN_RATING || rating > MAX_RATING) {
    throw new ApiError(400, "Rating must be an integer between 1 and 5");
  }

  const review = typeof req.body?.review === "string" ? req.body.review.trim() : "";
  if (review.length < 1 || review.length > MAX_REVIEW_LENGTH) {
    throw new ApiError(400, `Review must be 1-${MAX_REVIEW_LENGTH} characters`);
  }

  const now = new Date();
  const document = {
    bookingId: id.toString(),
    serviceId: booking.serviceId,
    serviceTitle: booking.serviceTitle,
    customerId: booking.customerId,
    customerName: booking.customerName,
    rating,
    review,
    createdAt: now,
  };

  const result = await reviews.insertOne(document);
  if (booking.technicianId) {
    await createNotification(booking.technicianId, {
      type: "new_review",
      title: "New review received",
      message: `${booking.customerName} reviewed ${booking.serviceTitle}.`,
      bookingId: id.toString(),
      dedupeKey: `new_review:${id.toString()}`,
    });
  }
  return res
    .status(201)
    .json(
      new ApiResponse(201, "Review submitted", withStringId({ ...document, _id: result.insertedId }))
    );
}
