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
}

export interface PaymentGatewayProvider {
  readonly providerName: string;
  createOrder(input: GatewayOrderInput): Promise<GatewayOrderResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean;
  verifyCheckoutSignature(
    gatewayOrderId: string,
    gatewayPaymentId: string,
    signature: string
  ): boolean;
}
