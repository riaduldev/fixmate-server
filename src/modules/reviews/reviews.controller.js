import {
  getBookingsCollection,
  getReviewsCollection,
  getUsersCollection,
} from "../../config/db.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId } from "../../utils/mappers.js";

const DEFAULT_LIMIT = 3;
const MAX_LIMIT = 6;

/**
 * GET /api/reviews/latest?limit=3 - public, newest real customer reviews
 * for the home page "What Customers Say" section.
 *
 * Same rules as the public technician ratings: a review is only shown when
 * its booking is completed AND paid. Only whitelisted public fields are
 * returned (no email/phone/auth data). Invalid `limit` values are ignored
 * (default 3, clamped to 1-6) — mirroring GET /api/services.
 */
export async function getLatestReviews(req, res) {
  const parsed = Number.parseInt(req.query.limit, 10);
  const limit = Number.isFinite(parsed)
    ? Math.min(MAX_LIMIT, Math.max(1, parsed))
    : DEFAULT_LIMIT;

  const eligibleBookings = await getBookingsCollection()
    .find(
      { status: "completed", paymentStatus: "paid" },
      { projection: { _id: 1 } }
    )
    .toArray();
  const eligibleBookingIds = eligibleBookings.map((b) => b._id.toString());

  const reviews = eligibleBookingIds.length
    ? await getReviewsCollection()
        .find({ bookingId: { $in: eligibleBookingIds } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray()
    : [];

  // Customer name/photo come from the user collection (public fields only),
  // falling back to the name stored on the review itself.
  const customerIds = [...new Set(reviews.map((review) => review.customerId))]
    .map(toObjectId)
    .filter(Boolean);
  const customers = customerIds.length
    ? await getUsersCollection()
        .find(
          { _id: { $in: customerIds } },
          { projection: { name: 1, image: 1 } }
        )
        .toArray()
    : [];
  const customerById = new Map(
    customers.map((customer) => [customer._id.toString(), customer])
  );

  const items = reviews.map((review) => {
    const customer = customerById.get(review.customerId);
    const rating =
      typeof review.rating === "number"
        ? Math.min(5, Math.max(1, Math.round(review.rating)))
        : 5;
    return {
      id: review._id.toString(),
      rating,
      review: typeof review.review === "string" ? review.review : "",
      serviceTitle: review.serviceTitle ?? "",
      customerName: customer?.name ?? review.customerName ?? "Customer",
      customerImage: customer?.image ?? null,
      createdAt: review.createdAt ?? null,
    };
  });

  return res
    .status(200)
    .json(
      new ApiResponse(200, "Latest reviews fetched successfully", items)
    );
}
