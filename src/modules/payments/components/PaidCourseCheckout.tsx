"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Button } from "@/shared/components/ui/button";
import {
  CheckoutController,
  formatINR,
  loadRazorpayCheckoutScript,
  resolveCheckoutKeyId,
  type CheckoutControllerState,
  type RazorpayCheckoutOptions,
} from "@/modules/payments/lib/razorpay-checkout";
import type {
  CreatePaymentOrderSession,
  PaymentStatusSnapshot,
  VerifyCheckoutPaymentResult,
} from "@/modules/payments/types/payments.types";

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

interface PaidCourseCheckoutProps {
  courseId: string;
  studentId?: string;
  courseTitle: string;
  pricePaise: number;
  /** Called once when enrollment is confirmed so parents can refresh server data. */
  onEnrolled?: () => void;
}

const PENDING_STORAGE_PREFIX = "nx-pay-pending:";
const IDEMPOTENCY_STORAGE_PREFIX = "nx-pay-idem:";

function readPendingOrder(courseId: string) {
  try {
    const raw = window.sessionStorage.getItem(`${PENDING_STORAGE_PREFIX}${courseId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { gatewayOrderId?: unknown; callbackSeen?: boolean };
    return typeof parsed.gatewayOrderId === "string" && parsed.gatewayOrderId.trim()
      ? { id: parsed.gatewayOrderId.trim(), callbackSeen: parsed.callbackSeen === true }
      : null;
  } catch {
    return null;
  }
}

function storePendingGatewayOrderId(courseId: string, gatewayOrderId: string, callbackSeen: boolean): void {
  try {
    window.sessionStorage.setItem(
      `${PENDING_STORAGE_PREFIX}${courseId}`,
      JSON.stringify({ gatewayOrderId, callbackSeen })
    );
  } catch {
    // storage unavailable; polling still works for this mount
  }
}

function clearPendingGatewayOrderId(courseId: string): void {
  try {
    window.sessionStorage.removeItem(`${PENDING_STORAGE_PREFIX}${courseId}`);
  } catch {
    // ignore
  }
}

function getOrCreateIdempotencyKey(courseId: string): string {
  try {
    const storageKey = `${IDEMPOTENCY_STORAGE_PREFIX}${courseId}`;
    const existing = window.sessionStorage.getItem(storageKey);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function clearIdempotencyKey(courseId: string): void {
  try {
    window.sessionStorage.removeItem(`${IDEMPOTENCY_STORAGE_PREFIX}${courseId}`);
  } catch {
    // ignore
  }
}

async function createOrderRequest(courseId: string, idempotencyKey: string): Promise<CreatePaymentOrderSession> {
  const res = await fetch("/api/v1/payments/orders", {
    method: "POST",
    signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      courseId,
      idempotencyKey,
    }),
  });
  const payload = (await res.json().catch(() => null)) as ApiEnvelope<CreatePaymentOrderSession> | null;
  if (res.status === 503) throw new Error("payments_unavailable");
  if (!res.ok || !payload?.success || !payload.data?.gatewayOrderId) {
    throw new Error("create_order_failed");
  }
  return payload.data;
}

async function verifyPaymentRequest(payload: {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  razorpaySignature: string;
}): Promise<{ verified: boolean }> {
  const res = await fetch("/api/v1/payments/verify", {
    method: "POST",
    signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => null)) as ApiEnvelope<VerifyCheckoutPaymentResult> | null;
  if (res.status === 401 || res.status === 403) {
    return { verified: false };
  }
  if (!res.ok || !body?.success || !body.data?.verified) {
    // Network/5xx style failures fall through to authoritative status polling.
    throw new Error("verify_failed");
  }
  return { verified: true };
}

async function fetchStatusRequest(gatewayOrderId: string): Promise<PaymentStatusSnapshot> {
  const res = await fetch(
    `/api/v1/payments/status?gatewayOrderId=${encodeURIComponent(gatewayOrderId)}`,
    { cache: "no-store", signal: AbortSignal.timeout(5000), headers: { Accept: "application/json" } }
  );
  const payload = (await res.json().catch(() => null)) as ApiEnvelope<PaymentStatusSnapshot> | null;
  if (!res.ok || !payload?.success || !payload.data) {
    throw new Error("status_failed");
  }
  return payload.data;
}

const INITIAL_STATE: CheckoutControllerState = {
  phase: "idle",
  message: null,
  session: null,
  status: null,
  canRetry: false,
  canRefresh: false,
  busy: false,
};

const RETRY_PHASES = new Set([
  "payment_failed",
  "cancelled",
  "script_load_failed",
  "error",
  "order_expired",
]);

export function PaidCourseCheckout({
  courseId,
  studentId,
  courseTitle,
  pricePaise,
  onEnrolled,
}: PaidCourseCheckoutProps) {
  const [state, setState] = React.useState<CheckoutControllerState>(INITIAL_STATE);
  const controllerRef = React.useRef<CheckoutController | null>(null);
  const onEnrolledRef = React.useRef(onEnrolled);
  React.useEffect(() => {
    onEnrolledRef.current = onEnrolled;
  }, [onEnrolled]);
  const enrolledNotifiedRef = React.useRef(false);

  React.useEffect(() => {
    const storageScope = JSON.stringify([studentId, courseId]);
    let attemptKey: string | undefined;
    const controller = new CheckoutController({
      createOrder: () => createOrderRequest(courseId, attemptKey ??= getOrCreateIdempotencyKey(storageScope)),
      loadScript: () => loadRazorpayCheckoutScript(),
      createCheckout: (options: RazorpayCheckoutOptions) => {
        const RazorpayCtor = (
          window as unknown as {
            Razorpay?: new (opts: RazorpayCheckoutOptions) => {
              open: () => void;
              on?: (event: string, cb: (response: never) => void) => unknown;
              removeAllListeners?: (event?: string) => unknown;
            };
          }
        ).Razorpay;
        if (!RazorpayCtor) {
          throw new Error("razorpay_global_missing");
        }
        return new RazorpayCtor(options);
      },
      verifyPayment: verifyPaymentRequest,
      fetchStatus: async (id) => {
        const snapshot = await fetchStatusRequest(id);
        if (snapshot.courseId !== courseId || snapshot.gatewayOrderId !== id) throw new Error("status_mismatch");
        return snapshot;
      },
      resolveKeyId: (session) =>
        resolveCheckoutKeyId(session.keyId, process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID),
      onStateChange: (next) => {
        setState(next);
        const gatewayOrderId = next.session?.gatewayOrderId;
        if (gatewayOrderId) {
          if (next.phase === "checkout_open" || next.phase === "verifying_payment" ||
              (next.phase === "verification_delayed" && !next.status)) {
            storePendingGatewayOrderId(storageScope, gatewayOrderId, next.phase !== "checkout_open");
          }
        }
        if (next.phase === "cancelled" || next.phase === "payment_failed") clearPendingGatewayOrderId(storageScope);
        if (
          next.phase === "enrolled" ||
          (next.phase === "payment_failed" && next.status?.displayStatus === "payment_failed") ||
          next.phase === "order_expired" ||
          next.phase === "order_refunded"
        ) {
          clearPendingGatewayOrderId(storageScope);
          attemptKey = undefined;
          clearIdempotencyKey(storageScope);
        }
        if (next.phase === "enrolled" && !enrolledNotifiedRef.current) {
          enrolledNotifiedRef.current = true;
          onEnrolledRef.current?.();
        }
      },
    });
    controllerRef.current = controller;
    setState(controller.getState());

    const pending = readPendingOrder(storageScope);
    if (pending) {
      void controller.resume(pending.id, pending.callbackSeen);
    }

    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [courseId, studentId]);

  const { phase, message, busy } = state;
  const isRetryPhase = RETRY_PHASES.has(phase);
  const showCheckStatus = state.canRefresh && !busy && !!state.session;

  function handlePrimaryClick() {
    const controller = controllerRef.current;
    if (!controller || busy) return;
    if (isRetryPhase) {
      void controller.retry();
    } else {
      void controller.start();
    }
  }

  function handleRefresh() {
    void controllerRef.current?.refreshStatus();
  }

  const buttonLabel = (() => {
    switch (phase) {
      case "creating_order":
        return "Creating your order…";
      case "loading_script":
        return "Loading secure checkout…";
      case "opening_checkout":
        return "Opening secure checkout…";
      case "checkout_open":
        return "Secure checkout is open…";
      case "verifying_payment":
      case "awaiting_settlement":
        return "Confirming payment…";
      case "verification_delayed":
        return "Payment confirmation pending";
      case "reconciliation_required":
        return "Payment under review";
      case "config_missing":
        return "Payments unavailable";
      case "payment_failed":
      case "cancelled":
      case "script_load_failed":
      case "order_expired":
      case "error":
        return state.canRetry ? "Retry payment" : "Verification pending";
      case "order_refunded":
        return "Payment refunded";
      default:
        return `Enroll (${formatINR(pricePaise)})`;
    }
  })();

  const alertVariant =
    phase === "enrolled"
      ? "success"
      : phase === "payment_failed" ||
          phase === "order_expired" ||
          phase === "order_refunded" ||
          phase === "script_load_failed" ||
          phase === "config_missing" ||
          phase === "error"
        ? "destructive"
        : phase === "verification_delayed" || phase === "reconciliation_required"
          ? "warning"
          : "default";

  return (
    <div className="space-y-3" data-testid="paid-course-checkout">
      {phase === "enrolled" ? (
        <Link href="/dashboard/courses">
          <Button data-testid="go-to-my-learning">
            <CheckCircle2 className="h-4 w-4" />
            Go to My Learning
          </Button>
        </Link>
      ) : (
        <Button
          type="button"
          onClick={handlePrimaryClick}
          disabled={busy || (phase !== "idle" && !state.canRetry)}
          aria-busy={busy || undefined}
          data-testid="paid-enroll-button"
        >
          {buttonLabel}
        </Button>
      )}

      <div role="status" aria-live="polite" className="space-y-2">
        {message ? (
          <Alert variant={alertVariant}>
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        ) : null}
        {showCheckStatus ? (
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={handleRefresh}
              disabled={busy}
              data-testid="check-payment-status-button"
            >
              Check payment status
            </Button>
          </div>
        ) : null}
      </div>

      <span className="sr-only">{courseTitle}</span>
    </div>
  );
}
