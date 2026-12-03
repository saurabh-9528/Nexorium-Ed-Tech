import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { RazorpayPaymentGateway } from "@/shared/lib/payments/razorpay.adapter";

describe("RazorpayPaymentGateway", () => {
  const keyId = "rzp_test_123";
  const keySecret = "rzp_secret_abc";
  const webhookSecret = "whsec_test_xyz";
  const gateway = new RazorpayPaymentGateway(keyId, keySecret, webhookSecret);

  it("verifies valid HMAC-SHA256 webhook signature and rejects tampered body or bad signature", () => {
    const rawBody = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1" } } } });
    const validSig = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    expect(gateway.verifyWebhookSignature(rawBody, validSig)).toBe(true);
    expect(gateway.verifyWebhookSignature(`${rawBody} `, validSig)).toBe(false);
    expect(gateway.verifyWebhookSignature(rawBody, "invalid_sig")).toBe(false);
    expect(gateway.verifyWebhookSignature(rawBody, "")).toBe(false);
  });

  it("verifies checkout signature using order_id|payment_id", () => {
    const orderId = "order_123";
    const paymentId = "pay_456";
    const validSig = crypto
      .createHmac("sha256", keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(gateway.verifyCheckoutSignature(orderId, paymentId, validSig)).toBe(true);
    expect(gateway.verifyCheckoutSignature(orderId, "pay_other", validSig)).toBe(false);
  });
});
