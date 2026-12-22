import { Router } from "express";
import { getServices } from "./service.controller.js";

const router = Router();

// Public endpoint: anyone can browse approved, available services.
// Future write endpoints (create/update/delete) must be added here
// behind the auth middleware in src/middleware/.
router.get("/", getServices);

export default router;
