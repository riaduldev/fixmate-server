import { Router } from "express";
import {
  createCheckoutSession,
  getMyPayments,
  verifyCheckoutSession,
} from "./payment.controller.js";
import { getInvoice } from "./invoice.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyCustomer } from "../../middleware/verifyCustomer.js";

const router = Router();

// The Stripe webhook is NOT here: it needs the raw request body, so it is
// registered directly in index.js before express.json().

router.get("/mine", verifyToken, verifyCustomer, asyncHandler(getMyPayments));
router.post(
  "/create-checkout-session",
  verifyToken,
  verifyCustomer,
  asyncHandler(createCheckoutSession)
);
router.get(
  "/verify",
  verifyToken,
  verifyCustomer,
  asyncHandler(verifyCheckoutSession)
);
router.get(
  "/:bookingId/invoice",
  verifyToken,
  verifyCustomer,
  asyncHandler(getInvoice)
);

export default router;
