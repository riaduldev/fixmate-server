import { Router } from "express";
import {
  createBooking,
  getMyBookings,
  getTechnicianBookings,
  updateBookingStatus,
} from "./booking.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyCustomer } from "../../middleware/verifyCustomer.js";
import { verifyTechnician } from "../../middleware/verifyTechnician.js";

const router = Router();

// Customer endpoints
router.post("/", verifyToken, verifyCustomer, asyncHandler(createBooking));
router.get("/mine", verifyToken, verifyCustomer, asyncHandler(getMyBookings));

// Technician endpoint
router.get("/technician", verifyToken, verifyTechnician, asyncHandler(getTechnicianBookings));

// Shared: each role may only make its own allowed transitions
// (the controller checks ownership and the status rules).
router.patch("/:id/status", verifyToken, asyncHandler(updateBookingStatus));

export default router;
