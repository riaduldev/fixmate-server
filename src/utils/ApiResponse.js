/**
 * Standard success/error JSON shape for every API response:
 *   { statusCode, success, message, data }
 * `success` is derived from the status code (< 400 means success).
 *
 * Example: res.status(200).json(new ApiResponse(200, "Services fetched", services))
 */
export class ApiResponse {
  constructor(statusCode, message = "Success", data = null) {
    this.statusCode = statusCode;
    this.success = statusCode < 400;
    this.message = message;
    this.data = data;
  }
}
