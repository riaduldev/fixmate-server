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
| `CLIENT_ORIGIN` | Frontend origin, e.g. `http://localhost:3000` (CORS + session verification) |
| `MONGODB_URI` | MongoDB connection string |
| `MONGODB_DB_NAME` | Database name (default `fixmate`) |
| `STRIPE_SECRET_KEY` | Stripe key (payment flow not connected yet) |
| `STRIPE_PUBLISHABLE_KEY` | Stripe key (payment flow not connected yet) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook secret (not used yet) |

## Authentication

Better Auth runs inside the Next.js client app. Protected endpoints verify the
browser session by forwarding the request's cookies to
`{CLIENT_ORIGIN}/api/auth/get-session` (`src/middleware/verifyToken.js`) and then
check the role (`verifyAdmin` / `verifyCustomer` / `verifyTechnician`).
The Better Auth `user` collection IS the app's users collection.

Responses always use the envelope:
`{ statusCode, success, message, data }`.

## Endpoints

### Services (`/api/services`)

- `GET /` (public) - approved + available only.
  Query: `limit` (default `6`, clamped `1`-`20`), `category` (exact),
  `mode` (`Home Visit` | `Shop Drop-off`, exact), `area` (exact
  `serviceArea`), `q` (regex on title/category), `sort` (`newest` default,
  `price-asc`, `price-desc`, `title-asc`). Invalid values are ignored.
- `GET /:id` (public) - one approved + available service. The response also
  includes a `technician` object (`id`, `name`, `image`, `area`, `bio`) looked
  up from the user collection, or `null`.
- `POST /` (technician) - create a service; saved as `pending` until an admin
  approves it.
- `GET /mine` (technician) - own services, any status.
- `PATCH /:id` (technician) - edit own service; content edits reset it to
  `pending`. Accepts `isAvailable` to hide/show it.

### Bookings (`/api/bookings`)

- `POST /` (customer) - body: `serviceId`, `phone`, `address`,
  `preferredDate` (YYYY-MM-DD, today or later), `issueDescription` (20-1000
  chars). The service must still be approved + available, and the customer
  identity comes from the session. One active request per customer/service:
  a second one returns `409 You already have an active request for this
  service` (`pending`/`accepted` count as active).
- `GET /mine` (customer) - own bookings.
- `GET /technician` (technician) - requests assigned to this technician.
- `PATCH /:id/status` (signed-in owner/admin) - `{ status }`.
  Technician: `pending -> accepted -> completed`; customer:
  `pending|accepted -> cancelled`; admin: any.

### Users (`/api/users`)

- `GET /me` (signed-in) - own profile document.

### Payments (`/api/payments`)

- `GET /mine` (customer) - own payment records (empty until Stripe is wired).

### Admin (`/api/admin`, admin only)

- `GET /stats` - user/service/booking counters + revenue.
- `GET /users`, `GET /services`, `GET /bookings`, `GET /transactions`.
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

`services`, `bookings`, `payments`, and Better Auth's `user`, `session`,
`account`, `verification`.
