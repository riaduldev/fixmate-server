import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Verify the Better Auth session for the current request.
 *
 * Better Auth lives inside the Next.js client app, so the server does not
 * duplicate its token/cookie logic. Instead it forwards the browser's
 * Cookie header to GET {CLIENT_ORIGIN}/api/auth/get-session and trusts the
 * answer. This keeps Better Auth as the single source of truth for
 * sessions and roles.
 *
 * On success attaches `req.user = { id, name, email, image, role }`.
 */
export async function verifyToken(req, res, next) {
  try {
    const cookie = req.headers.cookie;
    if (!cookie) {
      throw new ApiError(401, "You must be signed in to do this");
    }
    if (!env.clientOrigin) {
      throw new ApiError(500, "CLIENT_ORIGIN is not configured on the server");
    }

    const response = await fetch(`${env.clientOrigin}/api/auth/get-session`, {
      headers: { cookie },
      // Fail fast instead of hanging when the auth app is unreachable.
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new ApiError(401, "Your session is invalid or has expired");
    }

    const session = await response.json();
    const user = session?.user;
    if (!user?.id) {
      throw new ApiError(401, "You must be signed in to do this");
    }

    req.user = {
      id: user.id,
      name: user.name ?? "",
      email: user.email ?? "",
      image: user.image ?? null,
      role:
        typeof user.role === "string" ? user.role.toLowerCase() : "customer",
    };
    next();
  } catch (error) {
    if (error instanceof ApiError) {
      next(error);
    } else {
      next(new ApiError(401, "Could not verify your session"));
    }
  }
}
