import { getBookingsCollection, getPaymentsCollection } from "../../config/db.js";
import { env } from "../../config/env.js";
import { requireStripe, stripe } from "../../config/stripe.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";
import { createNotification } from "../users/notification.controller.js";

/**
 * GET /api/payments/mine - the signed-in customer's payment records.
 *
 * Payment documents are only written by fulfillPayment() below (after Stripe
 * confirms a payment); nothing here ever invents a payment.
 */
export async function getMyPayments(req, res) {
  const payments = await getPaymentsCollection()
    .find({ customerId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();

  return res
    .status(200)
    .json(new ApiResponse(200, "Your payments fetched successfully", payments.map(withStringId)));
}

/**
 * Save one payment record for a paid Checkout session.
 *
 * $setOnInsert + the unique indexes on bookingId/stripeSessionId make this
 * idempotent: a replayed webhook or a double verification keeps the first
 * document and never creates a second payment. A duplicate key error (11000)
 * simply means the payment is already saved.
 */
async function upsertPayment(paymentDocument) {
  const payments = getPaymentsCollection();

  try {
    return await payments.findOneAndUpdate(
      { bookingId: paymentDocument.bookingId },
      { $setOnInsert: paymentDocument },
      { upsert: true, returnDocument: "after" }
    );
  } catch (error) {
    if (error?.code === 11000) {
      return payments.findOne({ bookingId: paymentDocument.bookingId });
    }
    throw error;
  }
}

/**
 * THE shared fulfilment function - called by both the success-page
 * verification and the Stripe webhook, so a booking can only ever become
 * paid through this one code path.
 *
 * 1. Upsert the payment record ($setOnInsert).
 * 2. Mark the booking paid (only while it is still unpaid).
 *
 * Returns the saved payment document (or null when the session is unknown).
 */
export async function fulfillPayment(session) {
  const bookingId = toObjectId(session.metadata?.bookingId);
  if (!bookingId) return null;

  const booking = await getBookingsCollection().findOne({ _id: bookingId });
  if (!booking) return null;

  const now = new Date();
  const payment = await upsertPayment({
    bookingId: booking._id.toString(),
    serviceTitle: booking.serviceTitle,
    customerName: booking.customerName,
    customerEmail: booking.customerEmail,
    technicianName: booking.technicianName ?? null,
    technicianEmail: booking.technicianEmail ?? null,
    amount: Number(booking.finalAmount),
    currency: "usd",
    transactionId: session.payment_intent ?? session.id,
    stripeSessionId: session.id,
    paymentStatus: "paid",
    paidAt: now,
    // Kept for existing payment-history/admin queries that filter by id.
    customerId: booking.customerId,
    technicianId: booking.technicianId,
    createdAt: now,
  });

  const updateResult = await getBookingsCollection().updateOne(
    { _id: bookingId, paymentStatus: { $ne: "paid" } },
    {
      $set: {
        paymentStatus: "paid",
        paidAt: now,
        stripeSessionId: session.id,
        updatedAt: now,
      },
      $push: {
        statusHistory: { status: "Paid", changedAt: now },
      },
    }
  );

  if (updateResult.modifiedCount > 0) {
    if (booking.customerId) {
      await createNotification(booking.customerId, {
        type: "payment_success",
        title: "Payment successful",
        message: `Payment received for ${booking.serviceTitle}.`,
        bookingId: booking._id.toString(),
        dedupeKey: `payment_success:${session.id}`,
      });
    }
    if (booking.technicianId) {
      await createNotification(booking.technicianId, {
        type: "payment_success",
        title: "Payment received",
        message: `Payment received for ${booking.serviceTitle}.`,
        bookingId: booking._id.toString(),
        dedupeKey: `payment_success:${session.id}:tech`,
      });
    }
  }

  return payment;
}

/**
 * POST /api/payments/create-checkout-session - start a Stripe Checkout.
 *
 * Body: { bookingId } only. Everything that matters (owner, status, amount)
 * is read from the database - never from the client.
 */
export async function createCheckoutSession(req, res) {
  const bookingId = toObjectId(req.body?.bookingId);
  if (!bookingId) {
    throw new ApiError(400, "Invalid booking id");
  }

  const booking = await getBookingsCollection().findOne({ _id: bookingId });
  if (!booking) {
    throw new ApiError(404, "Booking not found");
  }
  if (
    booking.customerId !== req.user.id &&
    booking.customerEmail !== req.user.email
  ) {
    throw new ApiError(403, "You can only pay for your own bookings");
  }
  if (booking.status !== "completed") {
    throw new ApiError(400, "This booking is not completed yet");
  }
  if (booking.paymentStatus === "paid") {
    throw new ApiError(409, "This booking is already paid");
  }

  const amount = Number(booking.finalAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(400, "This booking has no final amount to pay");
  }

  const client = requireStripe();

  // Reuse the open Checkout session of this booking, so clicking "Pay Now"
  // twice can never charge the customer twice.
  let existingSession = null;
  if (booking.stripeCheckoutSessionId) {
    try {
      existingSession = await client.checkout.sessions.retrieve(
        booking.stripeCheckoutSessionId
      );
    } catch {
      existingSession = null; // expired or unknown session - create a new one
    }
  }
  if (existingSession?.status === "open" && existingSession.url) {
    return res
      .status(200)
      .json(new ApiResponse(200, "Checkout session ready", { url: existingSession.url }));
  }
  if (existingSession?.payment_status === "paid") {
    // The customer already paid (webhook may still be in flight).
    await fulfillPayment(existingSession);
    throw new ApiError(409, "This booking is already paid");
  }

  // Prefill the customer's email on the Stripe checkout form so they don't
  // have to type it. Only sent when we have a plausible address — an empty
  // or invalid customer_email would make Stripe reject session creation.
  const customerEmail =
    typeof booking.customerEmail === "string" &&
    booking.customerEmail.includes("@")
      ? booking.customerEmail
      : typeof req.user?.email === "string" && req.user.email.includes("@")
        ? req.user.email
        : undefined;

  const session = await client.checkout.sessions.create({
    mode: "payment",
    ...(customerEmail ? { customer_email: customerEmail } : {}),
    line_items: [
      {
        price_data: {
          currency: "usd",
          // Stripe wants the smallest currency unit (cents).
          unit_amount: Math.round(amount * 100),
          product_data: { name: booking.serviceTitle },
        },
        quantity: 1,
      },
    ],
    // {CHECKOUT_SESSION_ID} is filled in by Stripe; the success page uses it
    // to ask the backend to verify the payment with Stripe.
    success_url: `${env.clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.clientUrl}/payment/cancel`,
    metadata: {
      bookingId: booking._id.toString(),
      customerEmail: booking.customerEmail,
    },
  });

  // Remember the session so a second click reuses it instead of creating
  // another chargeable session.
  await getBookingsCollection().updateOne(
    { _id: booking._id },
    { $set: { stripeCheckoutSessionId: session.id, updatedAt: new Date() } }
  );

  return res
    .status(200)
    .json(new ApiResponse(200, "Checkout session created", { url: session.url }));
}

/**
 * GET /api/payments/verify?session_id= - called by /payment/success.
 *
 * Asks Stripe directly (never trusts the frontend), checks that the session
 * belongs to the signed-in customer and is paid, then fulfils it through the
 * same shared function as the webhook.
 */
export async function verifyCheckoutSession(req, res) {
  const sessionId =
    typeof req.query.session_id === "string" ? req.query.session_id.trim() : "";
  if (!sessionId.startsWith("cs_")) {
    throw new ApiError(400, "Invalid checkout session id");
  }

  const client = requireStripe();
  let session;
  try {
    session = await client.checkout.sessions.retrieve(sessionId);
  } catch {
    throw new ApiError(404, "Checkout session not found");
  }

  const belongsToCustomer =
    session.metadata?.customerEmail === req.user.email ||
    session.metadata?.customerId === req.user.id;
  if (!belongsToCustomer) {
    throw new ApiError(403, "You can only verify your own payments");
  }

  if (session.payment_status !== "paid") {
    return res
      .status(200)
      .json(
        new ApiResponse(200, "Payment is not confirmed yet", {
          paymentStatus: session.payment_status,
        })
      );
  }

  const payment = await fulfillPayment(session);

  return res.status(200).json(
    new ApiResponse(200, "Payment confirmed", {
      paymentStatus: "paid",
      payment: payment ? withStringId(payment) : null,
    })
  );
}

/**
 * POST /api/payments/webhook - Stripe calls this after checkout completion.
 *
 * Registered in index.js with express.raw() before express.json(), because
 * the signature is computed over the exact raw body.
 */
export async function handleStripeWebhook(req, res) {
  if (!stripe || !env.stripeWebhookSecret) {
    return res.status(500).json({ received: false, error: "Stripe not configured" });
  }

  const signature = req.headers["stripe-signature"];
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      signature,
      env.stripeWebhookSecret
    );
  } catch {
    return res.status(400).json({ received: false, error: "Invalid signature" });
  }

  if (event.type === "checkout.session.completed") {
    await fulfillPayment(event.data.object);
  }

  return res.status(200).json({ received: true });
}
