import { Router } from "express";
import { getMyPayments } from "./payment.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyCustomer } from "../../middleware/verifyCustomer.js";

const router = Router();

router.get("/mine", verifyToken, verifyCustomer, asyncHandler(getMyPayments));

export default router;
