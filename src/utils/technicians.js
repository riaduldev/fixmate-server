import { getUsersCollection } from "../config/db.js";
import { toObjectId } from "./mappers.js";

/**
 * Look up a technician's user document by id.
 *
 * The users live in the Better Auth "user" collection (see db.js), and a
 * service stores only the technician's id/name, so this is how we recover
 * the rest of the profile (photo, area, bio, email).
 *
 * Returns null when the id is invalid or the user no longer exists.
 */
export async function getTechnicianProfile(technicianId) {
  const id = toObjectId(technicianId);
  if (!id) return null;

  const user = await getUsersCollection().findOne({ _id: id });
  if (!user) return null;

  return {
    id: user._id.toString(),
    name: user.name ?? "",
    email: user.email ?? "",
    image: user.image ?? null,
    area: user.area ?? "",
    bio: user.bio ?? "",
  };
}
