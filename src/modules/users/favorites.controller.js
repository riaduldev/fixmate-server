import { getUsersCollection, getServicesCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";

/**
 * Favorites endpoints for the signed-in customer.
 *
 * favoriteServiceIds is stored on the existing user document (Better Auth
 * additionalFields). No separate collection is created. All data is read
 * from the database; the caller's identity comes from the verified token.
 */

/** The caller's user document (id comes from req.user, set by verifyToken). */
async function getCurrentUser(req) {
  const id = toObjectId(req.user.id);
  if (!id) {
    throw new ApiError(400, "Invalid user id");
  }
  return getUsersCollection().findOne({ _id: id });
}

/** Service documents for the given id strings (only approved & available). */
async function getServicesByIds(ids) {
  const objectIds = ids
    .map((id) => toObjectId(id))
    .filter((id) => id !== null);
  if (objectIds.length === 0) return [];
  const services = await getServicesCollection()
    .find({
      _id: { $in: objectIds },
      approvalStatus: "approved",
      isAvailable: true,
    })
    .toArray();
  return services.map(withStringId);
}

/**
 * Build the favorites list (service objects) for a user document.
 * Ids that no longer match a service are dropped safely.
 */
async function buildFavoritesData(user) {
  if (!user) throw new ApiError(404, "User not found");
  const ids = user.favoriteServiceIds ?? [];
  return getServicesByIds(ids);
}

/** GET /api/users/favorites - the caller's favorited services. */
export async function getFavorites(req, res) {
  const user = await getCurrentUser(req);
  if (!user) throw new ApiError(404, "User not found");
  const services = await buildFavoritesData(user);
  return res
    .status(200)
    .json(new ApiResponse(200, "Favorite services fetched successfully", services));
}

/** POST /api/users/favorites/:serviceId - add a service to the favorites. */
export async function addFavorite(req, res) {
  const serviceId = toObjectId(req.params.serviceId);
  if (!serviceId) {
    throw new ApiError(400, "Invalid service id");
  }
  const service = await getServicesCollection().findOne({
    _id: serviceId,
    approvalStatus: "approved",
    isAvailable: true,
  });
  if (!service) {
    throw new ApiError(404, "Service not found or unavailable");
  }

  const user = await getCurrentUser(req);
  if (!user) throw new ApiError(404, "User not found");

  const id = serviceId.toString();
  if (!(user.favoriteServiceIds ?? []).includes(id)) {
    await getUsersCollection().updateOne(
      { _id: user._id },
      { $addToSet: { favoriteServiceIds: id } }
    );
  }

  // Idempotent: return the current favorites list.
  const updatedUser = await getCurrentUser(req);
  const services = await buildFavoritesData(updatedUser);
  return res
    .status(200)
    .json(new ApiResponse(200, "Service added to favorites", services));
}

/** DELETE /api/users/favorites/:serviceId - remove a service from the favorites. */
export async function removeFavorite(req, res) {
  const serviceId = toObjectId(req.params.serviceId);
  if (!serviceId) {
    throw new ApiError(400, "Invalid service id");
  }

  const user = await getCurrentUser(req);
  if (!user) throw new ApiError(404, "User not found");

  const id = serviceId.toString();
  if ((user.favoriteServiceIds ?? []).includes(id)) {
    await getUsersCollection().updateOne(
      { _id: user._id },
      { $pull: { favoriteServiceIds: id } }
    );
  }

  // Idempotent: return the current favorites list.
  const updatedUser = await getCurrentUser(req);
  const services = await buildFavoritesData(updatedUser);
  return res
    .status(200)
    .json(new ApiResponse(200, "Service removed from favorites", services));
}
