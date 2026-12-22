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
| `CLIENT_ORIGIN` | Frontend origin for CORS, e.g. `http://localhost:3000` |
| `MONGODB_URI` | MongoDB connection string |
| `MONGODB_DB_NAME` | Database name (default `fixmate`) |

## Services API

### `GET /api/services` (public)

Returns only services with `approvalStatus: "approved"` and
`isAvailable: true`, newest first (`createdAt` descending).

Query params:

- `limit` — max results, default `6`, clamped to `1`–`20` (home page uses `6`)
- `category` — exact category match (values below)
- `q` — case-insensitive search in `title` or `category`

Response shape:

```json
{ "statusCode": 200, "success": true, "message": "Services fetched successfully", "data": [/* services */] }
```

Each service uses `id` (string) instead of MongoDB's `_id`.

### Categories (canonical values)

`Smartphone`, `Laptop & PC`, `Air Conditioner`, `Refrigerator`, `TV`,
`Washing Machine`, `Electrical`

### Service document shape (collection: `services`)

```json
{
  "title": "iPhone Screen Replacement",
  "category": "Smartphone",
  "image": "https://example.com/screen.jpg",
  "startingPrice": 4500,
  "serviceMode": "Home Visit",
  "technicianName": "Rakib Hasan",
  "approvalStatus": "approved",
  "isAvailable": true,
  "createdAt": "2026-01-01T00:00:00.000Z"
}
```

`serviceMode` is either `"Home Visit"` or `"Shop Drop-off"`.
Documents that are pending/rejected or unavailable are never returned by the API.
