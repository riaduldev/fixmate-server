import { Router } from "express";
import {
  getTechnicianById,
  getTechnicianReviews,
  getTechnicianServices,
} from "./technician.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

const router = Router();

// Public: anyone (even signed out) can view a technician's profile.
router.get("/:id", asyncHandler(getTechnicianById));
router.get("/:id/services", asyncHandler(getTechnicianServices));
router.get("/:id/reviews", asyncHandler(getTechnicianReviews));

export default router;
