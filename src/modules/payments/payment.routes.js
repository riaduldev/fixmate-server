import { Router } from "express";
import { createCheckoutSession, getMyPayments } from "./payment.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyCustomer } from "../../middleware/verifyCustomer.js";

const router = Router();

router.get("/mine", verifyToken, verifyCustomer, asyncHandler(getMyPayments));
router.post(
  "/checkout/:bookingId",
  verifyToken,
  verifyCustomer,
  asyncHandler(createCheckoutSession)
);

export default router;
