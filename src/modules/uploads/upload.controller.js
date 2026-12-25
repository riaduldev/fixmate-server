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
/** Magic-byte sniffing: the multipart mimetype is client-supplied and
 *  spoofable, so verify the actual file signature (PNG/JPEG/GIF/WebP/BMP). */
function hasImageSignature(buf) {
  if (!buf || buf.length < 3) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true; // PNG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true; // JPEG
  if (buf.toString("ascii", 0, 4) === "GIF8") return true; // GIF
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  )
    return true; // WebP
  if (buf[0] === 0x42 && buf[1] === 0x4d) return true; // BMP
  return false;
}

export async function uploadImage(req, res) {
  if (!req.file) {
    throw new ApiError(400, "No image file provided");
  }
  if (!hasImageSignature(req.file.buffer)) {
    throw new ApiError(400, "File content is not a supported image");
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
