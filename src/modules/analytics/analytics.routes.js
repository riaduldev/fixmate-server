import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyTechnician } from "../../middleware/verifyTechnician.js";
import { verifyCustomer } from "../../middleware/verifyCustomer.js";
import {
  getAdminAnalytics,
  getTechnicianAnalytics,
  getCustomerAnalytics,
} from "./analytics.controller.js";

const router = Router();

/* Every analytics endpoint requires a valid session.  The role‑specific
   middleware then checks that the caller really is the intended participant. */
router.use(verifyToken);

router.get("/admin", verifyAdmin, asyncHandler(getAdminAnalytics));
router.get("/technician", verifyTechnician, asyncHandler(getTechnicianAnalytics));
router.get("/customer", verifyCustomer, asyncHandler(getCustomerAnalytics));

export default router;
