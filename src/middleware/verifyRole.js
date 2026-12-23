import { ApiError } from "../utils/ApiError.js";

/**
 * Build a middleware that only lets the given roles through.
 * Must run after verifyToken (which fills req.user).
 *
 * @example router.post("/", verifyToken, requireRole("admin"), handler);
 */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, "You must be signed in to do this"));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new ApiError(403, "You do not have permission to do this")
      );
    }
    next();
  };
}
