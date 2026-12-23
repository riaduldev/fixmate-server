/**
 * Wrap an async route handler so rejected promises reach Express's error
 * middleware instead of crashing the request.
 *
 * @example router.get("/", asyncHandler(getServices));
 */
export function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}
