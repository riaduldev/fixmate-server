# FixMate Server

Express 5 (ESM) API for FixMate. The live entrypoint is the root `index.js`
(`node index.js`); feature code lives under `src/` and is mounted from there.

## Run

```powershell
node index.js   # listens on PORT, default 5000
```

## Environment variables (`.env`, see `.env.example`)

| Variable | Purpose |
| --- | --- |
| `PORT` | Server port (default `5000`) |
| `CLIENT_ORIGIN` | Frontend origin, e.g. `http://localhost:3000` (CORS + JWT issuer/audience + JWKS URL) |
| `CLIENT_URL` | Frontend base URL used in Stripe redirect links (falls back to `CLIENT_ORIGIN`) |
| `MONGODB_URI` | MongoDB connection string |
| `MONGODB_DB_NAME` | Database name (default `fixmate`) |
| `IMAGE_BB_API_KEY` | ImgBB API key for `/api/uploads/image` |
| `STRIPE_SECRET_KEY` | Stripe secret key (test mode is fine) |
| `STRIPE_PUBLISHABLE_KEY` | Stripe publishable key (kept for reference; checkout runs server-side) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (`stripe listen` prints it) |

## Authentication

Better Auth runs inside the Next.js client app and signs JWTs with the key pair
its `jwt` plugin publishes at `{CLIENT_ORIGIN}/api/auth/jwks`. Protected
endpoints send `Authorization: Bearer <token>`; `src/middleware/verifyToken.js`
verifies the signature with `jose` against that JWKS endpoint (`401` when the
token is missing or invalid), reads the email from the verified token, and
loads the user from MongoDB so the role is always current. Role middlewares
(`verifyAdmin` / `verifyCustomer` / `verifyTechnician`) then answer `403` for
the wrong role. The Better Auth `user` collection IS the app's users
collection. Clients get a token from `GET {CLIENT_ORIGIN}/api/auth/token`
(requires the Better Auth session cookie).

Responses always use the envelope:
`{ statusCode, success, message, data }`.

## Endpoints

### Services (`/api/services`)

- `GET /` (public) - approved + available only.
  Query: `page` (1-based, default `1`), `limit` (page size, default `9`,
  clamped `1`-`24`), `category` (exact), `mode` (`Home Visit` |
  `Shop Drop-off`, exact), `area` (exact `serviceArea`), `search` (escaped,
  case-insensitive regex on title or category), `sort` (`newest` default,
  `price_asc`, `price_desc` - price sorts use the document field
  `startingPrice`; `_id` is the tie-breaker for a stable order). All
  filtering/sorting/pagination runs in MongoDB. Response data:
  `{ items, total, totalPages }`, where `total` counts the same filter.
  Invalid values are ignored.
- `GET /:id` (public) - one approved + available service. The response also
  includes a `technician` object (`id`, `name`, `image`, `area`, `bio`) looked
  up from the user collection, or `null`.
- `POST /` (technician) - create a service; saved as `pending` until an admin
  approves it.
- `GET /mine` (technician) - own services, any status.
- `PATCH /:id` (technician) - edit own service; content edits reset it to
  `pending`. Accepts `isAvailable` to hide/show it.
- `DELETE /:id` (technician) - delete own service.

### Bookings (`/api/bookings`)

- `POST /` (customer) - body: `serviceId`, `phone`, `address`,
  `preferredDate` (YYYY-MM-DD, today or later), `issueDescription` (20-1000
  chars). The service must still be approved + available, and the customer
  identity comes from the session. One active request per customer/service:
  a second one returns `409 You already have an active request for this
  service` (`requested`/`accepted`/`in-progress` count as active).
- `GET /mine` (customer) - own bookings.
- `GET /technician` (technician) - requests assigned to this technician.
- `PATCH /:id/review` (customer) - `{ rating: 1-5, review: "..." }`, only for
  the customer's own completed + paid booking, once per booking (`409` when a
  review already exists; `400`/`403`/`404` otherwise).
- `PATCH /:id/status` (signed-in owner/admin) - `{ status }`.
  Statuses: `requested`, `accepted`, `in-progress`, `completed`, `rejected`,
  `cancelled`. Technician (own booking): `requested -> accepted|rejected`,
  `accepted -> in-progress`, `in-progress -> completed` (also requires a
  positive `finalAmount`, which the server validates and stores). Customer
  (own booking): `requested -> cancelled`. Admin: any other status.
- `GET /:id/messages` (signed-in customer or assigned technician) - fetch
  conversation messages for a booking.
- `POST /:id/messages` (signed-in customer or assigned technician) - send a
  message (`{ message }`, max 1000 chars) on a booking.

### Technicians (`/api/technicians`, public)

A technician is a Better Auth user with `role: "technician"` - no separate
collection. Only whitelisted public fields are returned (never email, phone
or auth data).

- `GET /:id` - public profile: `id`, `name`, `image`, `area`, `bio`,
  `specialty`, `skills`, `experience`, `serviceAreas`, `isVerified`,
  `memberSince`, plus computed `totalCompletedJobs`, `averageRating`,
  `reviewCount` (only reviews of completed + paid bookings) and
  `isAvailable` (has at least one approved, available service).
  `400` for an invalid id, `404` when the user is missing or not a technician.
- `GET /:id/services` - only `approvalStatus: "approved"` and
  `isAvailable: true` services of that technician.
- `GET /:id/reviews` - reviews of that technician's completed + paid
  bookings, newest first: `{ items, averageRating, reviewCount, distribution }`
  (`distribution` = 5..1 star buckets; customer name/photo joined from the
  user collection).

### Users (`/api/users`)

- `GET /me` (signed-in) - own profile document.

### Payments (`/api/payments`)

- `GET /mine` (customer) - own payment records.
- `POST /create-checkout-session` (customer) - body `{ bookingId }` only.
  Starts (or reuses the open) Stripe Checkout session for an own, completed,
  unpaid booking with a final amount; returns `{ url }`. The amount always
  comes from the booking (`Math.round(finalAmount * 100)`), never the client.
- `GET /verify?session_id=` (customer) - retrieves the Checkout session from
  Stripe, checks it belongs to this customer and is paid, then fulfils it.
  Returns `{ paymentStatus, payment? }`. Safe to call repeatedly.
- `POST /webhook` - Stripe webhook (raw body + signature, registered before
  `express.json()` in `index.js`). On `checkout.session.completed` it fulfils
  the payment.
- `GET /:bookingId/invoice` (customer) - downloads the PDF invoice of a
  booking. The booking must belong to the caller and must have a payment
  record with `paymentStatus: "paid"`; otherwise `403` (not the owner),
  `404` (booking or payment missing) or `409` (not paid). The response is
  a PDF (`application/pdf`) with `Content-Disposition: attachment;
  filename="FixMate-Invoice-<bookingId>.pdf"`. Invoice data comes from the
  `bookings` and `payments` collections only.

Fulfilment (`fulfillPayment(session)` in `payment.controller.js`) is the ONE
function shared by `/verify` and the webhook: it upserts a single payment
record (`$setOnInsert`, unique indexes on `bookingId`/`stripeSessionId`) and
then marks the booking `paymentStatus: "paid"`. Replays are idempotent.

### Payment document shape (collection: `payments`)

`bookingId`, `serviceTitle`, `customerName`, `customerEmail`,
`technicianName`, `technicianEmail`, `amount`, `currency` (`usd`),
`transactionId` (Stripe payment intent), `stripeSessionId`,
`paymentStatus` (`paid`), `paidAt`, plus `customerId`/`technicianId` for
existing queries. Unique indexes: `bookingId`, `stripeSessionId`.

### Uploads (`/api/uploads`)

- `POST /image` (signed-in, multipart field `image`, max 5 MB) - uploads the
  image to ImgBB using the server's `IMAGE_BB_API_KEY` and returns `{ url }`.
  The API key never reaches the browser.

### Analytics (`/api/analytics`, signed-in)

- `GET /admin` (admin) - platform-wide counts (`users`, `customers`, `technicians`,
  `services`, `bookings`), paid `revenue`, `recentBookings`, `monthlyRevenue`,
  and `bookingStatusDistribution`.
- `GET /technician` (technician) - assigned booking counts, `totalEarnings`,
  `monthlyCompleted`, and `recentBookings`.
- `GET /customer` (customer) - booking counts, `totalAmountPaid`,
  `recentBookings`, and `bookingStatusDistribution`.

### Admin (`/api/admin`, admin only)

- `GET /stats` - user/technician/service/booking counters + revenue.
- `GET /users`, `GET /services`, `GET /bookings`, `GET /transactions`.
- `PATCH /users/:id/role` - `{ role: "customer"|"technician"|"admin" }`
  (admins cannot change their own role).
- `PATCH /users/:id/verify` - `{ isVerified: boolean }` - toggles the public
  "Verified Technician" badge (technicians only).
- `PATCH /services/:id` - `{ approvalStatus?: "pending"|"approved"|"rejected",
  isAvailable?: boolean }`.

### Categories (canonical values)

`Smartphone`, `Laptop & PC`, `Air Conditioner`, `Refrigerator`, `TV`,
`Washing Machine`, `Electrical`

### Service document shape (collection: `services`)

```json
{
  "title": "iPhone Screen Replacement",
  "category": "Smartphone",
  "description": "Optional details",
  "image": "https://example.com/screen.jpg",
  "startingPrice": 4500,
  "serviceMode": "Home Visit",
  "serviceArea": "Mirpur, Dhaka",
  "technicianId": "better-auth-user-id",
  "technicianName": "Rakib Hasan",
  "approvalStatus": "approved",
  "isAvailable": true,
  "createdAt": "2026-01-01T00:00:00.000Z"
}
```

`serviceMode` is either `"Home Visit"` or `"Shop Drop-off"`.
Documents that are pending/rejected or unavailable are never returned by the
public list/detail endpoints.

### Collections

`services`, `bookings`, `payments`, `reviews`, and Better Auth's `user`,
`session`, `account`, `verification`.

Technician public profile fields live on the Better Auth `user` document:
`specialty`, `skills` (string[]), `experience` (number), `serviceAreas`
(string[]), `isVerified` (boolean; `input: false`, so users cannot set it
themselves).
