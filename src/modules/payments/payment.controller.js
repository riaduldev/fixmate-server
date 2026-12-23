import { getPaymentsCollection } from "../../config/db.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { withStringId } from "../../utils/mappers.js";

/**
 * GET /api/payments/mine — the signed-in customer's payment records.
 *
 * Payment documents are written by the payment provider flow (Stripe
 * webhook) once it is connected; until then this list is simply empty.
 * Nothing here ever invents a payment.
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
