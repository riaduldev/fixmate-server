import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";

/**
 * Global Express error handler (always registered last).
 * Turns ApiError into its status/message and hides unexpected internals
 * behind a generic 500 response (details stay in the server log).
 */
// eslint-disable-next-line no-unused-vars -- Express needs all 4 args to treat this as an error handler
export function errorHandler(error, req, res, next) {
  if (error instanceof ApiError) {
    return res
      .status(error.statusCode)
      .json(new ApiResponse(error.statusCode, error.message, error.errors));
  }

  if (error?.name === "BSONError") {
    return res.status(400).json(new ApiResponse(400, "Invalid id"));
  }

  // Errors raised by multer while parsing an image upload.
  if (error?.name === "MulterError") {
    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? "Image must be 5 MB or smaller"
        : "Invalid image upload";
    return res.status(400).json(new ApiResponse(400, message));
  }

  console.error("Unexpected error:", error);
  return res
    .status(500)
    .json(new ApiResponse(500, "Something went wrong. Please try again."));
}
