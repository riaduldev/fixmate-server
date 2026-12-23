import { getBookingsCollection, getPaymentsCollection } from "../../config/db.js";
import { env } from "../../config/env.js";
import { requireStripe, stripe } from "../../config/stripe.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { toObjectId, withStringId } from "../../utils/mappers.js";

/**
 * GET /api/payments/mine — the signed-in customer's payment records.
 *
 * Payment documents are written by the verified Stripe webhook below;
 * nothing here ever invents a payment.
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
 * POST /api/payments/checkout/:bookingId — start a Stripe Checkout session.
 *
 * Only the booking's owner can pay, and only when the job is completed,
 * still unpaid, and has a real final amount stored by the technician flow.
 */
export async function createCheckoutSession(req, res) {
  const bookingId = toObjectId(req.params.bookingId);
  if (!bookingId) {
    throw new ApiError(400, "Invalid booking id");
  }

  const booking = await getBookingsCollection().findOne({ _id: bookingId });
  if (!booking) {
    throw new ApiError(404, "Booking not found");
  }
  if (booking.customerId !== req.user.id) {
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
  const session = await client.checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: Math.round(amount * 100),
          product_data: { name: booking.serviceTitle },
        },
        quantity: 1,
      },
    ],
    success_url: `${env.clientOrigin}/payment/success?bookingId=${booking._id.toString()}`,
    cancel_url: `${env.clientOrigin}/payment/cancel`,
    metadata: {
      bookingId: booking._id.toString(),
      customerId: req.user.id,
    },
  });

  return res
    .status(200)
    .json(new ApiResponse(200, "Checkout session created", { url: session.url }));
}

/**
 * POST /api/webhooks/stripe — Stripe calls this after a payment.
 *
 * The signature is verified first, then a paid Checkout session marks its
 * booking paid and stores one payment record (idempotent: a replayed event
 * never creates a duplicate payment).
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
    const session = event.data.object;
    const bookingId = toObjectId(session.metadata?.bookingId);

    if (bookingId) {
      const bookings = getBookingsCollection();

      // Only the first successful event may mark the booking paid, so
      // replayed webhooks cannot create duplicate payment records.
      const booking = await bookings.findOneAndUpdate(
        { _id: bookingId, paymentStatus: { $ne: "paid" } },
        {
          $set: {
            paymentStatus: "paid",
            paidAt: new Date(),
            stripeSessionId: session.id,
            updatedAt: new Date(),
          },
        },
        { returnDocument: "after" }
      );

      if (booking) {
        await getPaymentsCollection().insertOne({
          bookingId: booking._id.toString(),
          customerId: booking.customerId,
          customerName: booking.customerName,
          customerEmail: booking.customerEmail,
          technicianId: booking.technicianId,
          technicianName: booking.technicianName,
          serviceTitle: booking.serviceTitle,
          amount: Number(booking.finalAmount),
          status: "paid",
          transactionId: session.payment_intent ?? session.id,
          createdAt: new Date(),
        });
      }
    }
  }

  return res.status(200).json({ received: true });
}
