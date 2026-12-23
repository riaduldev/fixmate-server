import { getServicesCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";
import { getTechnicianProfile } from "../../utils/technicians.js";

/** The only category values the platform understands (see README). */
const CATEGORIES = [
  "Smartphone",
  "Laptop & PC",
  "Air Conditioner",
  "Refrigerator",
  "TV",
  "Washing Machine",
  "Electrical",
];

const SERVICE_MODES = ["Home Visit", "Shop Drop-off"];

/**
 * Allowed ?sort= values mapped to MongoDB sort documents.
 * Anything else falls back to the default (newest first).
 * (The price field is stored as `startingPrice` in the service document.)
 */
const SERVICE_SORTS = {
  newest: { createdAt: -1 },
  price_asc: { startingPrice: 1 },
  price_desc: { startingPrice: -1 },
};

/** Escape user input so it can be safely used inside a RegExp (for ?search=). */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Validate and pick the editable service fields from a request body.
 * With requireAll=true (create) every field must be valid.
 * With requireAll=false (update) only the fields that were sent are checked.
 */
function parseServiceFields(body, { requireAll }) {
  const data = {};

  const title = cleanString(body.title);
  if (requireAll || body.title !== undefined) {
    if (title.length < 5) {
      throw new ApiError(400, "Title must be at least 5 characters");
    }
    data.title = title;
  }

  const category = cleanString(body.category);
  if (requireAll || body.category !== undefined) {
    if (!CATEGORIES.includes(category)) {
      throw new ApiError(400, "Invalid category");
    }
    data.category = category;
  }

  if (requireAll || body.startingPrice !== undefined) {
    const startingPrice = Number(body.startingPrice);
    if (!Number.isFinite(startingPrice) || startingPrice <= 0) {
      throw new ApiError(400, "Starting price must be a number greater than 0");
    }
    data.startingPrice = startingPrice;
  }

  const serviceMode = cleanString(body.serviceMode);
  if (requireAll || body.serviceMode !== undefined) {
    if (!SERVICE_MODES.includes(serviceMode)) {
      throw new ApiError(400, "Service mode must be Home Visit or Shop Drop-off");
    }
    data.serviceMode = serviceMode;
  }

  // Optional free-text fields: saved as empty strings when omitted.
  for (const field of ["description", "image", "serviceArea", "estimatedDuration"]) {
    if (requireAll || body[field] !== undefined) {
      data[field] = cleanString(body[field]);
    }
  }

  return data;
}

/**
 * GET /api/services — public list of approved, available services.
 *
 * Query params (all optional, invalid values are ignored):
 *   ?limit=6                 newest first; default 6, clamped to 1–20
 *   ?category=Smartphone     exact category match (see README for values)
 *   ?mode=Home Visit         exact service mode (Home Visit | Shop Drop-off)
 *   ?area=Mirpur             exact service area match
 *   ?search=phone            case-insensitive search in title or category
 *   ?sort=newest             newest | price_asc | price_desc
 *
 * Only documents with approvalStatus "approved" and isAvailable true
 * are ever returned, whatever the filters are.
 */
export async function getServices(req, res) {
  const category =
    typeof req.query.category === "string" ? req.query.category.trim() : "";
  const search =
    typeof req.query.search === "string" ? req.query.search.trim() : "";
  const mode = typeof req.query.mode === "string" ? req.query.mode.trim() : "";
  const area = typeof req.query.area === "string" ? req.query.area.trim() : "";
  const sort =
    typeof req.query.sort === "string" ? req.query.sort.trim() : "newest";

  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(parsedLimit, 1), 20)
    : 6;

  const filter = {
    approvalStatus: "approved",
    isAvailable: true,
  };
  if (category) {
    filter.category = category;
  }
  if (mode && SERVICE_MODES.includes(mode)) {
    filter.serviceMode = mode;
  }
  if (area) {
    filter.serviceArea = area;
  }
  if (search) {
    const pattern = new RegExp(escapeRegExp(search), "i");
    filter.$or = [{ title: pattern }, { category: pattern }];
  }

  const services = await getServicesCollection()
    .find(filter)
    .sort(SERVICE_SORTS[sort] ?? SERVICE_SORTS.newest)
    .limit(limit)
    .toArray();

  return res
    .status(200)
    .json(
      new ApiResponse(200, "Services fetched successfully", services.map(withStringId))
    );
}

/**
 * GET /api/services/:id — public details of one approved, available service.
 * The technician's public profile (name, photo, area, bio) is attached so the
 * details page can show it without a second request.
 */
export async function getServiceById(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid service id");
  }

  const service = await getServicesCollection().findOne({
    _id: id,
    approvalStatus: "approved",
    isAvailable: true,
  });
  if (!service) {
    throw new ApiError(404, "Service not found");
  }

  const profile = await getTechnicianProfile(service.technicianId);
  const technician = profile
    ? {
        id: profile.id,
        name: profile.name,
        image: profile.image,
        area: profile.area,
        bio: profile.bio,
      }
    : null;

  return res
    .status(200)
    .json(
      new ApiResponse(200, "Service fetched successfully", {
        ...withStringId(service),
        technician,
      })
    );
}

/**
 * POST /api/services — a technician lists a new service.
 * New services start as "pending" and only appear publicly after an
 * admin approves them. The technician identity always comes from the
 * verified session, never from the request body.
 */
export async function createService(req, res) {
  const fields = parseServiceFields(req.body ?? {}, { requireAll: true });

  const now = new Date();
  const document = {
    ...fields,
    technicianId: req.user.id,
    technicianName: req.user.name,
    approvalStatus: "pending",
    isAvailable: true,
    createdAt: now,
    updatedAt: now,
  };

  const result = await getServicesCollection().insertOne(document);
  const created = await getServicesCollection().findOne({ _id: result.insertedId });

  return res
    .status(201)
    .json(new ApiResponse(201, "Service submitted for approval", withStringId(created)));
}

/** GET /api/services/mine — the signed-in technician's own services (any status). */
export async function getMyServices(req, res) {
  const services = await getServicesCollection()
    .find({ technicianId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Your services fetched successfully", services.map(withStringId)));
}

/**
 * PATCH /api/services/:id — a technician edits one of their own services.
 * Changing the content sends it back to "pending" so an admin re-approves it.
 */
export async function updateService(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid service id");
  }

  const services = getServicesCollection();
  const service = await services.findOne({ _id: id });
  if (!service) {
    throw new ApiError(404, "Service not found");
  }
  if (service.technicianId !== req.user.id) {
    throw new ApiError(403, "You can only edit your own services");
  }

  const fields = parseServiceFields(req.body ?? {}, { requireAll: false });
  const updates = { ...fields };

  if (req.body?.isAvailable !== undefined) {
    if (typeof req.body.isAvailable !== "boolean") {
      throw new ApiError(400, "isAvailable must be true or false");
    }
    updates.isAvailable = req.body.isAvailable;
  }

  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, "Nothing to update");
  }
  if (Object.keys(fields).length > 0) {
    updates.approvalStatus = "pending";
  }
  updates.updatedAt = new Date();

  const updated = await services.findOneAndUpdate(
    { _id: id },
    { $set: updates },
    { returnDocument: "after" }
  );

  return res
    .status(200)
    .json(new ApiResponse(200, "Service updated successfully", withStringId(updated)));
}

/** DELETE /api/services/:id — a technician removes one of their own services. */
export async function deleteService(req, res) {
  const id = toObjectId(req.params.id);
  if (!id) {
    throw new ApiError(400, "Invalid service id");
  }

  const services = getServicesCollection();
  const service = await services.findOne({ _id: id });
  if (!service) {
    throw new ApiError(404, "Service not found");
  }
  if (service.technicianId !== req.user.id) {
    throw new ApiError(403, "You can only delete your own services");
  }

  await services.deleteOne({ _id: id });

  return res
    .status(200)
    .json(new ApiResponse(200, "Service deleted successfully", { id: id.toString() }));
}
