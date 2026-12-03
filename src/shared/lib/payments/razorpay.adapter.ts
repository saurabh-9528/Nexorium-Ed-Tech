import "server-only";
import crypto from "node:crypto";
import { ApiError } from "@/shared/lib/api-response";
import type {
  GatewayOrderInput,
  GatewayOrderResult,
  PaymentGatewayProvider,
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

  async createOrder(input: GatewayOrderInput): Promise<GatewayOrderResult> {
    if (!this.keyId || !this.keySecret) {
      throw new ApiError(
        503,
        "INTERNAL_ERROR",
        "Payment gateway is not configured in this environment."
      );
    }

    const auth = Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64");
    const response = await fetch("https://api.razorpay.com/v1/orders", {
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
    });

    if (!response.ok) {
      throw new ApiError(
        502,
        "INTERNAL_ERROR",
        "Unable to initialize payment order with gateway."
      );
    }

    const data = (await response.json()) as {
      id: string;
      amount: number;
      currency: string;
    };

    return {
      gatewayOrderId: data.id,
      amountPaise: data.amount,
      currency: data.currency,
      keyId: this.keyId,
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
