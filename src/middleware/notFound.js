import { ApiResponse } from "../utils/ApiResponse.js";

/** Catch-all for unknown API routes (registered just before errorHandler). */
export function notFound(req, res) {
  res.status(404).json(new ApiResponse(404, "API route not found"));
}
