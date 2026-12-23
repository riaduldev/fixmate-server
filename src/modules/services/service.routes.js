import { Router } from "express";
import {
  createService,
  deleteService,
  getMyServices,
  getServiceById,
  getServices,
  updateService,
} from "./service.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyTechnician } from "../../middleware/verifyTechnician.js";

const router = Router();

// Public endpoints: anyone can browse approved, available services.
router.get("/", asyncHandler(getServices));

// Technician-only endpoints. "/mine" must be registered before "/:id"
// so it is not treated as a service id.
router.get("/mine", verifyToken, verifyTechnician, asyncHandler(getMyServices));
router.post("/", verifyToken, verifyTechnician, asyncHandler(createService));
router.patch("/:id", verifyToken, verifyTechnician, asyncHandler(updateService));
router.delete("/:id", verifyToken, verifyTechnician, asyncHandler(deleteService));

// Public details of one approved, available service (keep last: it
// matches any single path segment).
router.get("/:id", asyncHandler(getServiceById));

export default router;
