import { getBookingsCollection, getPaymentsCollection, getUsersCollection, getServicesCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";

/** Filters that consider a payment "paid" – covers both legacy `status`
   and the newer `paymentStatus` fields so we never count unpaid or failed
   payments as revenue. */
const PAID_PAYMENT_FILTER = { $or: [{ status: "paid" }, { paymentStatus: "paid" }] };

/** Known booking statuses that the status‑distribution chart always shows,
   even when the count is zero. */
const ALL_STATUSES = [
  "requested",
  "accepted",
  "in-progress",
  "completed",
  "rejected",
  "cancelled",
];

/** ---------------------------------------------------------------------
   Helper: turn a MongoDB date (or null) into a "YYYY‑MM" string.
   Falls back to `createdAt` when the primary field is missing.
   ------------------------------------------------------------------- */
function monthKey(dateField) {
  return {
    month: {
      $dateToString: {
        format: "%Y-%m",
        date: { $ifNull: [dateField, "$createdAt"] },
      },
    },
  };
}

/* ---------------------------------------------------------------------
   Admin analytics – platform‑wide counters + charts.
   ------------------------------------------------------------------- */
export async function getAdminAnalytics(req, res) {
  try {
    /* ---- 1. Basic counts --------------------------------------------------- */
    const [
      totalUsers,
      totalCustomers,
      totalTechnicians,
      totalServices,
      totalBookings,
      completedBookings,
      pendingBookings,
    ] = await Promise.all([
      getUsersCollection().countDocuments(),
      getUsersCollection().countDocuments({ role: "customer" }),
      getUsersCollection().countDocuments({ role: "technician" }),
      getServicesCollection().countDocuments(),
      getBookingsCollection().countDocuments(),
      getBookingsCollection().countDocuments({ status: "completed" }),
      getBookingsCollection().countDocuments({ status: "requested" }),
    ]);

    /* ---- 2. Revenue (paid payments only) --------------------------------- */
    const revenueRows = await getPaymentsCollection()
      .aggregate([
        { $match: PAID_PAYMENT_FILTER },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray();
    const revenue = revenueRows.length ? revenueRows[0].total : 0;

    /* ---- 3. Recent bookings (latest 5) ----------------------------------- */
    const recentDocs = await getBookingsCollection()
      .find({})
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray();
    const recentBookings = recentDocs.map(withStringId).map((b) => ({
      id: b.id,
      serviceTitle: b.serviceTitle,
      status: b.status,
      createdAt: b.createdAt,
    }));

    /* ---- 4. Monthly revenue chart ---------------------------------------- */
    const monthlyRows = await getPaymentsCollection()
      .aggregate([
        { $match: PAID_PAYMENT_FILTER },
        { $project: { ...monthKey("$paidAt"), amount: "$amount" } },
        { $group: { _id: "$month", total: { $sum: "$amount" } } },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    const monthlyRevenue = monthlyRows.map((r) => ({
      month: r._id,
      value: r.total,
    }));

    /* ---- 5. Booking status distribution (all statuses, zeros filled) ----- */
    const statusRows = await getBookingsCollection()
      .aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray();
    const statusMap = new Map(
      statusRows.map((r) => [r._id ?? "unknown", r.count])
    );
    const bookingStatusDistribution = ALL_STATUSES.map((s) => ({
      status: s,
      count: statusMap.get(s) ?? 0,
    }));

    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          "Admin analytics fetched successfully",
          {
            users: totalUsers,
            customers: totalCustomers,
            technicians: totalTechnicians,
            services: totalServices,
            bookings: {
              total: totalBookings,
              completed: completedBookings,
              pending: pendingBookings,
            },
            revenue,
            recentBookings,
            monthlyRevenue,
            bookingStatusDistribution,
          }
        )
      );
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.statusCode).json(new ApiError(error.statusCode, error.message));
    return res.status(500).json(new ApiError(500, "Unexpected error"));
  }
}

/* ---------------------------------------------------------------------
   Technician analytics – data that belongs to the logged‑in technician.
   ------------------------------------------------------------------- */
export async function getTechnicianAnalytics(req, res) {
  const techId = req.user.id;

  try {
    /* ---- 1. Assigned bookings counts ------------------------------------ */
    const [
      totalBookings,
      pendingBookings,
      inProgressBookings,
      completedJobs,
    ] = await Promise.all([
      getBookingsCollection().countDocuments({ technicianId: techId }),
      getBookingsCollection().countDocuments({
        technicianId: techId,
        status: "requested",
      }),
      getBookingsCollection().countDocuments({
        technicianId: techId,
        status: "in-progress",
      }),
      getBookingsCollection().countDocuments({
        technicianId: techId,
        status: "completed",
      }),
    ]);

    /* ---- 2. Total earnings from paid payments assigned to this tech ----- */
    const earningsRows = await getPaymentsCollection()
      .aggregate([
        { $match: { technicianId: techId, $or: [{ status: "paid" }, { paymentStatus: "paid" }] } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray();
    const totalEarnings = earningsRows.length ? earningsRows[0].total : 0;

    /* ---- 3. Monthly completed jobs (group by updatedAt) ----------------- */
    const monthlyRows = await getBookingsCollection()
      .aggregate([
        {
          $match: {
            technicianId: techId,
            status: "completed",
          },
        },
        {
          $project: monthKey("$updatedAt"),
        },
        {
          $group: { _id: "$month", count: { $sum: 1 } },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    const monthlyCompleted = monthlyRows.map((r) => ({
      month: r._id,
      value: r.count,
    }));

    /* ---- 4. Recent assigned bookings (latest 5) ----------------------- */
    const recentDocs = await getBookingsCollection()
      .find({ technicianId: techId })
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray();
    const recentBookings = recentDocs.map(withStringId).map((b) => ({
      id: b.id,
      serviceTitle: b.serviceTitle,
      status: b.status,
      createdAt: b.createdAt,
    }));

    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          "Technician analytics fetched successfully",
          {
            totalBookings,
            pendingBookings,
            inProgressBookings,
            completedJobs,
            totalEarnings,
            monthlyCompleted,
            recentBookings,
          }
        )
      );
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.statusCode).json(new ApiError(error.statusCode, error.message));
    return res.status(500).json(new ApiError(500, "Unexpected error"));
  }
}

/* ---------------------------------------------------------------------
   Customer analytics – data that belongs to the logged‑in customer.
   ------------------------------------------------------------------- */
export async function getCustomerAnalytics(req, res) {
  const custId = req.user.id;

  try {
    /* ---- 1. Booking counts ------------------------------------------------ */
    const [
      totalBookings,
      activeBookings,
      completedBookings,
      cancelledBookings,
    ] = await Promise.all([
      getBookingsCollection().countDocuments({ customerId: custId }),
      getBookingsCollection().countDocuments({
        customerId: custId,
        status: { $in: ["requested", "accepted", "in-progress"] },
      }),
      getBookingsCollection().countDocuments({ customerId: custId, status: "completed" }),
      getBookingsCollection().countDocuments({ customerId: custId, status: "cancelled" }),
    ]);

    /* ---- 2. Total amount paid (from the payments collection) ------------- */
    const paidRows = await getPaymentsCollection()
      .aggregate([
        {
          $match: {
            customerId: custId,
            $or: [{ status: "paid" }, { paymentStatus: "paid" }],
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray();
    const totalAmountPaid = paidRows.length ? paidRows[0].total : 0;

    /* ---- 3. Recent bookings (latest 5) ---------------------------------- */
    const recentDocs = await getBookingsCollection()
      .find({ customerId: custId })
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray();
    const recentBookings = recentDocs.map(withStringId).map((b) => ({
      id: b.id,
      serviceTitle: b.serviceTitle,
      status: b.status,
      createdAt: b.createdAt,
    }));

    /* ---- 4. Booking status distribution (all statuses, zeros filled) ----- */
    const statusRows = await getBookingsCollection()
      .aggregate([
        { $match: { customerId: custId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray();
    const statusMap = new Map(
      statusRows.map((r) => [r._id ?? "unknown", r.count])
    );
    const bookingStatusDistribution = ALL_STATUSES.map((s) => ({
      status: s,
      count: statusMap.get(s) ?? 0,
    }));

    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          "Customer analytics fetched successfully",
          {
            totalBookings,
            activeBookings,
            completedBookings,
            cancelledBookings,
            totalAmountPaid,
            recentBookings,
            bookingStatusDistribution,
          }
        )
      );
  } catch (error) {
    if (error instanceof ApiError) return res.status(error.statusCode).json(new ApiError(error.statusCode, error.message));
    return res.status(500).json(new ApiError(500, "Unexpected error"));
  }
}
