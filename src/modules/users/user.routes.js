import { Router } from "express";
import { getMe } from "./user.controller.js";
import { getFavorites, addFavorite, removeFavorite } from "./favorites.controller.js";
import { getNotifications, getUnreadCount, markRead, markAllRead } from "./notification.controller.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyCustomer } from "../../middleware/verifyCustomer.js";

const router = Router();

router.get("/me", verifyToken, asyncHandler(getMe));

// Favorites (stored on the user document, not a separate collection).
router.get("/favorites", verifyToken, verifyCustomer, asyncHandler(getFavorites));
router.post(
  "/favorites/:serviceId",
  verifyToken,
  verifyCustomer,
  asyncHandler(addFavorite)
);
router.delete(
  "/favorites/:serviceId",
  verifyToken,
  verifyCustomer,
  asyncHandler(removeFavorite)
);

router.get("/notifications", verifyToken, asyncHandler(getNotifications));
router.get("/notifications/unread-count", verifyToken, asyncHandler(getUnreadCount));
router.patch("/notifications/read-all", verifyToken, asyncHandler(markAllRead));
router.patch("/notifications/:id/read", verifyToken, asyncHandler(markRead));

export default router;
