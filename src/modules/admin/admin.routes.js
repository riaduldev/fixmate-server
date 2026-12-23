import { Router } from "express";
import {
  getAllBookings,
  getAllServices,
  getStats,
  getTransactions,
  getUsers,
  updateServiceStatus,
  updateUserRole,
  updateUserVerification,
} from "./admin.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";

const router = Router();

// Every admin route needs a valid session AND the admin role.
router.use(verifyToken, verifyAdmin);

router.get("/stats", asyncHandler(getStats));
router.get("/users", asyncHandler(getUsers));
router.patch("/users/:id/role", asyncHandler(updateUserRole));
router.patch("/users/:id/verify", asyncHandler(updateUserVerification));
router.get("/services", asyncHandler(getAllServices));
router.patch("/services/:id", asyncHandler(updateServiceStatus));
router.get("/bookings", asyncHandler(getAllBookings));
router.get("/transactions", asyncHandler(getTransactions));

export default router;
