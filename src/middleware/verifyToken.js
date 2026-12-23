import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../config/env.js";
import { getUsersCollection } from "../config/db.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Better Auth (in the Next.js client app) signs JWTs with the key pair that
 * its jwt plugin publishes at {CLIENT_ORIGIN}/api/auth/jwks. We fetch those
 * public keys once and verify every Bearer token against them - the server
 * never needs the private key or a shared secret.
 */
let jwks = null;

function getJwks() {
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${env.clientOrigin}/api/auth/jwks`));
  }
  return jwks;
}

/** "Bearer <token>" -> "<token>", or "" when the header is missing. */
function readBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== "string") return "";
  const [scheme, token] = header.split(" ");
  return scheme === "Bearer" && token ? token.trim() : "";
}

/**
 * Verify the JWT sent in the Authorization header.
 *
 * 1. 401 when the token is missing or invalid (bad signature, expired...).
 * 2. The email is read from the VERIFIED token, never from URL/query/body.
 * 3. The user is loaded from the database so the role is always CURRENT -
 *    a token issued before a role change must not keep its old role.
 *
 * On success attaches `req.user = { id, name, email, image, role }`.
 */
export async function verifyToken(req, res, next) {
  try {
    const token = readBearerToken(req);
    if (!token) {
      throw new ApiError(401, "You must be signed in to do this");
    }
    if (!env.clientOrigin) {
      throw new ApiError(500, "CLIENT_ORIGIN is not configured on the server");
    }

    let payload;
    try {
      ({ payload } = await jwtVerify(token, getJwks(), {
        // Better Auth sets both claims to the auth app's origin.
        issuer: env.clientOrigin,
        audience: env.clientOrigin,
      }));
    } catch {
      throw new ApiError(401, "Your session is invalid or has expired");
    }

    const email = typeof payload.email === "string" ? payload.email : "";
    if (!email) {
      throw new ApiError(401, "Your token does not identify a user");
    }

    const user = await getUsersCollection().findOne({ email });
    if (!user) {
      throw new ApiError(401, "Your account no longer exists");
    }

    req.user = {
      id: user._id.toString(),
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
