export interface GatewayOrderInput {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface GatewayOrderResult {
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
  receipt?: string | null;
}

/**
 * Classifies gateway order creation errors so callers can distinguish
 * definite provider rejections from unknown outcomes (timeouts, network drops,
 * 5xx/408/429) where an order may already have been created upstream.
 */
export class GatewayOrderError extends Error {
  constructor(
    message: string,
    public readonly definite: boolean,
    public readonly errorCode: string
  ) {
    super(message);
    this.name = "GatewayOrderError";
  }
}

export interface PaymentGatewayProvider {
  readonly providerName: string;
  /** Public Razorpay Key ID safe for Checkout; empty when not configured. Never returns secrets. */
  getPublicKeyId(): string;
  createOrder(input: GatewayOrderInput): Promise<GatewayOrderResult>;
  /**
   * Optional documented lookup using GET /v1/orders?receipt=... to recover
   * interrupted or timed-out order creations without blindly duplicating them.
   */
  findOrderByReceipt?(receipt: string): Promise<GatewayOrderResult | null>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
  verifyCheckoutSignature(
    gatewayOrderId: string,
    gatewayPaymentId: string,
    signature: string
  ): boolean;
}
