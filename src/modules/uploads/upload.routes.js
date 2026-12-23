import { Router } from "express";
import multer from "multer";

import { uploadImage } from "./upload.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { ApiError } from "../../utils/ApiError.js";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

// Keep the file in memory (max 5 MB) and only accept images; it is
// forwarded to ImgBB straight away, never written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
  fileFilter(req, file, callback) {
    if (file.mimetype.startsWith("image/")) {
      callback(null, true);
      return;
    }
    callback(new ApiError(400, "Only image files are allowed"));
  },
});

const router = Router();

router.post("/image", verifyToken, upload.single("image"), asyncHandler(uploadImage));

export default router;
