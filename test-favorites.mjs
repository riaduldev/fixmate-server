import fs from "fs";

const token = fs.readFileSync("/tmp/opencode/fav-token.txt", "utf8").trim();
const base = "http://localhost:5000";
const SERVICE_ID = "6b2c7df81ac4afdc581cb173";
const BAD_ID = "abc";
const MISSING_ID = "507f1f77bcf86cd799439011";

async function call(method, path, useToken = true) {
  const headers = {};
  if (useToken) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 80); }
  return { status: res.status, body };
}

console.log("1) GET favorites (initial):", JSON.stringify(await call("GET", "/api/users/favorites")));
console.log("2) POST invalid id:", JSON.stringify(await call("POST", `/api/users/favorites/${BAD_ID}`)));
console.log("3) POST missing service:", JSON.stringify(await call("POST", `/api/users/favorites/${MISSING_ID}`)));
console.log("4) POST favorite:", JSON.stringify(await call("POST", `/api/users/favorites/${SERVICE_ID}`)));
console.log("5) POST duplicate:", JSON.stringify(await call("POST", `/api/users/favorites/${SERVICE_ID}`)));
console.log("6) GET favorites:", JSON.stringify(await call("GET", "/api/users/favorites")));
console.log("7) DELETE favorite:", JSON.stringify(await call("DELETE", `/api/users/favorites/${SERVICE_ID}`)));
console.log("8) DELETE again (idempotent):", JSON.stringify(await call("DELETE", `/api/users/favorites/${SERVICE_ID}`)));
console.log("9) GET favorites (after delete):", JSON.stringify(await call("GET", "/api/users/favorites")));
console.log("10) no token:", JSON.stringify(await call("GET", "/api/users/favorites", false)));
