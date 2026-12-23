import { ObjectId } from "mongodb";

/** 24-character hex string, the only valid MongoDB ObjectId input. */
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/**
 * Convert a route/query string into an ObjectId.
 * Returns null when the value is not a valid id (the caller sends a 400).
 */
export function toObjectId(value) {
  return typeof value === "string" && OBJECT_ID_PATTERN.test(value)
    ? new ObjectId(value)
    : null;
}

/**
 * MongoDB documents use `_id`, but the client contract uses a string `id`.
 * This drops `_id` and adds `id`, leaving every other field untouched.
 */
export function withStringId(document) {
  if (!document) return null;
  const { _id, ...rest } = document;
  return { id: _id.toString(), ...rest };
}
