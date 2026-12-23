import { getUsersCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId } from "../../utils/mappers.js";

/**
 * GET /api/users/me — the signed-in user's own profile document.
 * (Profile edits go through Better Auth's /update-user on the client.)
 */
export async function getMe(req, res) {
  const id = toObjectId(req.user.id);
  if (!id) {
    throw new ApiError(400, "Invalid user id");
  }

  const user = await getUsersCollection().findOne({ _id: id });
  if (!user) {
    throw new ApiError(404, "User not found");
  }

  return res.status(200).json(
    new ApiResponse(200, "Profile fetched successfully", {
      id: user._id.toString(),
      name: user.name ?? "",
      email: user.email ?? "",
      image: user.image ?? null,
      role: user.role ?? "customer",
      phone: user.phone ?? "",
      area: user.area ?? "",
      bio: user.bio ?? "",
      createdAt: user.createdAt ?? null,
    })
  );
}
