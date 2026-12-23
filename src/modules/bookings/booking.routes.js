import { Router } from "express";
import {
  createBooking,
  getMyBookings,
  getTechnicianBookings,
  updateBookingStatus,
} from "./booking.controller.js";
import { createReview } from "./review.controller.js";
import {
  getBookingMessages,
  sendBookingMessage,
} from "./message.controller.js";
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

// Customer: rate + review a paid booking (once, own booking only).
router.patch("/:id/review", verifyToken, verifyCustomer, asyncHandler(createReview));

// Shared: customer <-> assigned technician conversation. The controller
// checks that the caller is one of the booking's two participants.
router.get("/:id/messages", verifyToken, asyncHandler(getBookingMessages));
router.post("/:id/messages", verifyToken, asyncHandler(sendBookingMessage));

// Shared: each role may only make its own allowed transitions
// (the controller checks ownership and the status rules).
router.patch("/:id/status", verifyToken, asyncHandler(updateBookingStatus));

export default router;
