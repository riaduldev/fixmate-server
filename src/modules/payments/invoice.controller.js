import { getBookingsCollection, getPaymentsCollection } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { toObjectId } from "../../utils/mappers.js";
import { generateInvoicePdf } from "../../utils/invoicePdf.js";

/**
 * GET /api/payments/:bookingId/invoice - download the PDF invoice of a
 * booking that has been paid.
 *
 * Security rules (all enforced here, never taken from the client):
 * - the JWT must be valid (verifyToken runs first) and the caller must be a
 *   customer (verifyCustomer runs first);
 * - the booking must belong to the caller;
 * - a payment record must exist for the booking and be "paid".
 *
 * All invoice data is read from the database; nothing is trusted from the
 * request body or query. The booking/payment is never modified.
 */
export async function getInvoice(req, res) {
  const bookingId = toObjectId(req.params.bookingId);
  if (!bookingId) {
    throw new ApiError(400, "Invalid booking id");
  }

  const booking = await getBookingsCollection().findOne({ _id: bookingId });
  if (!booking) {
    throw new ApiError(404, "Booking not found");
  }

  // Ownership: only the booking's customer may download it (the email
  // match also covers legacy docs without customerId).
  if (booking.customerId !== req.user.id && booking.customerEmail !== req.user.email) {
    throw new ApiError(403, "You can only download invoices for your own bookings");
  }

  const payment = await getPaymentsCollection()
    .findOne({ bookingId: booking._id.toString() });
  if (!payment) {
    throw new ApiError(404, "Invoice not found");
  }
  if (payment.paymentStatus !== "paid") {
    throw new ApiError(409, "This booking is not paid");
  }

  // Amount: prefer the payment record, fall back to the booking's final
  // amount. Validate it, never trust it blindly.
  const amount = Number(payment.amount ?? booking.finalAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(400, "This booking has no final amount to invoice");
  }

  const currency =
    typeof payment.currency === "string" && payment.currency ? payment.currency : "usd";
  const transactionId = payment.transactionId || payment.stripeSessionId || "—";
  const paymentDate = payment.paidAt || payment.createdAt || booking.updatedAt;

  const invoice = {
    invoiceNumber: `INV-${String(booking._id).slice(-6).toUpperCase()}`,
    paymentDate,
    customerName: booking.customerName ?? payment.customerName ?? "—",
    customerEmail: booking.customerEmail ?? payment.customerEmail ?? "—",
    technicianName: booking.technicianName ?? payment.technicianName ?? "—",
    serviceTitle: booking.serviceTitle ?? payment.serviceTitle ?? "—",
    bookingId: booking._id.toString(),
    amount,
    currency,
    transactionId,
    paymentStatus: payment.paymentStatus,
  };

  const pdf = await generateInvoicePdf(invoice);

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="FixMate-Invoice-${booking._id.toString()}.pdf"`
  );
  res.status(200).send(pdf);
}
