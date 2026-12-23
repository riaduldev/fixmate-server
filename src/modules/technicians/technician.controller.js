import {
  getBookingsCollection,
  getReviewsCollection,
  getServicesCollection,
  getUsersCollection,
} from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";

/**
 * Public technician profile system.
 *
 * A technician is a Better Auth user with role "technician" - there is no
 * separate collection. These endpoints only ever return a WHITELISTED set of
 * fields: email, phone and auth data must never leave the server.
 */

/** Round an average to one decimal (4.3333 -> 4.3). */
function roundRating(value) {
  return typeof value === "number" ? Math.round(value * 10) / 10 : null;
}

/**
 * The public fields of a technician user document.
 * Anything not listed here stays private (email, phone, sessions...).
 */
function toPublicTechnician(user) {
  return {
    id: user._id.toString(),
    name: user.name ?? "",
    image: user.image ?? null,
    area: user.area ?? "",
    bio: user.bio ?? "",
    specialty: user.specialty ?? "",
    skills: Array.isArray(user.skills) ? user.skills : [],
    experience: typeof user.experience === "number" ? user.experience : 0,
    serviceAreas: Array.isArray(user.serviceAreas) ? user.serviceAreas : [],
    isVerified: user.isVerified === true,
    memberSince: user.createdAt ?? null,
  };
}

/**
 * Load one technician or explain why it failed:
 * 400 for an invalid id, 404 when the user does not exist or is not a
 * technician (customers/admins have no public technician profile).
 */
async function requireTechnician(rawId) {
  const id = toObjectId(rawId);
  if (!id) {
    throw new ApiError(400, "Invalid technician id");
  }

  const user = await getUsersCollection().findOne({ _id: id });
  if (!user || user.role !== "technician") {
    throw new ApiError(404, "Technician not found");
  }

  return user;
}

/** Ids (as strings) of the technician's completed and paid bookings. */
async function getEligibleBookingIds(technicianId) {
  const bookings = await getBookingsCollection()
    .find(
      { technicianId, status: "completed", paymentStatus: "paid" },
      { projection: { _id: 1 } }
    )
    .toArray();

  return bookings.map((booking) => booking._id.toString());
}

/**
 * GET /api/technicians/:id - public profile of one technician.
 *
 * Combines the public user fields with numbers computed from the real
 * data: completed jobs, average rating/review count (only from completed +
 * paid bookings) and availability (has at least one approved, available
 * service).
 */
export async function getTechnicianById(req, res) {
  const user = await requireTechnician(req.params.id);
  const technicianId = user._id.toString();

  const [totalCompletedJobs, availableServices, eligibleBookingIds] =
    await Promise.all([
      getBookingsCollection().countDocuments({
        technicianId,
        status: "completed",
      }),
      getServicesCollection().countDocuments({
        technicianId,
        approvalStatus: "approved",
        isAvailable: true,
      }),
      getEligibleBookingIds(technicianId),
    ]);

  const [rating] = await getReviewsCollection()
    .aggregate([
      { $match: { bookingId: { $in: eligibleBookingIds } } },
      {
        $group: {
          _id: null,
          averageRating: { $avg: "$rating" },
          reviewCount: { $sum: 1 },
        },
      },
    ])
    .toArray();

  return res.status(200).json(
    new ApiResponse(200, "Technician fetched successfully", {
      ...toPublicTechnician(user),
      totalCompletedJobs,
      averageRating: roundRating(rating?.averageRating),
      reviewCount: rating?.reviewCount ?? 0,
      isAvailable: availableServices > 0,
    })
  );
}

/**
 * GET /api/technicians/:id/services - the technician's public services.
 * Only approved + available documents are ever returned.
 */
export async function getTechnicianServices(req, res) {
  const user = await requireTechnician(req.params.id);

  const services = await getServicesCollection()
    .find({
      technicianId: user._id.toString(),
      approvalStatus: "approved",
      isAvailable: true,
    })
    .sort({ createdAt: -1, _id: -1 })
    .toArray();

  return res
    .status(200)
    .json(
      new ApiResponse(200, "Technician services fetched successfully", services.map(withStringId))
    );
}

/**
 * GET /api/technicians/:id/reviews - reviews of the technician's completed
 * and paid bookings, newest first, plus the average and star distribution.
 *
 * A review is only counted when its booking is completed AND paid, so a
 * pending/unpaid job can never influence the rating.
 */
export async function getTechnicianReviews(req, res) {
  const user = await requireTechnician(req.params.id);
  const eligibleBookingIds = await getEligibleBookingIds(user._id.toString());

  const reviews = await getReviewsCollection()
    .find({ bookingId: { $in: eligibleBookingIds } })
    .sort({ createdAt: -1 })
    .toArray();

  // Customer name/photo come from the user collection (public fields only).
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

  // 5-star to 1-star distribution (always all five buckets).
  const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let ratingSum = 0;
  for (const review of reviews) {
    distribution[review.rating] += 1;
    ratingSum += review.rating;
  }

  const items = reviews.map((review) => {
    const customer = customerById.get(review.customerId);
    return {
      id: review._id.toString(),
      bookingId: review.bookingId,
      serviceTitle: review.serviceTitle ?? "",
      rating: review.rating,
      review: review.review,
      createdAt: review.createdAt,
      customerName: customer?.name ?? review.customerName ?? "Customer",
      customerImage: customer?.image ?? null,
    };
  });

  return res.status(200).json(
    new ApiResponse(200, "Technician reviews fetched successfully", {
      items,
      averageRating: reviews.length ? roundRating(ratingSum / reviews.length) : null,
      reviewCount: reviews.length,
      distribution,
    })
  );
}
