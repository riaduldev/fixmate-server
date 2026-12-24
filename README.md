# FixMate Server

Express 5 REST API for FixMate, a home and shop-drop-off repair service
platform. The API supports customer bookings, technician service listings,
admin moderation, and payment processing. The runnable entrypoint is the
root-level `index.js`.

## Table of contents

- [Project overview](#project-overview)
- [Key features](#key-features)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Installation and setup](#installation-and-setup)
- [Environment variables](#environment-variables)
- [API documentation](#api-documentation)
- [Authentication and authorization](#authentication-and-authorization)
- [Database](#database)
- [Stripe integration](#stripe-integration)
- [Available scripts](#available-scripts)
- [Error handling and security](#error-handling-and-security)
- [Deployment and troubleshooting](#deployment-and-troubleshooting)

## Project overview

FixMate Server is the backend API for the FixMate repair marketplace. It
provides endpoints for browsing repair services, arranging and managing
bookings, communicating about a booking, collecting reviews, and handling
payments. Technicians manage service listings, while admins moderate listings
and accounts. User authentication is provided by Better Auth in the client
application; this server verifies its JWTs and reads current user roles from
MongoDB.

## Key features

- Public search and browsing of approved, available repair services, with
  category, area, mode, search, sort, and pagination filters.
- Technician service creation and management, including admin approval.
- Customer booking requests and role-specific booking status transitions.
- Booking conversations, user favorites, and in-app notifications.
- Public technician profiles, completed-and-paid booking reviews, and
  technician/customer/admin analytics.
- Stripe Checkout, signed webhook processing, payment verification, and
  downloadable PDF invoices.
- Authenticated image uploads to ImgBB.

## Tech stack

- Node.js with ECMAScript modules
- Express 5 and CORS
- MongoDB native Node.js driver
- Better Auth JWTs verified with `jose`
- Stripe Node.js SDK
- Multer for in-memory multipart uploads
- ImgBB API for image hosting
- PDFKit for invoice generation
- `dotenv` for local environment configuration

## Project structure

```text
.
├── index.js                    # Live Express entrypoint and route mounting
├── package.json                # Dependencies and npm scripts
├── .env.example                # Environment template (review values before use)
└── src/
    ├── config/
    │   ├── db.js                # MongoDB connection, collections, indexes
    │   ├── env.js               # Loads and exposes environment variables
    │   └── stripe.js            # Optional Stripe client
    ├── middleware/
    │   ├── verifyToken.js       # Better Auth JWT/JWKS verification
    │   ├── verifyRole.js        # Shared role authorization
    │   ├── verifyAdmin.js       # Admin role guard
    │   ├── verifyCustomer.js    # Customer role guard
    │   ├── verifyTechnician.js  # Technician role guard
    │   ├── notFound.js          # API 404 response
    │   └── errorHandler.js      # Global API error handler
    ├── modules/                 # Feature routes and controllers
    │   ├── admin/
    │   ├── analytics/
    │   ├── bookings/
    │   ├── payments/
    │   ├── services/
    │   ├── technicians/
    │   ├── uploads/
    │   └── users/
    └── utils/
        ├── ApiError.js          # Expected HTTP errors
        ├── ApiResponse.js       # Standard JSON response helper
        ├── asyncHandler.js      # Forwards async route errors to Express
        ├── invoicePdf.js        # PDF invoice generator
        ├── mappers.js           # MongoDB ObjectId and document helpers
        └── technicians.js       # Technician user-profile lookup
```

`src/index.js` is an unimplemented placeholder. Start the server using the
root `index.js`.

## Installation and setup

1. Clone the repository and enter the server directory:

   ```sh
   git clone <your-fixmate-server-repository-url>
   cd fix-mate-server
   ```

2. Install the locked dependencies:

   ```sh
   npm ci
   ```

3. Create a local `.env` file. In PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   On macOS/Linux, use `cp .env.example .env`. Edit `.env` with the values
   described below. Keep real credentials out of source control.

4. Start the server from the server root:

   ```sh
   node index.js
   ```

   By default, the server listens on port `5000`. Check `GET /health` for the
   process health response.

## Environment variables

`src/config/env.js` is the source of truth for variables read by this server.
The values below are safe examples only; replace credentials locally and do
not commit them.

| Variable | Required when | Description |
| --- | --- | --- |
| `PORT` | Optional | HTTP port; defaults to `5000`. |
| `CLIENT_ORIGIN` | Using authenticated endpoints | Frontend origin used for CORS and to locate/verify JWTs at `{CLIENT_ORIGIN}/api/auth/jwks`. |
| `CLIENT_URL` | Using Stripe Checkout | Frontend base URL for Stripe success/cancel redirects; defaults to `CLIENT_ORIGIN`. |
| `MONGODB_URI` | Using database-backed endpoints | MongoDB connection URI. The server logs a connection failure and still starts, but database-backed requests will not work. |
| `MONGODB_DB_NAME` | Optional | MongoDB database name; defaults to `fixmate`. |
| `IMAGE_BB_API_KEY` | Using image uploads | ImgBB API key used only by the server when forwarding an uploaded image. |
| `STRIPE_SECRET_KEY` | Using Checkout or verification | Secret key used by the server-side Stripe client. |
| `STRIPE_WEBHOOK_SECRET` | Using the Stripe webhook | Signing secret used to validate incoming Stripe webhook requests. |
| `STRIPE_PUBLISHABLE_KEY` | Optional/reference only | Read into server configuration, but not used by the server code. |

Example `.env` values (replace placeholders; do not use them as credentials):

```dotenv
PORT=5000
CLIENT_ORIGIN=http://localhost:3000
CLIENT_URL=http://localhost:3000
MONGODB_URI=mongodb://127.0.0.1:27017
MONGODB_DB_NAME=fixmate
IMAGE_BB_API_KEY=replace_with_imgbb_api_key
STRIPE_SECRET_KEY=sk_test_replace_me
STRIPE_WEBHOOK_SECRET=whsec_replace_me
STRIPE_PUBLISHABLE_KEY=pk_test_replace_me
```

The current `.env.example` also contains `JWT_SECRET`, but this server does
not read it: JWT signatures are verified using the public JWKS endpoint
published by the auth application.

## API documentation

Protected endpoints require `Authorization: Bearer <JWT>` unless noted.
Role-specific endpoints also require the listed role. Unless specified
otherwise, most successful JSON responses use
`{ "statusCode", "success", "message", "data" }`. Notification, health, and
webhook handlers use simpler JSON bodies; `/` returns plain text and the
invoice endpoint returns a PDF.

### Service listings — `/api/services`

| Method and path | Access | Description |
| --- | --- | --- |
| `GET /api/services` | Public | List approved, available services. Optional query parameters: `page` (default `1`), `limit` (default `9`, clamped to `1`–`24`), `category`, `mode` (`Home Visit` or `Shop Drop-off`), `area`, `search` (title/category), and `sort` (`newest`, `price_asc`, `price_desc`). |
| `GET /api/services/:id` | Public | Get an approved, available service and its public technician summary. |
| `GET /api/services/mine` | Technician | List the signed-in technician's services in any approval state. |
| `POST /api/services` | Technician | Create a service listing; it starts as `pending`. |
| `PATCH /api/services/:id` | Owning technician | Update a listing. Content changes return it to `pending`; `isAvailable` can be toggled. |
| `DELETE /api/services/:id` | Owning technician | Delete a listing. |

Service categories are `Smartphone`, `Laptop & PC`, `Air Conditioner`,
`Refrigerator`, `TV`, `Washing Machine`, and `Electrical`.

### Bookings and conversations — `/api/bookings`

| Method and path | Access | Description |
| --- | --- | --- |
| `POST /api/bookings` | Customer | Request an available service. Body fields: `serviceId`, `phone`, `address`, `preferredDate` (`YYYY-MM-DD`), and `issueDescription`. |
| `GET /api/bookings/mine` | Customer | List the signed-in customer's bookings. |
| `GET /api/bookings/technician` | Technician | List bookings assigned to the signed-in technician. |
| `PATCH /api/bookings/:id/status` | Booking owner or admin | Change a booking status subject to role-specific transition rules. Completing a job requires a positive `finalAmount`. |
| `PATCH /api/bookings/:id/review` | Customer | Review the customer's own completed and paid booking; body: `{ "rating": 1-5, "review": "..." }`. One review per booking. |
| `GET /api/bookings/:id/messages` | Customer or assigned technician | Read the booking conversation. |
| `POST /api/bookings/:id/messages` | Customer or assigned technician | Send a message; body: `{ "message": "..." }`, maximum 1,000 characters. |

Booking statuses are `requested`, `accepted`, `in-progress`, `completed`,
`rejected`, and `cancelled`. Customers can cancel their own requested booking.
Technicians can accept or reject a requested booking, move an accepted booking
to `in-progress`, and complete an in-progress booking. Admins can set a
different valid status.

### User profile, favorites, and notifications — `/api/users`

| Method and path | Access | Description |
| --- | --- | --- |
| `GET /api/users/me` | Signed in | Read the signed-in user's profile. |
| `GET /api/users/favorites` | Customer | List the customer's currently approved, available favorites. |
| `POST /api/users/favorites/:serviceId` | Customer | Add a service to favorites. |
| `DELETE /api/users/favorites/:serviceId` | Customer | Remove a service from favorites. |
| `GET /api/users/notifications` | Signed in | List the user's notifications. |
| `GET /api/users/notifications/unread-count` | Signed in | Get the unread notification count. |
| `PATCH /api/users/notifications/read-all` | Signed in | Mark all notifications read. |
| `PATCH /api/users/notifications/:id/read` | Signed in | Mark one notification read. |

Favorites and notifications are stored on the user's existing MongoDB document.

### Technician profiles — `/api/technicians`

All routes in this group are public.

| Method and path | Description |
| --- | --- |
| `GET /api/technicians/:id` | Public technician profile and computed job, review, and availability summaries. |
| `GET /api/technicians/:id/services` | The technician's approved, available services. |
| `GET /api/technicians/:id/reviews` | Reviews for completed, paid bookings, with rating summary and distribution. |

Public profiles return a whitelist of profile fields; they do not return
account email, phone, or authentication data.

### Payments and invoices — `/api/payments`

| Method and path | Access | Description |
| --- | --- | --- |
| `GET /api/payments/mine` | Customer | List the customer's payment records. |
| `POST /api/payments/create-checkout-session` | Customer | Start or reuse Checkout for an owned, completed, unpaid booking with a valid final amount. Body: `{ "bookingId": "..." }`. Returns a Checkout `url`. |
| `GET /api/payments/verify?session_id=...` | Customer | Retrieve a Checkout session from Stripe, verify ownership and payment status, and fulfil a confirmed payment. |
| `GET /api/payments/:bookingId/invoice` | Customer who owns a paid booking | Download the booking's PDF invoice. |
| `POST /api/payments/webhook` | Stripe signature; no Bearer token | Receive Stripe webhook events. This route is registered in `index.js` before the JSON body parser. |

The webhook handles `checkout.session.completed`. See
[Stripe integration](#stripe-integration) for details.

### Image uploads — `/api/uploads`

| Method and path | Access | Description |
| --- | --- | --- |
| `POST /api/uploads/image` | Signed in | Upload one image as multipart form-data using the `image` field (maximum 5 MB); returns the ImgBB URL. |

### Analytics — `/api/analytics`

All routes require a valid JWT and the matching role.

| Method and path | Access | Description |
| --- | --- | --- |
| `GET /api/analytics/admin` | Admin | Platform totals, paid revenue, recent bookings, monthly revenue, and booking-status distribution. |
| `GET /api/analytics/technician` | Technician | Assigned booking counts, earnings, monthly completed jobs, and recent bookings. |
| `GET /api/analytics/customer` | Customer | Booking counts, paid amount, recent bookings, and booking-status distribution. |

### Administration — `/api/admin`

All routes require a valid JWT and the admin role.

| Method and path | Description |
| --- | --- |
| `GET /api/admin/stats` | Summary counts and revenue. |
| `GET /api/admin/users` | List accounts with selected profile fields (up to 200). |
| `PATCH /api/admin/users/:id/role` | Set a user's role (`customer`, `technician`, or `admin`); admins cannot change their own role. |
| `PATCH /api/admin/users/:id/verify` | Set `{ "isVerified": true }` or `false` for a technician. |
| `GET /api/admin/services` | List services in any approval state (up to 200). |
| `PATCH /api/admin/services/:id` | Set `approvalStatus` (`pending`, `approved`, `rejected`) and/or `isAvailable`. |
| `GET /api/admin/bookings` | List bookings (up to 200). |
| `GET /api/admin/transactions` | List payment records (up to 200). |

### Root and health

| Method and path | Access | Description |
| --- | --- | --- |
| `GET /` | Public | Simple server-running message. |
| `GET /health` | Public | Process health response. It does not check MongoDB connectivity. |

Unknown routes return a JSON 404 response.

## Authentication and authorization

Authentication is handled by Better Auth in the client application. Its JWT
plugin publishes public keys at
`{CLIENT_ORIGIN}/api/auth/jwks`. For protected routes, clients send:

```http
Authorization: Bearer <JWT>
```

`src/middleware/verifyToken.js` verifies the token signature with `jose` and
checks that the issuer and audience match `CLIENT_ORIGIN`. It reads the email
from the verified token, looks up the user in MongoDB, and attaches the current
user ID, profile fields, and role to the request. The role is taken from the
database, so a stale token cannot preserve an old role after a role update.

`verifyAdmin`, `verifyCustomer`, and `verifyTechnician` enforce roles after
token verification. Missing or invalid authentication returns `401`; an
authenticated user without the required role receives `403`. Booking
controllers also enforce ownership and participant checks.

## Database

The server uses the MongoDB native driver and the database named by
`MONGODB_DB_NAME` (default: `fixmate`). `MONGODB_URI` is required for database
access. One shared client is connected during startup.

| Collection | Purpose |
| --- | --- |
| `services` | Technician service listings and their approval/availability state. |
| `bookings` | Repair requests, status history, and embedded conversation messages. |
| `payments` | Confirmed Stripe payment records. |
| `reviews` | Customer ratings and reviews for paid, completed bookings. |
| `user` | Better Auth users and FixMate profile, role, favorites, and notification data. |
| `session`, `account`, `verification` | Better Auth authentication records in the same database. |

Technicians are users with the `technician` role; the server does not create a
separate technicians collection. At startup, the server creates unique
indexes on `payments.bookingId` and `payments.stripeSessionId` to support
idempotent payment fulfilment.

## Stripe integration

Stripe is configured with `STRIPE_SECRET_KEY`. A customer can start Checkout
only for their own completed booking; the amount is read from the booking's
`finalAmount`, not accepted from the request body. The checkout currency is
USD. `CLIENT_URL` (or its `CLIENT_ORIGIN` fallback) supplies the success and
cancel redirect base.

Payment confirmation is handled through both the authenticated
`GET /api/payments/verify` endpoint and the Stripe webhook. Both call the
shared `fulfillPayment` function, which upserts one payment record and marks
the booking paid. Unique indexes on booking and session IDs make repeat
fulfilment idempotent.

The webhook endpoint is `POST /api/payments/webhook`. Configure Stripe to send
`checkout.session.completed` events to the deployed URL and set
`STRIPE_WEBHOOK_SECRET`. The raw JSON request body must be preserved for
signature verification; the server registers this route before
`express.json()`.

For local development with the Stripe CLI, forward events to the local
endpoint:

```sh
stripe listen --forward-to localhost:5000/api/payments/webhook
```

Use the CLI-provided webhook signing secret only in your local `.env`; never
publish it.

## Available scripts

`package.json` defines one npm script:

| Command | Behavior |
| --- | --- |
| `npm test` | Placeholder that prints `Error: no test specified` and exits with status 1; no automated test suite is configured. |

There is no `start` or `dev` npm script. Run the server with `node index.js`.
For a syntax check, run `node --check index.js`.

## Error handling and security

- Async route handlers forward rejected promises through `asyncHandler` to
  the global error handler.
- `ApiError` carries an HTTP status and message. Unknown errors are logged
  server-side and return a generic `500` response; invalid MongoDB ObjectIds
  and upload errors receive client error responses.
- Routes validate relevant IDs, request fields, role permissions, resource
  ownership, booking transitions, and uploaded image size/type.
- CORS is configured with `CLIENT_ORIGIN` and credentials enabled.
- JWT verification uses the auth application's public JWKS; no JWT signing
  private key is stored by this server.
- Stripe and ImgBB credentials remain server-side. The upload handler keeps
  the image in memory (up to 5 MB) and forwards it to ImgBB instead of saving
  it to disk.
- Public technician responses use an explicit field whitelist.

Keep `.env` out of version control and use HTTPS and restricted secret access
in deployed environments.

## Deployment and troubleshooting

- Install dependencies with `npm ci`, set the environment variables for the
  deployment environment, and run `node index.js`. The process listens on
  `PORT` or `5000`.
- Ensure the host can reach MongoDB and that the MongoDB network access rules
  allow the deployed server. A failed database connection is logged, but the
  process still starts so `/health` can respond; this does not mean database
  operations are ready.
- Set `CLIENT_ORIGIN` to the exact frontend origin used by CORS and the
  Better Auth JWKS endpoint. Set `CLIENT_URL` to the frontend URL for Stripe
  redirects when it differs from that origin.
- Set `STRIPE_SECRET_KEY` for Checkout and verification. Configure the
  webhook URL and `STRIPE_WEBHOOK_SECRET` separately if using webhooks.
- Set `IMAGE_BB_API_KEY` to enable image uploads. Without it, that endpoint
  returns a configuration error.
- If an authenticated request returns `401`, check the Bearer token and that
  `CLIENT_ORIGIN` points to the auth application's reachable JWKS endpoint.
  A `403` indicates the account role or resource ownership does not permit
  the operation.
- If the process starts but database-backed requests fail, check
  `MONGODB_URI`, `MONGODB_DB_NAME`, network access, and startup logs.
- If payment webhooks are rejected, confirm the configured signing secret
  matches the webhook endpoint and that the original raw request body reaches
  the server unchanged.
