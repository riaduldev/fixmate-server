# FixMate Server — Agent Notes

Express 5 (ESM, `"type": "module"`) API for FixMate.

## Commands

```powershell
node index.js          # live entrypoint; listens on PORT (default 5000)
node --check index.js  # syntax check
```

- `npm test` is the default npm placeholder (`exit 1`) — do not use it as a signal.
- No linter or typechecker is configured; verify with `node --check <file>` and runtime requests.

## Architecture & Conventions

- **Entrypoint (`index.js`):** Connects to MongoDB (`connectDB`, `ensurePaymentIndexes`), mounts CORS (`CLIENT_ORIGIN`, `credentials: true`), registers `POST /api/payments/webhook` with `express.raw({ type: "application/json" })` **before** `express.json()`, mounts all `/api/*` routes, and registers `notFound` + `errorHandler` **last**. (`src/index.js` is unused.)
- **Database (`src/config/db.js`):** Native MongoDB driver singleton (`fixmate` db). Collections: `services`, `bookings`, `payments`, `reviews`, and Better Auth's `user`, `session`, `account`, `verification`. Never create a separate `users` collection.
- **Auth (`src/middleware/`):** `verifyToken` validates `Authorization: Bearer <JWT>` with `jose` against `{CLIENT_ORIGIN}/api/auth/jwks`, reads the email, and loads the user from MongoDB so `req.user.role` is always current. `verifyAdmin`, `verifyTechnician`, `verifyCustomer` enforce roles (`403`).
- **Responses & Errors:** Always use `ApiResponse` (`{ statusCode, success, message, data }`) and `ApiError`. Note that `ApiError` uses `statusCode` (not `status`).
- **Analytics (`src/modules/analytics/`):** Aggregation `$project` stages must keep computed fields inside `$project: { ...monthKey(...), amount: "$amount" }` (never as sibling keys on the stage object).
- **Payments (`src/modules/payments/`):** `/create-checkout-session`, `/verify`, and `/webhook` all share `fulfillPayment(session)` for idempotent fulfilment via unique indexes on `bookingId` and `stripeSessionId`.
