<div align="center">

# FixMate Server

**REST API for the FixMate device & home-appliance repair marketplace**  
Express 5 (ESM) · MongoDB · Better Auth (JWKS/JWT via `jose`) · Stripe Webhooks · PDFKit · ImgBB

[Architecture](#architecture) · [API Reference](#api-reference) · [Quick Start](#quick-start) · [Security](#security--reliability) · [Stripe Webhooks](#stripe-integration) · [Deployment](#deployment--troubleshooting)

[Portfolio](https://riaduldev.vercel.app) · [GitHub](https://github.com/riaduldev) · [LinkedIn](https://www.linkedin.com/in/riaduldev365)

</div>

FixMate Server powers the booking-to-payment backend for the FixMate repair marketplace. It exposes public service discovery, role-based booking workflows, in-booking messaging, notifications, reviews, analytics, PDF invoices, and server-side image uploads. Authentication is issued by Better Auth in `fix-mate-client`; this server verifies Bearer JWTs via JWKS and resolves current roles directly from MongoDB.

---

## Highlights for Reviewers

- **Stateless JWT/JWKS verification with live RBAC:** Verifies Better Auth tokens with `jose` against `{CLIENT_ORIGIN}/api/auth/jwks`, then reads `req.user.role` from MongoDB so stale tokens never keep revoked privileges.
- **Idempotent Stripe fulfillment:** Checkout verification and webhook handling share `fulfillPayment`, protected by unique indexes on `payments.bookingId` and `payments.stripeSessionId`.
- **Safe webhook ingestion:** `POST /api/payments/webhook` is mounted before `express.json()` so raw JSON bodies remain intact for Stripe signature verification.
- **Defense-in-depth:** ObjectId validation, whitelisted enums/sorts, escaped regex search, explicit ownership/participant checks, in-memory image uploads (5 MB max), and whitelisted public technician profiles.

---

## Architecture

```text
fix-mate-client (Next.js / Better Auth)
  ├── Publishes JWKS at {CLIENT_ORIGIN}/api/auth/jwks
  └── Sends Authorization: Bearer <JWT>
                   │
                   ▼
           fix-mate-server (Express 5 ESM, index.js)
             ├── verifyToken (jose + JWKS + MongoDB role lookup)
             ├── verifyAdmin / verifyTechnician / verifyCustomer
             ├── Raw-body Stripe webhook ──► fulfillPayment()
             ├── ImgBB upload relay (Multer memory storage)
             └── PDFKit invoice stream
                   │
                   ▼
           MongoDB (fixmate)
           services · bookings · payments · reviews
           user · session · account · verification
```

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Runtime & API | Node.js (ESM), Express 5, CORS |
| Database | MongoDB native Node.js driver |
| Auth Verification | `jose` (Better Auth JWT/JWKS) |
| Payments & Docs | Stripe Node.js SDK, PDFKit (invoice PDFs) |
| Uploads & Config | Multer (in-memory), ImgBB API, `dotenv` |

---

## Project Structure

```text
.
├── index.js                    # Entrypoint: Express app, raw webhook, route mounting
├── package.json                # Dependencies & scripts
├── .env.example                # Environment variable template
└── src/
    ├── config/
    │   ├── db.js               # MongoDB client, collections, unique indexes
    │   ├── env.js              # Environment loader (source of truth)
    │   └── stripe.js           # Optional Stripe client
    ├── middleware/
    │   ├── verifyToken.js      # Better Auth JWT/JWKS verification + DB user lookup
    │   ├── verifyRole.js       # Shared role authorization helper
    │   ├── verifyAdmin.js      # Admin guard
    │   ├── verifyCustomer.js   # Customer guard
    │   ├── verifyTechnician.js # Technician guard
    │   ├── notFound.js         # JSON 404 handler
    │   └── errorHandler.js     # Global error handler
    ├── modules/                # Feature routes & controllers
    │   ├── admin/
    │   ├── analytics/
    │   ├── bookings/
    │   ├── payments/
    │   ├── services/
    │   ├── technicians/
    │   ├── uploads/
    │   └── users/
    └── utils/
        ├── ApiError.js         # Operational HTTP errors
        ├── ApiResponse.js      # Standard { statusCode, success, message, data }
        ├── asyncHandler.js     # Async error forwarding
        ├── invoicePdf.js       # PDF invoice generator
        ├── mappers.js          # ObjectId & document helpers
        └── technicians.js      # Public technician profile lookup
```

---

## Quick Start

```bash
git clone <your-fixmate-server-repository-url>
cd fix-mate-server
npm ci
cp .env.example .env    # PowerShell: Copy-Item .env.example .env
node index.js           # Starts on http://localhost:5000
```

- Health check: `GET /health` (process health only; does not ping MongoDB).
- Syntax check: `node --check index.js`.

---

## Environment Variables

Loaded via `src/config/env.js`. Never commit real credentials.

| Variable | Required When | Description |
| --- | --- | --- |
| `PORT` | Optional | HTTP port (default `5000`) |
| `CLIENT_ORIGIN` | Auth / CORS | Frontend origin for CORS & JWKS URL (`{CLIENT_ORIGIN}/api/auth/jwks`) |
| `CLIENT_URL` | Stripe Checkout | Redirect base URL for Checkout success/cancel (falls back to `CLIENT_ORIGIN`) |
| `MONGODB_URI` | DB-backed routes | MongoDB connection string |
| `MONGODB_DB_NAME` | Optional | Database name (default `fixmate`) |
| `IMAGE_BB_API_KEY` | Image uploads | Server-side ImgBB API key |
| `STRIPE_SECRET_KEY` | Checkout / verify | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Webhooks | Signing secret for `POST /api/payments/webhook` |
| `STRIPE_PUBLISHABLE_KEY` | Optional | Loaded into config; unused on the server |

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

No shared JWT secret env var is required because signatures are verified against the public JWKS endpoint.

---

## API Reference

Protected routes require `Authorization: Bearer <JWT>`. Most JSON responses follow `{ statusCode, success, message, data }`.

### Services — `/api/services`
| Method & Path | Access | Notes |
| --- | --- | --- |
| `GET /api/services` | Public | Approved & available only. Params: `page` (1), `limit` (9, max 24), `category`, `mode`, `area`, `search`, `sort` (`newest`, `price_asc`, `price_desc`). |
| `GET /api/services/:id` | Public | Service details + public technician summary. |
| `GET /api/services/mine` | Technician | Caller's services (any approval state). |
| `POST /api/services` | Technician | Create listing (`approvalStatus: "pending"`). |
| `PATCH /api/services/:id` | Owner tech | Partial update; content edits reset to `pending`; toggle `isAvailable`. |
| `DELETE /api/services/:id` | Owner tech | Delete owned listing. |

Categories: `Smartphone`, `Laptop & PC`, `Air Conditioner`, `Refrigerator`, `TV`, `Washing Machine`, `Electrical`.

### Bookings, Messages & Reviews — `/api/bookings`
| Method & Path | Access | Notes |
| --- | --- | --- |
| `POST /api/bookings` | Customer | Fields: `serviceId`, `phone`, `address`, `preferredDate` (`YYYY-MM-DD`), `issueDescription`. |
| `GET /api/bookings/mine` | Customer | Caller's bookings. |
| `GET /api/bookings/technician` | Technician | Bookings assigned to caller. |
| `PATCH /api/bookings/:id/status` | Owner / Admin | Enforced transitions; `completed` requires positive `finalAmount`. |
| `PATCH /api/bookings/:id/review` | Customer | Completed + paid booking only; `{ rating: 1-5, review }`; one per booking. |
| `GET /api/bookings/:id/messages` | Participant | Read conversation between booking customer and technician. |
| `POST /api/bookings/:id/messages` | Participant | Send message (`message`, max 1,000 chars). |

Statuses: `requested`, `accepted`, `in-progress`, `completed`, `rejected`, `cancelled`.

### Users, Favorites & Notifications — `/api/users`
| Method & Path | Access | Notes |
| --- | --- | --- |
| `GET /api/users/me` | Signed in | Own profile fields. |
| `GET /api/users/favorites` | Customer | Approved & available favorites. |
| `POST /api/users/favorites/:serviceId` | Customer | Add favorite. |
| `DELETE /api/users/favorites/:serviceId` | Customer | Remove favorite. |
| `GET /api/users/notifications` | Signed in | List notifications. |
| `GET /api/users/notifications/unread-count` | Signed in | Returns unread count. |
| `PATCH /api/users/notifications/read-all` | Signed in | Mark all read. |
| `PATCH /api/users/notifications/:id/read` | Signed in | Mark single notification read. |

### Technicians — `/api/technicians` *(Public)*
| Method & Path | Notes |
| --- | --- |
| `GET /api/technicians/:id` | Whitelisted public profile (no email/phone/auth) + computed summaries. |
| `GET /api/technicians/:id/services` | Approved & available services. |
| `GET /api/technicians/:id/reviews` | Reviews for completed, paid bookings + rating distribution. |

### Payments & Invoices — `/api/payments`
| Method & Path | Access | Notes |
| --- | --- | --- |
| `GET /api/payments/mine` | Customer | Caller's payment records. |
| `POST /api/payments/create-checkout-session` | Customer | `{ bookingId }` only; server reads `finalAmount` (USD). Returns Checkout `url`. |
| `GET /api/payments/verify?session_id=...` | Customer | Fetches session from Stripe, verifies ownership, fulfills if paid. |
| `GET /api/payments/:bookingId/invoice` | Owner customer | Streams PDF invoice for paid booking. |
| `POST /api/payments/webhook` | Stripe sig | Raw-body webhook handler for `checkout.session.completed`. |

### Uploads, Analytics & Admin
- **Uploads:** `POST /api/uploads/image` (Signed in, multipart `image`, max 5 MB, ImgBB relay)
- **Analytics:** `GET /api/analytics/{admin,technician,customer}` (matching role)
- **Admin:** `GET /api/admin/{stats,users,services,bookings,transactions}` (lists capped at 200), `PATCH /api/admin/users/:id/role`, `PATCH /api/admin/users/:id/verify`, `PATCH /api/admin/services/:id`
- **Health:** `GET /` (plain text), `GET /health` (process health)

---

## Database

Single shared MongoDB client connected at startup (`MONGODB_DB_NAME`, default `fixmate`):

| Collection | Purpose |
| --- | --- |
| `services` | Service listings, approval & availability state |
| `bookings` | Requests, status history, embedded messages |
| `payments` | Confirmed Stripe payments (`bookingId` & `stripeSessionId` unique indexes) |
| `reviews` | Ratings/reviews for paid, completed bookings |
| `user` | Better Auth users + role, profile, favorites, notifications |
| `session`, `account`, `verification` | Better Auth auth records |

---

## Stripe Integration

- Amounts are always computed from the booking's `finalAmount` (USD); never trusted from client input.
- Both `GET /api/payments/verify` and `POST /api/payments/webhook` invoke `fulfillPayment()`, keeping payment records and booking statuses idempotent.
- Local webhook forwarding:

```sh
stripe listen --forward-to localhost:5000/api/payments/webhook
```

---

## Security & Reliability

- **Async & error handling:** `asyncHandler` forwards rejections to `errorHandler`; unexpected errors log server-side and return generic `500` JSON.
- **CORS & secrets:** `CORS` allows `CLIENT_ORIGIN` with credentials; Stripe & ImgBB keys remain strictly server-side.
- **Validation:** ObjectId checks, role guards (`401`/`403`), booking state machine rules, ownership checks, and in-memory 5 MB upload limits.

---

## Available Scripts

| Command | Behavior |
| --- | --- |
| `node index.js` | Starts the server on `PORT` or `5000` |
| `node --check index.js` | Syntax check |
| `npm test` | Placeholder (`Error: no test specified`) |

---

## Deployment & Troubleshooting

- **Deploy:** Run `npm ci`, set env vars, and start with `node index.js`. If MongoDB fails at startup, the error is logged while `/health` still responds.
- **`401 Unauthorized`:** Check the Bearer token and ensure `CLIENT_ORIGIN` matches the reachable Better Auth JWKS endpoint.
- **`403 Forbidden`:** Account role or resource ownership does not permit the action.
- **Webhook signature errors:** Verify `STRIPE_WEBHOOK_SECRET` and confirm the raw JSON body reaches `/api/payments/webhook` before `express.json()`.

---

## Author

**Riadul Islam**

- Portfolio: [riaduldev.vercel.app](https://riaduldev.vercel.app)
- GitHub: [github.com/riaduldev](https://github.com/riaduldev)
- LinkedIn: [linkedin.com/in/riaduldev365](https://www.linkedin.com/in/riaduldev365)
