import "server-only";
import crypto from "node:crypto";
import { ApiError } from "@/shared/lib/api-response";
import {
  GatewayOrderError,
  type GatewayOrderInput,
  type GatewayOrderResult,
  type PaymentGatewayProvider,
} from "@/shared/lib/payments/types";

function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  const cleanActual = actualHex.trim().toLowerCase();
  const cleanExpected = expectedHex.trim().toLowerCase();
  if (cleanActual.length !== cleanExpected.length || cleanActual.length === 0) {
    return false;
  }
  const a = Buffer.from(cleanExpected, "utf8");
  const b = Buffer.from(cleanActual, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export class RazorpayPaymentGateway implements PaymentGatewayProvider {
  public readonly providerName = "razorpay";

  constructor(
    private readonly keyId = process.env.RAZORPAY_KEY_ID ?? "",
    private readonly keySecret = process.env.RAZORPAY_KEY_SECRET ?? "",
    private readonly webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET ?? ""
  ) {}

  getPublicKeyId(): string {
    return this.keySecret.trim() && this.webhookSecret.trim() ? this.keyId.trim() : "";
  }

  async createOrder(input: GatewayOrderInput): Promise<GatewayOrderResult> {
    if (!this.keyId || !this.keySecret) {
      throw new ApiError(
        503,
        "INTERNAL_ERROR",
        "Payment gateway is not configured in this environment."
      );
    }

    const auth = Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64");
    let response: Response;
    try {
      response = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: input.amountPaise,
          currency: input.currency,
          receipt: input.receipt,
          notes: input.notes ?? {},
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      throw new GatewayOrderError(
        isTimeout
          ? "Payment gateway request timed out."
          : "Unable to reach payment gateway.",
        false,
        isTimeout ? "gateway_timeout" : "gateway_network_error"
      );
    }

    if (!response.ok) {
      // 408 (timeout), 429 (rate limit), and 5xx leave the upstream outcome
      // uncertain. Other 4xx responses are definite rejections.
      const isDefinite =
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408 &&
        response.status !== 429;
      throw new GatewayOrderError(
        "Unable to initialize payment order with gateway.",
        isDefinite,
        isDefinite ? `gateway_http_${response.status}` : `gateway_uncertain_${response.status}`
      );
    }

    const data = (await response.json()) as {
      id: string;
      amount: number;
      currency: string;
      receipt?: string | null;
    };

    return {
      gatewayOrderId: data.id,
      amountPaise: data.amount,
      currency: data.currency,
      keyId: this.keyId,
      receipt: data.receipt ?? input.receipt,
    };
  }

  /**
   * Documented Razorpay Fetch All Orders lookup filtered by deterministic
   * receipt (`GET /v1/orders?receipt=...`). Used strictly to recover
   * interrupted or timed-out reservations without blindly duplicating orders.
   */
  async findOrderByReceipt(receipt: string): Promise<GatewayOrderResult | null> {
    if (!this.keyId || !this.keySecret) {
      throw new ApiError(
        503,
        "INTERNAL_ERROR",
        "Payment gateway is not configured in this environment."
      );
    }
    const cleanReceipt = receipt.trim();
    if (!cleanReceipt) return null;

    const auth = Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64");
    const url = `https://api.razorpay.com/v1/orders?receipt=${encodeURIComponent(cleanReceipt)}&count=5`;
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GatewayOrderError(
        "Unable to verify existing payment order with gateway.",
        false,
        "gateway_lookup_failed"
      );
    }

    if (!response.ok) {
      throw new GatewayOrderError(
        "Unable to verify existing payment order with gateway.",
        false,
        `gateway_lookup_http_${response.status}`
      );
    }

    const payload = (await response.json()) as {
      items?: Array<{
        id?: string;
        amount?: number;
        currency?: string;
        receipt?: string | null;
      }>;
    };
    const match = (payload.items ?? []).find(
      (item) => item.receipt === cleanReceipt && typeof item.id === "string"
    );
    if (!match || !match.id || typeof match.amount !== "number" || !match.currency) {
      return null;
    }

    return {
      gatewayOrderId: match.id,
      amountPaise: match.amount,
      currency: match.currency,
      keyId: this.keyId,
      receipt: match.receipt ?? cleanReceipt,
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    if (!this.webhookSecret || !signatureHeader) {
      return false;
    }
    const expected = crypto
      .createHmac("sha256", this.webhookSecret)
      .update(rawBody)
      .digest("hex");
    return timingSafeHexEqual(expected, signatureHeader);
  }

  verifyCheckoutSignature(
    gatewayOrderId: string,
    gatewayPaymentId: string,
    signature: string
  ): boolean {
    if (!this.keySecret || !signature) {
      return false;
    }
    const expected = crypto
      .createHmac("sha256", this.keySecret)
      .update(`${gatewayOrderId}|${gatewayPaymentId}`)
      .digest("hex");
    return timingSafeHexEqual(expected, signature);
  }
}

export function getPaymentGatewayProvider(): PaymentGatewayProvider {
  return new RazorpayPaymentGateway();
}
