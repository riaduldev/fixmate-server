import {
  getBookingsCollection,
  getPaymentsCollection,
  getServicesCollection,
  getUsersCollection,
} from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";

const APPROVAL_STATUSES = ["pending", "approved", "rejected"];

/** Turn [{ _id: "pending", count: 2 }] into { pending: 2 }. */
function countsByStatus(rows) {
  return Object.fromEntries(rows.map((row) => [row._id ?? "unknown", row.count]));
}

/** GET /api/admin/stats — counters for the admin dashboard. */
export async function getStats(req, res) {
  const [users, technicians, serviceRows, bookingRows, revenueRows] = await Promise.all([
    getUsersCollection().countDocuments(),
    getUsersCollection().countDocuments({ role: "technician" }),
    getServicesCollection()
      .aggregate([{ $group: { _id: "$approvalStatus", count: { $sum: 1 } } }])
      .toArray(),
    getBookingsCollection()
      .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
    getPaymentsCollection()
      .aggregate([
        { $match: { status: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
  ]);

  const services = countsByStatus(serviceRows);
  const bookings = countsByStatus(bookingRows);

  return res.status(200).json(
    new ApiResponse(200, "Statistics fetched successfully", {
      users,
      technicians,
      services: {
        total: serviceRows.reduce((sum, row) => sum + row.count, 0),
        pending: services.pending ?? 0,
        approved: services.approved ?? 0,
        rejected: services.rejected ?? 0,
      },
      bookings: {
        total: bookingRows.reduce((sum, row) => sum + row.count, 0),
        requested: bookings.requested ?? 0,
        accepted: bookings.accepted ?? 0,
        inProgress: bookings["in-progress"] ?? 0,
        completed: bookings.completed ?? 0,
        rejected: bookings.rejected ?? 0,
        cancelled: bookings.cancelled ?? 0,
      },
      revenue: revenueRows[0]?.total ?? 0,
    })
  );
}

/** GET /api/admin/users — every account (no secrets, just profile fields). */
export async function getUsers(req, res) {
  const users = await getUsersCollection()
    .find(
      {},
      {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          image: 1,
          phone: 1,
          area: 1,
          isVerified: 1,
          createdAt: 1,
        },
      }
    )
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Users fetched successfully", users.map(withStringId)));
}

/** GET /api/admin/services — every service, including pending/rejected. */
export async function getAllServices(req, res) {
  const services = await getServicesCollection()
    .find({})
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Services fetched successfully", services.map(withStringId)));
}

/** PATCH /api/admin/services/:id — approve/reject or toggle availability. */
export async function updateServiceStatus(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid service id");
  }

  const updates = {};

  const approvalStatus = req.body?.approvalStatus;
  if (approvalStatus !== undefined) {
    if (!APPROVAL_STATUSES.includes(approvalStatus)) {
      throw new ApiError(400, "approvalStatus must be pending, approved or rejected");
    }
    updates.approvalStatus = approvalStatus;
  }

  const isAvailable = req.body?.isAvailable;
  if (isAvailable !== undefined) {
    if (typeof isAvailable !== "boolean") {
      throw new ApiError(400, "isAvailable must be true or false");
    }
    updates.isAvailable = isAvailable;
  }

  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, "Nothing to update");
  }
  updates.updatedAt = new Date();

  const updated = await getServicesCollection().findOneAndUpdate(
    { _id: id },
    { $set: updates },
    { returnDocument: "after" }
  );
  if (!updated) {
    throw new ApiError(404, "Service not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, "Service updated successfully", withStringId(updated)));
}

/** GET /api/admin/bookings — every booking request. */
export async function getAllBookings(req, res) {
  const bookings = await getBookingsCollection()
    .find({})
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Bookings fetched successfully", bookings.map(withStringId)));
}

const USER_ROLES = ["customer", "technician", "admin"];

/**
 * PATCH /api/admin/users/:id/role — change another user's role.
 * Admins cannot change their own role (that would let them demote
 * themselves and lock the platform out of its last admin).
 */
export async function updateUserRole(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid user id");
  }
  if (req.user.id === id.toString()) {
    throw new ApiError(400, "You cannot change your own role");
  }

  const role = req.body?.role;
  if (!USER_ROLES.includes(role)) {
    throw new ApiError(400, "Role must be customer, technician or admin");
  }

  const updated = await getUsersCollection().findOneAndUpdate(
    { _id: id },
    { $set: { role, updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!updated) {
    throw new ApiError(404, "User not found");
  }

  return res
    .status(200)
    .json(
      new ApiResponse(200, "User role updated", {
        id: updated._id.toString(),
        role: updated.role,
      })
    );
}

/** GET /api/admin/transactions — every payment record. */
export async function getTransactions(req, res) {
  const payments = await getPaymentsCollection()
    .find({})
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Transactions fetched successfully", payments.map(withStringId)));
}

/**
 * PATCH /api/admin/users/:id/verify - turn the "Verified Technician" badge
 * on or off. Only technicians have a public profile to verify, and only an
 * admin reaches this handler (the router applies verifyAdmin).
 */
export async function updateUserVerification(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid user id");
  }

  const isVerified = req.body?.isVerified;
  if (typeof isVerified !== "boolean") {
    throw new ApiError(400, "isVerified must be true or false");
  }

  const user = await getUsersCollection().findOne({ _id: id });
  if (!user) {
    throw new ApiError(404, "User not found");
  }
  if (user.role !== "technician") {
    throw new ApiError(400, "Only technicians can be verified");
  }

  const updated = await getUsersCollection().findOneAndUpdate(
    { _id: id },
    { $set: { isVerified, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  return res
    .status(200)
    .json(
      new ApiResponse(200, "Technician verification updated", {
        id: updated._id.toString(),
        isVerified: updated.isVerified === true,
      })
    );
}
