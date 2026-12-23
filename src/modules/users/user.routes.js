import { Router } from "express";
import { getMe } from "./user.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";

const router = Router();

router.get("/me", verifyToken, asyncHandler(getMe));

export default router;
