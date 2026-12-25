import { Router } from "express";
import { getLatestReviews } from "./reviews.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

const router = Router();

// Public: newest real customer reviews (completed + paid bookings only)
// for the home page "What Customers Say" section. No auth needed.
router.get("/latest", asyncHandler(getLatestReviews));

export default router;
