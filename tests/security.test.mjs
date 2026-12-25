/**
 * FixMate security smoke tests (local / test environments ONLY).
 *
 * Run from the fix-mate-server directory with BOTH apps running:
 *   node tests/security.test.mjs
 * (client on CLIENT_URL, API on API_URL — defaults below; server .env is
 * loaded for Mongo/Stripe test credentials. Secrets are never printed.)
 *
 * Creates isolated @example.com test users/data, runs the checks, then
 * deletes everything it created. Exit code 0 = all checks pass/skip,
 * 1 = at least one FAIL.
 */
import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";
import Stripe from "stripe";

const CLIENT_URL = (process.env.SEC_TEST_CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
const API_URL = (process.env.SEC_TEST_API_URL || "http://localhost:5000").replace(/\/$/, "");
const PASSWORD = "TestPass123";
const stamp = Date.now();
// Lowercase on purpose: Better Auth normalizes stored emails to lowercase.
const emails = {
  customerA: `secqaa${stamp}@example.com`,
  customerB: `secqab${stamp}@example.com`,
  technician: `secqat${stamp}@example.com`,
  technician2: `secqat2${stamp}@example.com`,
  admin: `secqaadm${stamp}@example.com`,
};

const results = [];
function record(name, pass, detail = "") {
  const status = pass === null ? "SKIP" : pass ? "PASS" : "FAIL";
  results.push({ name, status });
  console.log(`${status === "PASS" ? "✓" : status === "FAIL" ? "✗" : "–"} ${status}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function signup(email, name, role) {
  const res = await fetch(`${CLIENT_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: CLIENT_URL },
    body: JSON.stringify({ name, email, password: PASSWORD, ...(role ? { role } : {}) }),
  });
  const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!res.ok) throw new Error(`signup failed for ${email}: HTTP ${res.status} ${await res.text()}`);
  return cookies;
}

async function getToken(cookie) {
  const res = await fetch(`${CLIENT_URL}/api/auth/token`, { headers: { Cookie: cookie } });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) throw new Error(`token fetch failed: HTTP ${res.status}`);
  return body.token;
}

async function api(path, token, init = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.body && typeof init.body === "string" ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* binary / text */ }
  return { status: res.status, json, text, headers: res.headers };
}

let mongo;
let db;
const created = { userIds: [], serviceIds: [], bookingIds: [], emails: Object.values(emails) };

async function cleanup() {
  try {
    if (!db) return;
    const users = await db.collection("user").find({ $or: [{ email: { $in: created.emails } }, { email: /^secqa/i }] }, { projection: { _id: 1 } }).toArray();
    const ids = users.map((u) => u._id);
    if (created.bookingIds.length) {
      await db.collection("payments").deleteMany({ bookingId: { $in: created.bookingIds } });
      await db.collection("reviews").deleteMany({ bookingId: { $in: created.bookingIds } });
      await db.collection("bookings").deleteMany({ _id: { $in: created.bookingIds.map((id) => new ObjectId(id)) } });
    }
    if (created.serviceIds.length) {
      await db.collection("services").deleteMany({ _id: { $in: created.serviceIds.map((id) => new ObjectId(id)) } });
    }
    if (ids.length) {
      await db.collection("session").deleteMany({ userId: { $in: ids } });
      await db.collection("account").deleteMany({ userId: { $in: ids } });
      await db.collection("user").deleteMany({ _id: { $in: ids } });
    }
  } catch (e) {
    console.log(`cleanup warning: ${e.message}`);
  }
}

async function main() {
  mongo = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  await mongo.connect();
  db = mongo.db("fixmate");

  // ---------- Setup: users ----------
  const cookieA = await signup(emails.customerA, "SecQA Customer A");
  const cookieB = await signup(emails.customerB, "SecQA Customer B");
  const cookieT = await signup(emails.technician, "SecQA Technician", "technician");
  const cookieT2 = await signup(emails.technician2, "SecQA Technician Two", "technician");
  const cookieAdm = await signup(emails.admin, "SecQA Admin");
  await db.collection("user").updateOne({ email: emails.admin }, { $set: { role: "admin" } });

  const tokA = await getToken(cookieA);
  const tokB = await getToken(cookieB);
  const tokT = await getToken(cookieT);
  const tokT2 = await getToken(cookieT2);
  const tokAdm = await getToken(cookieAdm);
  const userA = await db.collection("user").findOne({ email: emails.customerA });
  created.userIds = [userA._id.toString()];

  // ---------- Setup: approved service + booking ----------
  const svc = await api("/api/services", tokT, {
    method: "POST",
    body: JSON.stringify({
      title: "SecQA Phone Repair Service",
      category: "Smartphone",
      startingPrice: 50,
      serviceMode: "Home Visit",
      serviceArea: "Mirpur, Dhaka",
      description: "Security test service — safe to delete.",
      image: "",
    }),
  });
  if (svc.status !== 201) throw new Error(`service create failed: HTTP ${svc.status} ${svc.text}`);
  const serviceId = svc.json.data.id;
  created.serviceIds.push(serviceId);
  const approve = await api(`/api/admin/services/${serviceId}`, tokAdm, {
    method: "PATCH",
    body: JSON.stringify({ approvalStatus: "approved", isAvailable: true }),
  });
  if (approve.status !== 200) throw new Error(`service approve failed: HTTP ${approve.status}`);

  const future = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const bk = await api("/api/bookings", tokA, {
    method: "POST",
    body: JSON.stringify({
      serviceId,
      phone: "01700000000",
      address: "House 1, Road 2, Mirpur, Dhaka",
      preferredDate: future,
      issueDescription: "Security test booking please ignore this request.",
    }),
  });
  if (bk.status !== 201) throw new Error(`booking create failed: HTTP ${bk.status} ${bk.text}`);
  const bookingId = bk.json.data.id;
  created.bookingIds.push(bookingId);

  // ---------- 1. Unauthenticated → 401 ----------
  {
    const r1 = await api("/api/bookings/mine", null);
    const r2 = await api("/api/admin/stats", null);
    const r3 = await api("/api/payments/mine", null);
    record("Unauthenticated requests rejected (401)", r1.status === 401 && r2.status === 401 && r3.status === 401, `mine=${r1.status} admin=${r2.status} payments=${r3.status}`);
  }

  // ---------- 2. Wrong role → 403 ----------
  {
    const a = await api("/api/admin/stats", tokA);
    const b = await api("/api/bookings/mine", tokT);
    const c = await api("/api/bookings/technician", tokA);
    const d = await api("/api/analytics/admin", tokT);
    record("Wrong-role requests rejected (403)", a.status === 403 && b.status === 403 && c.status === 403 && d.status === 403, `adminStats=${a.status} techMine=${b.status} custTech=${c.status} analytics=${d.status}`);
  }

  // ---------- 3. IDOR: other customer cannot read/modify A's booking ----------
  {
    const read = await api(`/api/bookings/${bookingId}/messages`, tokB);
    const send = await api(`/api/bookings/${bookingId}/messages`, tokB, { method: "POST", body: JSON.stringify({ message: "intruder" }) });
    const review = await api(`/api/bookings/${bookingId}/review`, tokB, { method: "PATCH", body: JSON.stringify({ rating: 5, review: "fake" }) });
    record("IDOR: other customer blocked from booking messages/review (403)", read.status === 403 && send.status === 403 && review.status === 403, `read=${read.status} send=${send.status} review=${review.status}`);
  }

  // ---------- 4. IDOR: other technician cannot edit T's service ----------
  {
    const r = await api(`/api/services/${serviceId}`, tokT2, { method: "PATCH", body: JSON.stringify({ title: "Hijacked Title Here" }) });
    const after = await db.collection("services").findOne({ _id: new ObjectId(serviceId) });
    record("IDOR: other technician cannot edit service (403, unchanged)", r.status === 403 && after.title.includes("SecQA"), `status=${r.status}`);
  }

  // ---------- 5. Mass assignment: technician cannot self-approve service ----------
  {
    const s2 = await api("/api/services", tokT, {
      method: "POST",
      body: JSON.stringify({
        title: "SecQA Pending Service",
        category: "Smartphone",
        startingPrice: 10,
        serviceMode: "Home Visit",
        serviceArea: "Dhaka",
        description: "Pending service for mass-assignment probe.",
        image: "",
        approvalStatus: "approved",
        technicianId: "victim-id",
      }),
    });
    const id2 = s2.json?.data?.id;
    if (id2) created.serviceIds.push(id2);
    const patch = id2 ? await api(`/api/services/${id2}`, tokT, { method: "PATCH", body: JSON.stringify({ approvalStatus: "approved", technicianId: "victim-id" }) }) : null;
    const imgPatch = id2 ? await api(`/api/services/${id2}`, tokT, { method: "PATCH", body: JSON.stringify({ image: "http://evil.example/x.png" }) }) : null;
    const doc = id2 ? await db.collection("services").findOne({ _id: new ObjectId(id2) }) : null;
    const ok = s2.status === 201 && doc?.approvalStatus === "pending" && doc?.technicianId !== "victim-id" && imgPatch?.status === 400 && !(doc?.image || "").includes("evil.example");
    record("Mass assignment: service create/patch cannot inject approvalStatus/technicianId/image", ok, `create=${s2.status} patch=${patch?.status} imgPatch=${imgPatch?.status} approval=${doc?.approvalStatus}`);
  }

  // ---------- 6. Self-promotion via profile update ----------
  {
    const res = await fetch(`${CLIENT_URL}/api/auth/update-user`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: CLIENT_URL, Cookie: cookieA },
      body: JSON.stringify({ role: "admin", isVerified: true }),
    });
    const me = await api("/api/users/me", tokA);
    const doc = await db.collection("user").findOne({ email: emails.customerA });
    record("Privilege escalation: updateUser cannot set role/isVerified", me.json?.data?.role !== "admin" && doc.role !== "admin" && doc.isVerified !== true, `me.role=${me.json?.data?.role} dbRole=${doc.role} isVerified=${doc.isVerified} updateStatus=${res.status}`);
  }

  // ---------- 7. Invalid / tampered JWT ----------
  {
    const bad = await api("/api/bookings/mine", "not.a.token");
    const parts = tokA.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${(parts[2] || "").split("").reverse().join("") || "x"}`;
    const forged = await api("/api/bookings/mine", tampered);
    record("Invalid/tampered JWT rejected (401)", bad.status === 401 && forged.status === 401, `garbage=${bad.status} tampered=${forged.status}`);
  }

  // ---------- 8. NoSQL injection probes ----------
  {
    const login = await fetch(`${CLIENT_URL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: CLIENT_URL },
      body: JSON.stringify({ email: { $ne: null }, password: "whatever1" }),
    });
    const services = await api("/api/services?category[$ne]=x&limit=2", null);
    const items = services.json?.data?.items ?? [];
    const safeLogin = login.status !== 200;
    const safeQuery = services.status === 200 && items.every((s) => s.approvalStatus === "approved");
    record("NoSQL injection probes neutralized", safeLogin && safeQuery, `login=${login.status} services=${services.status}`);
  }

  // ---------- 9. Invoice ownership ----------
  {
    await db.collection("payments").insertOne({
      bookingId,
      serviceTitle: "SecQA Phone Repair Service",
      customerName: "SecQA Customer A",
      customerEmail: emails.customerA,
      amount: 50,
      currency: "usd",
      transactionId: "pi_test_secqa",
      stripeSessionId: "cs_test_secqa",
      paymentStatus: "paid",
      paidAt: new Date(),
      customerId: userA._id.toString(),
      technicianId: "secqa-tech",
      createdAt: new Date(),
    });
    const asB = await api(`/api/payments/${bookingId}/invoice`, tokB);
    const asA = await api(`/api/payments/${bookingId}/invoice`, tokA);
    record("Invoice IDOR: only booking owner can download (403/PDF)", asB.status === 403 && asA.status === 200 && asA.text.startsWith("%PDF"), `other=${asB.status} owner=${asA.status}`);
  }

  // ---------- 10. Sensitive field leakage ----------
  {
    const users = await api("/api/admin/users", tokAdm);
    const list = users.json?.data ?? [];
    const me = list.find((u) => u.email === emails.customerA);
    const leakKeys = me ? Object.keys(me).filter((k) => /pass|hash|secret|token/i.test(k)) : ["<admin list missing A>"];
    const prof = await api(`/api/technicians/${(await db.collection("user").findOne({ email: emails.technician }))._id.toString()}`, null);
    const profKeys = Object.keys(prof.json?.data ?? {});
    const latest = await api("/api/reviews/latest?limit=3", null);
    const latestKeys = (latest.json?.data ?? []).flatMap((r) => Object.keys(r));
    const leak = leakKeys.length || profKeys.includes("email") || profKeys.includes("phone") || latestKeys.includes("email") || latestKeys.includes("customerId");
    record("No sensitive fields in API responses (passwords/email/phone)", !leak, `adminUserLeakKeys=${JSON.stringify(leakKeys)} profHasEmail=${profKeys.includes("email")}`);
  }

  // ---------- 11. Notifications: scoping + client paths ----------
  {
    // A should now have a notification (booking status flow may add more); craft directly.
    await db.collection("user").updateOne(
      { email: emails.customerA },
      { $push: { notifications: { id: new ObjectId().toString(), type: "test", title: "t", message: "m", isRead: false, createdAt: new Date(), dedupeKey: `secqa:${stamp}` } } }
    );
    const aDoc = await db.collection("user").findOne({ email: emails.customerA });
    const nid = aDoc.notifications.at(-1).id;
    const asB = await api(`/api/users/notifications/${nid}/read`, tokB, { method: "PATCH" });
    const listServerPath = await api("/api/users/notifications", tokA);
    const markMine = await api(`/api/users/notifications/${nid}/read`, tokA, { method: "PATCH" });
    record("Notifications: ownership enforced; owner endpoints work", asB.status === 404 && listServerPath.status === 200 && markMine.status === 200, `otherRead=${asB.status} list=${listServerPath.status} ownerRead=${markMine.status}`);
  }

  // ---------- 12. Upload protection ----------
  {
    const noAuth = await fetch(`${API_URL}/api/uploads/image`, { method: "POST" });
    const form = new FormData();
    form.append("image", new Blob(["not an image"], { type: "text/plain" }), "note.txt");
    const badType = await fetch(`${API_URL}/api/uploads/image`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokA}` },
      body: form,
    });
    // Spoofed mimetype: text bytes claiming to be a PNG must also fail.
    const spoofForm = new FormData();
    spoofForm.append("image", new Blob(["not an image"], { type: "image/png" }), "evil.png");
    const spoofed = await fetch(`${API_URL}/api/uploads/image`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokA}` },
      body: spoofForm,
    });
    record("Upload: unauthenticated 401, non-image + spoofed mimetype rejected", noAuth.status === 401 && badType.status >= 400 && badType.status < 500 && spoofed.status === 400, `noAuth=${noAuth.status} textFile=${badType.status} spoofed=${spoofed.status}`);
  }

  // ---------- 13. Payment amount cannot be manipulated ----------
  const stripeKey = process.env.STRIPE_SECRET_KEY || "";
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "";
  let booking2Id = null;
  if (stripeKey.startsWith("sk_test_")) {
    const bk2 = await api("/api/bookings", tokA, {
      method: "POST",
      body: JSON.stringify({
        serviceId,
        phone: "01700000000",
        address: "House 1, Road 2, Mirpur, Dhaka",
        preferredDate: future,
        issueDescription: "Second security test booking for payment checks.",
      }),
    });
    // May 409 if the active-request rule blocks (same customer+service active) — then reuse booking 1 flow by cancelling is complex; instead complete booking 1 is already paid via invoice fixture. Use a fresh service:
    let targetId = bk2.json?.data?.id;
    if (!targetId) {
      const svcB = await api("/api/services", tokT, {
        method: "POST",
        body: JSON.stringify({ title: "SecQA Payment Service", category: "Smartphone", startingPrice: 42, serviceMode: "Home Visit", serviceArea: "Dhaka", description: "Payment security test service.", image: "" }),
      });
      const sidB = svcB.json.data.id;
      created.serviceIds.push(sidB);
      await api(`/api/admin/services/${sidB}`, tokAdm, { method: "PATCH", body: JSON.stringify({ approvalStatus: "approved" }) });
      const bk3 = await api("/api/bookings", tokA, {
        method: "POST",
        body: JSON.stringify({ serviceId: sidB, phone: "01700000000", address: "House 1, Road 2, Mirpur, Dhaka", preferredDate: future, issueDescription: "Payment security test booking please ignore." }),
      });
      targetId = bk3.json?.data?.id;
    }
    if (targetId) {
      booking2Id = targetId;
      created.bookingIds.push(targetId);
      await api(`/api/bookings/${targetId}/status`, tokT, { method: "PATCH", body: JSON.stringify({ status: "accepted" }) });
      await api(`/api/bookings/${targetId}/status`, tokT, { method: "PATCH", body: JSON.stringify({ status: "in-progress" }) });
      await api(`/api/bookings/${targetId}/status`, tokT, { method: "PATCH", body: JSON.stringify({ status: "completed", finalAmount: 42 }) });
      const co = await api("/api/payments/create-checkout-session", tokA, {
        method: "POST",
        body: JSON.stringify({ bookingId: targetId, amount: 0.01, finalAmount: 0.01, unit_amount: 1 }),
      });
      let amountOk = false;
      let detail = `createSession=${co.status}`;
      if (co.status === 200 && co.json?.data?.url) {
        const stripe = new Stripe(stripeKey);
        const sid = co.json.data.url.match(/cs_(test|live)_[A-Za-z0-9_]+/)?.[0];
        if (sid) {
          const session = await stripe.checkout.sessions.retrieve(sid);
          amountOk = session.amount_total === 4200;
          detail += ` stripeAmountTotal=${session.amount_total}`;
        }
      }
      record("Payment amount manipulation ignored (server amount 42.00 used)", amountOk, detail);
    } else {
      record("Payment amount manipulation ignored (server amount 42.00 used)", null, "could not set up completed booking");
    }
  } else {
    record("Payment amount manipulation ignored (server amount 42.00 used)", null, "STRIPE_SECRET_KEY is not a test key — skipped");
  }

  // ---------- 14. Duplicate webhook cannot double-pay ----------
  if (webhookSecret && booking2Id) {
    const session = {
      id: `cs_test_secqa${stamp}`,
      object: "checkout.session",
      payment_intent: `pi_test_secqa${stamp}`,
      payment_status: "paid",
      amount_total: 4200,
      currency: "usd",
      metadata: { bookingId: booking2Id, customerEmail: emails.customerA },
    };
    const event = { id: `evt_test_secqa${stamp}`, type: "checkout.session.completed", data: { object: session } };
    const payload = JSON.stringify(event);
    const stripe = new Stripe(stripeKey || "sk_test_dummy");
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
    const send = () => fetch(`${API_URL}/api/payments/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "stripe-signature": header }, body: payload });
    const first = await send();
    const second = await send();
    const count = await db.collection("payments").countDocuments({ bookingId: booking2Id });
    record("Duplicate webhook events create exactly one payment", first.status === 200 && second.status === 200 && count === 1, `first=${first.status} second=${second.status} payments=${count}`);
  } else {
    record("Duplicate webhook events create exactly one payment", null, !webhookSecret ? "STRIPE_WEBHOOK_SECRET not set locally" : "no test booking available");
  }

  // ---------- 15. Security headers ----------
  {
    const clientRes = await fetch(`${CLIENT_URL}/`);
    const apiRes = await fetch(`${API_URL}/health`);
    const cOk = clientRes.headers.get("x-content-type-options") && clientRes.headers.get("x-frame-options");
    const aOk = apiRes.headers.get("x-content-type-options");
    record("Security headers present (nosniff + frame protection)", Boolean(cOk && aOk), `clientCT=${clientRes.headers.get("x-content-type-options")} clientFrame=${clientRes.headers.get("x-frame-options")} apiCT=${apiRes.headers.get("x-content-type-options")}`);
  }

  // ---------- 16. Brute-force protection on sign-in ----------
  {
    let saw429 = false;
    const statuses = [];
    for (let i = 0; i < 15; i++) {
      const r = await fetch(`${CLIENT_URL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: CLIENT_URL },
        body: JSON.stringify({ email: emails.customerA, password: "WrongPass1" }),
      });
      statuses.push(r.status);
      if (r.status === 429) { saw429 = true; break; }
    }
    record("Brute-force: repeated bad sign-ins eventually rate-limited (429)", saw429, `attempts=${statuses.length} last=${statuses.at(-1)}`);
  }

  // ---------- 17. API rate limiting (run last: consumes quota) ----------
  {
    let saw429 = false;
    let n = 0;
    for (let i = 0; i < 700 && !saw429; i++) {
      const r = await fetch(`${API_URL}/api/services?limit=1`);
      n++;
      if (r.status === 429) saw429 = true;
    }
    record("API rate limiting triggers under sustained load (429)", saw429, `after ${n} requests`);
  }

  const failed = results.filter((r) => r.status === "FAIL");
  const skipped = results.filter((r) => r.status === "SKIP");
  console.log(`\n=== SUMMARY: ${results.length - failed.length - skipped.length} PASS, ${failed.length} FAIL, ${skipped.length} SKIP ===`);
  if (failed.length) console.log("Failed:\n" + failed.map((r) => ` - ${r.name}`).join("\n"));
  return failed.length === 0;
}

main()
  .then(async (ok) => {
    await cleanup();
    await mongo?.close().catch(() => {});
    process.exit(ok ? 0 : 1);
  })
  .catch(async (e) => {
    console.error("SETUP/RUN ERROR:", e.message);
    await cleanup().catch(() => {});
    await mongo?.close().catch(() => {});
    process.exit(2);
  });
