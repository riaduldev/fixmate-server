import PDFDocument from "pdfkit";

/**
 * Generate a FixMate invoice PDF.
 *
 * Everything is rendered as plain text/lines (no tables) so the layout is
 * simple, dependency-free (besides pdfkit) and easy to maintain.
 *
 * `invoice` is built by the controller from database data only:
 * { invoiceNumber, paymentDate, customerName, customerEmail, technicianName,
 *   serviceTitle, bookingId, amount, currency, transactionId, paymentStatus }
 */
export async function generateInvoicePdf(invoice) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: "A4" });
    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageWidth = 595 - 2 * 48; // A4 width, in points
    let y = 72;

    function row(label, value) {
      doc.text(`${label}: ${value ?? "—"}`, { x: 48, y, fontSize: 11 });
      y += 16;
    }

    // Branding header.
    doc.text("FixMate", { x: 48, y: 70, fontSize: 24, font: "Helvetica-Bold" });
    doc.text(
      "INVOICE",
      { x: 48 + pageWidth, y: 70, fontSize: 14, font: "Helvetica-Bold", align: "right" }
    );

    // Invoice meta.
    row("Invoice No.", invoice.invoiceNumber);
    row("Payment Date.", formatDate(invoice.paymentDate));
    row("Booking ID.", invoice.bookingId);

    // Bill to / service details.
    row("Customer Name.", invoice.customerName);
    row("Customer Email.", invoice.customerEmail);
    row("Technician Name.", invoice.technicianName);
    row("Service Title.", invoice.serviceTitle);
    row("Transaction ID.", invoice.transactionId);
    row("Payment Status.", invoice.paymentStatus);

    // Amount, emphasized.
    y += 8;
    doc.text(`Amount: ${invoice.amount} ${invoice.currency}`, {
      x: 48,
      y,
      fontSize: 16,
      font: "Helvetica-Bold",
    });

    doc.end();
  });
}

/** "2026-01-05T00:00:00.000Z" -> "Jan 5, 2026" (en-US). */
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
