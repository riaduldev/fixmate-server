import { requireRole } from "./verifyRole.js";

/** Only technicians may continue. Use after verifyToken. */
export const verifyTechnician = requireRole("technician");
