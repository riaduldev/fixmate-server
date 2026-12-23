import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";

const IMGBB_UPLOAD_URL = "https://api.imgbb.com/1/upload";

/**
 * POST /api/uploads/image — uploads one image to ImgBB and returns its URL.
 *
 * The ImgBB API key stays on the server (IMAGE_BB_API_KEY in .env); the
 * browser only ever sends the file itself.
 */
export async function uploadImage(req, res) {
  if (!req.file) {
    throw new ApiError(400, "No image file provided");
  }
  if (!env.imageBbApiKey) {
    throw new ApiError(500, "Image upload is not configured on the server");
  }

  // ImgBB accepts the image as a base64 string in a normal form post.
  const form = new FormData();
  form.append("key", env.imageBbApiKey);
  form.append("image", req.file.buffer.toString("base64"));

  const response = await fetch(IMGBB_UPLOAD_URL, { method: "POST", body: form });
  const body = await response.json().catch(() => null);

  if (!response.ok || !body?.success || !body?.data?.url) {
    throw new ApiError(502, "Image upload failed. Please try again.");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, "Image uploaded successfully", { url: body.data.url }));
}
