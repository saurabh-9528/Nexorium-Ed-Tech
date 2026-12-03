export type PaymentOrderStatus =
  | "created"
  | "paid"
  | "failed"
  | "expired"
  | "refunded";

export type PaymentTransactionStatus = "captured" | "failed" | "refunded";

export interface PaymentOrderDTO {
  id: string;
  studentId: string;
  courseId: string;
  amountPaise: number;
  currency: string;
  idempotencyKey: string;
  gatewayOrderId: string | null;
  status: PaymentOrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentTransactionDTO {
  id: string;
  orderId: string;
  gatewayPaymentId: string | null;
  webhookEventId: string | null;
  amountPaise: number;
  status: PaymentTransactionStatus;
  signatureVerified: boolean;
  createdAt: string;
}
