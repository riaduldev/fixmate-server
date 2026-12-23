import { requireRole } from "./verifyRole.js";

/** Only admins may continue. Use after verifyToken. */
export const verifyAdmin = requireRole("admin");
