/**
 * An expected, handled API error with an HTTP status code.
 * Throw it inside a controller and catch it to build the JSON response,
 * e.g. throw new ApiError(404, "Service not found").
 */
export class ApiError extends Error {
  constructor(statusCode, message = "Something went wrong", errors = []) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.success = false;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}
