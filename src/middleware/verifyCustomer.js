import { requireRole } from "./verifyRole.js";

/** Only customers may continue. Use after verifyToken. */
export const verifyCustomer = requireRole("customer");
