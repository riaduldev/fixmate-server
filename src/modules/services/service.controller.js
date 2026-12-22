import { getServicesCollection } from "../../config/db.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { ApiError } from "../../utils/ApiError.js";

/** Escape user input so it can be safely used inside a RegExp (for ?q= search). */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * GET /api/services — public list of approved, available services.
 *
 * Query params:
 *   ?limit=6                 newest first; default 6, clamped to 1–20
 *   ?category=Smartphone     exact category match (see README for values)
 *   ?q=phone                 case-insensitive search in title or category
 *
 * Only documents with approvalStatus "approved" and isAvailable true
 * are ever returned, newest (createdAt) first.
 */
export async function getServices(req, res) {
  try {
    const category =
      typeof req.query.category === "string" ? req.query.category.trim() : "";
    const search =
      typeof req.query.q === "string" ? req.query.q.trim() : "";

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
    if (search) {
      const pattern = new RegExp(escapeRegExp(search), "i");
      filter.$or = [{ title: pattern }, { category: pattern }];
    }

    const services = await getServicesCollection()
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();

    // MongoDB uses _id; the client contract uses a string `id` instead.
    const data = services.map(({ _id, ...service }) => ({
      id: _id.toString(),
      ...service,
    }));

    return res
      .status(200)
      .json(new ApiResponse(200, "Services fetched successfully", data));
  } catch (error) {
    if (error instanceof ApiError) {
      return res
        .status(error.statusCode)
        .json(new ApiResponse(error.statusCode, error.message));
    }
    console.error("Failed to fetch services:", error);
    return res
      .status(500)
      .json(new ApiResponse(500, "Failed to fetch services"));
  }
}
