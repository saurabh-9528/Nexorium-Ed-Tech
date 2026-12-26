/**
 * Client-safe Razorpay Standard Checkout helpers (BUG-001 / P1-T02).
 *
 * This module contains no server-only imports and no secrets. It provides:
 * - safe/official checkout script loading (dedupe, timeout, retry, SSR guard)
 * - documented Razorpay Checkout options construction
 * - a framework-agnostic checkout controller used by the React UI, covering
 *   order creation, checkout open, success/failure/dismissal handling,
 *   server-side verification hand-off, and bounded settlement polling.
 *
 * Enrollment is never activated here. Authoritative settlement remains the
 * Razorpay webhook -> atomic settlement RPC path (BUG-017).
 */
import type {
  CreatePaymentOrderSession,
  PaymentDisplayStatus,
  PaymentStatusSnapshot,
} from "@/modules/payments/types/payments.types";

export const RAZORPAY_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
export const RAZORPAY_SCRIPT_ELEMENT_ID = "nexorium-razorpay-checkout-script";
export const RAZORPAY_BUSINESS_NAME = "Nexorium Ed Tech";
export const RAZORPAY_THEME_COLOR = "#0f766e";

export interface RazorpayPrefillLike {
  name?: string;
  email?: string;
  contact?: string;
}

export interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export interface RazorpayFailureResponse {
  error?: {
    code?: string;
    description?: string;
    source?: string;
    step?: string;
    reason?: string;
    metadata?: { order_id?: string; payment_id?: string };
  };
}

export interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpaySuccessResponse) => void;
  prefill?: RazorpayPrefillLike;
  theme: { color: string };
  retry: { enabled: false };
  modal: {
    escape: boolean;
    backdropclose: boolean;
    ondismiss?: () => void;
  };
}

export interface RazorpayInstanceLike {
  open: () => void;
  on?: (event: string, callback: (response: RazorpayFailureResponse) => void) => unknown;
  removeAllListeners?: (event?: string) => unknown;
}

export type RazorpayCheckoutFactory = (
  options: RazorpayCheckoutOptions
) => RazorpayInstanceLike;

/** Minimal document surface used by the script loader (injectable for tests). */
export interface CheckoutScriptElementLike {
  id?: string;
  src?: string;
  async?: boolean;
  onload: (() => void) | null;
  onerror: ((event?: unknown) => void) | null;
  addEventListener?: (type: string, callback: () => void) => void;
  remove?: () => void;
  parentNode?: { removeChild?: (child: unknown) => unknown } | null;
}

export interface CheckoutScriptDocumentLike {
  getElementById: (id: string) => CheckoutScriptElementLike | null;
  querySelector?: (selector: string) => CheckoutScriptElementLike | null;
  createElement: (tagName: string) => CheckoutScriptElementLike;
  head?: { appendChild: (child: CheckoutScriptElementLike) => unknown } | null;
  body?: { appendChild: (child: CheckoutScriptElementLike) => unknown } | null;
  documentElement?: { appendChild: (child: CheckoutScriptElementLike) => unknown } | null;
}

export class CheckoutScriptLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutScriptLoadError";
  }
}

let cachedScriptPromise: Promise<void> | null = null;
let cachedScriptElement: CheckoutScriptElementLike | null = null;

function hasRazorpayGlobal(): boolean {
  return typeof (globalThis as { Razorpay?: unknown }).Razorpay !== "undefined";
}

function removeScriptElement(element: CheckoutScriptElementLike | null): void {
  if (!element) return;
  try {
    element.remove?.();
  } catch {
    // ignore cleanup errors
  }
  try {
    element.parentNode?.removeChild?.(element);
  } catch {
    // ignore cleanup errors
  }
}

/**
 * Loads the official Razorpay Checkout script exactly once.
 *
 * - Concurrent calls share one in-flight promise (single injection).
 * - A failed or timed-out load clears the cache so a retry can re-inject.
 * - Rejects (never throws synchronously) outside browsers for SSR safety.
 */
export function loadRazorpayCheckoutScript(options?: {
  timeoutMs?: number;
  src?: string;
  doc?: CheckoutScriptDocumentLike;
  hasCheckoutGlobal?: () => boolean;
}): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? 10_000;
  const src = options?.src ?? RAZORPAY_CHECKOUT_SRC;
  const doc =
    options?.doc ??
    ((globalThis as { document?: CheckoutScriptDocumentLike }).document as
      | CheckoutScriptDocumentLike
      | undefined);
  const globalPresent = options?.hasCheckoutGlobal ?? hasRazorpayGlobal;

  if (!doc) {
    return Promise.reject(
      new CheckoutScriptLoadError("Razorpay Checkout can only load in a browser.")
    );
  }

  if (globalPresent()) {
    return Promise.resolve();
  }

  if (cachedScriptPromise) {
    return cachedScriptPromise;
  }

  const existing =
    doc.getElementById(RAZORPAY_SCRIPT_ELEMENT_ID) ??
    doc.querySelector?.(`script[src="${src}"]`) ??
    null;

  if (existing) {
    cachedScriptElement = existing;
    cachedScriptPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        removeScriptElement(existing);
        if (settled) return;
        settled = true;
        cachedScriptPromise = null;
        reject(new CheckoutScriptLoadError("Razorpay Checkout script load timed out."));
      }, timeoutMs);

      const onLoad = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const onError = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cachedScriptPromise = null;
        removeScriptElement(existing);
        reject(new CheckoutScriptLoadError("Razorpay Checkout script failed to load."));
      };

      if (typeof existing.addEventListener === "function") {
        existing.addEventListener("load", onLoad);
        existing.addEventListener("error", onError);
      } else {
        existing.onload = onLoad;
        existing.onerror = onError;
      }
      if (globalPresent()) onLoad();
    });
    return cachedScriptPromise;
  }

  const element = doc.createElement("script");
  element.id = RAZORPAY_SCRIPT_ELEMENT_ID;
  element.src = src;
  element.async = true;
  cachedScriptElement = element;

  cachedScriptPromise = new Promise<void>((resolve, reject) => {
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cachedScriptPromise = null;
      element.onload = element.onerror = null;
      removeScriptElement(element);
      if (cachedScriptElement === element) cachedScriptElement = null;
      reject(new CheckoutScriptLoadError("Razorpay Checkout script load timed out."));
    }, timeoutMs);

    const onLoad = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      element.onload = element.onerror = null;
      resolve();
    };
    const onError = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cachedScriptPromise = null;
      removeScriptElement(element);
      if (cachedScriptElement === element) cachedScriptElement = null;
      reject(new CheckoutScriptLoadError("Razorpay Checkout script failed to load."));
    };

    element.onload = onLoad;
    element.onerror = onError;


    const parent = doc.head ?? doc.body ?? doc.documentElement;
    if (!parent) {
      onError();
      return;
    }
    parent.appendChild(element);
  });

  return cachedScriptPromise;
}

/** Test/maintenance helper: clears the cached loader promise and element ref. */
export function resetRazorpayCheckoutScriptCacheForTest(): void {
  cachedScriptPromise = null;
  cachedScriptElement = null;
}

/**
 * Builds documented Razorpay Standard Checkout options from a
 * server-created order session. Amount/currency/order always come from the
 * server session, never from client-supplied course data.
 */
export function buildRazorpayCheckoutOptions(input: {
  keyId: string;
  amountPaise: number;
  currency: string;
  gatewayOrderId: string;
  description: string;
  prefill?: RazorpayPrefillLike;
  onSuccess: (response: RazorpaySuccessResponse) => void;
  onDismiss?: () => void;
}): RazorpayCheckoutOptions {
  const description = input.description.trim().slice(0, 255) || "Course enrollment";
  const prefill: RazorpayPrefillLike = {};
  if (input.prefill?.name?.trim()) prefill.name = input.prefill.name.trim();
  if (input.prefill?.email?.trim()) prefill.email = input.prefill.email.trim();
  if (input.prefill?.contact?.trim()) prefill.contact = input.prefill.contact.trim();

  const options: RazorpayCheckoutOptions = {
    key: input.keyId,
    amount: input.amountPaise,
    currency: input.currency,
    name: RAZORPAY_BUSINESS_NAME,
    description,
    order_id: input.gatewayOrderId,
    handler: input.onSuccess,
    theme: { color: RAZORPAY_THEME_COLOR },
    retry: { enabled: false },
    modal: {
      escape: true,
      backdropclose: true,
      ...(input.onDismiss ? { ondismiss: input.onDismiss } : {}),
    },
  };
  if (Object.keys(prefill).length > 0) {
    options.prefill = prefill;
  }
  return options;
}

/** Resolves the public checkout Key ID from server session or public env. */
export function resolveCheckoutKeyId(
  serverKeyId: string | null | undefined,
  publicEnvKeyId: string | null | undefined
): string | null {
  const server = serverKeyId?.trim();
  if (server) return server;
  const pub = publicEnvKeyId?.trim();
  if (pub) return pub;
  return null;
}

/** Formats paise as INR using Indian digit grouping. */
export function formatINR(amountPaise: number): string {
  const rupees = amountPaise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: amountPaise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/**
 * Single-flight guard: concurrent invocations with the same key share one
 * execution; later calls after settlement run again.
 */
export class SingleFlight {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) return existing as Promise<T>;
    const promise = task().finally(() => {
      if (this.inFlight.get(key) === promise) {
        this.inFlight.delete(key);
      }
    });
    this.inFlight.set(key, promise as Promise<unknown>);
    return promise;
  }
}

// ---------------------------------------------------------------------------
// Checkout controller (framework-agnostic; wired to React by the component)
// ---------------------------------------------------------------------------

export type CheckoutPhase =
  | "idle"
  | "creating_order"
  | "loading_script"
  | "opening_checkout"
  | "checkout_open"
  | "verifying_payment"
  | "awaiting_settlement"
  | "enrolled"
  | "payment_failed"
  | "cancelled"
  | "verification_delayed"
  | "reconciliation_required"
  | "order_expired"
  | "order_refunded"
  | "config_missing"
  | "script_load_failed"
  | "error";

export interface ActiveCheckoutSession {
  gatewayOrderId: string;
  orderId?: string;
  amountPaise?: number;
  currency?: string;
  keyId?: string;
  courseTitle?: string;
  prefill?: RazorpayPrefillLike;
}

export interface CheckoutControllerState {
  phase: CheckoutPhase;
  message: string | null;
  session: ActiveCheckoutSession | null;
  status: PaymentStatusSnapshot | null;
  canRetry: boolean;
  canRefresh: boolean;
  busy: boolean;
}

export interface VerifyPaymentOutcome {
  verified: boolean;
  displayStatus?: PaymentDisplayStatus;
}

export interface CheckoutControllerDeps {
  createOrder: () => Promise<CreatePaymentOrderSession>;
  loadScript: () => Promise<void>;
  createCheckout: RazorpayCheckoutFactory;
  verifyPayment: (payload: {
    gatewayOrderId: string;
    gatewayPaymentId: string;
    razorpaySignature: string;
  }) => Promise<VerifyPaymentOutcome>;
  fetchStatus: (gatewayOrderId: string) => Promise<PaymentStatusSnapshot>;
  resolveKeyId?: (session: ActiveCheckoutSession) => string | null;
  pollIntervalMs?: number;
  pollDeadlineMs?: number;
  pollMaxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  onStateChange?: (state: CheckoutControllerState) => void;
}

const TERMINAL_DISPLAY_STATUSES: readonly PaymentDisplayStatus[] = [
  "enrolled",
  "reconciliation_required",
  "payment_failed",
  "order_expired",
  "order_refunded",
];

export function isTerminalPaymentDisplayStatus(status: PaymentDisplayStatus): boolean {
  return TERMINAL_DISPLAY_STATUSES.includes(status);
}

function busyForPhase(phase: CheckoutPhase): boolean {
  return (
    phase === "creating_order" ||
    phase === "loading_script" ||
    phase === "checkout_open" ||
    phase === "opening_checkout" ||
    phase === "verifying_payment" ||
    phase === "awaiting_settlement"
  );
}

export class CheckoutController {
  private state: CheckoutControllerState = {
    phase: "idle",
    message: null,
    session: null,
    status: null,
    canRetry: false,
    canRefresh: false,
    busy: false,
  };

  private readonly singleFlight = new SingleFlight();
  private readonly handledPaymentIds = new Set<string>();
  private disposed = false;
  private pollGeneration = 0;
  private startPromise: Promise<void> | null = null;
  private handle: RazorpayInstanceLike | null = null;
  private successSeen = false;
  private failureSeen = false;

  constructor(private readonly deps: CheckoutControllerDeps) {}

  getState(): CheckoutControllerState {
    return { ...this.state };
  }

  private setState(patch: Partial<CheckoutControllerState>): void {
    this.state = { ...this.state, ...patch, busy: busyForPhase(patch.phase ?? this.state.phase) };
    this.deps.onStateChange?.({ ...this.state });
  }

  private sleep(ms: number): Promise<void> {
    if (this.deps.sleep) return this.deps.sleep(ms);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /** Starts (or joins) order creation + checkout opening. Single-flight. */
  start(): Promise<void> {
    if (this.disposed || (this.state.phase !== "idle" && !this.state.canRetry && !this.startPromise)) return Promise.resolve();
    if (this.startPromise) return this.startPromise;
    const promise = this.singleFlight
      .run("checkout-start", () => this.doStart())
      .finally(() => {
        if (this.startPromise === promise) this.startPromise = null;
      });
    this.startPromise = promise;
    return promise;
  }

  private async doStart(): Promise<void> {
    if (this.disposed) return;
    if (this.state.phase === "enrolled") return;

    let session: ActiveCheckoutSession | null = this.state.session;
    if (!session) {
      this.setState({ phase: "creating_order", message: null, canRetry: false, canRefresh: false });
      try {
        const created = await this.deps.createOrder();
        if (!created.gatewayOrderId) {
          throw new Error("missing_gateway_order_id");
        }
        session = {
          gatewayOrderId: created.gatewayOrderId,
          orderId: created.id,
          amountPaise: created.amountPaise,
          currency: created.currency,
          keyId: created.keyId,
          courseTitle: created.courseTitle,
          prefill: created.prefill,
        };
      } catch (error) {
        if (this.disposed) return;
        if (error instanceof Error && error.message === "payments_unavailable") {
          this.setState({ phase: "config_missing", message: "Payments are unavailable. Please try later or contact support." });
          return;
        }
        this.setState({
          phase: "error",
          message: "We could not start your payment. Please try again.",
          canRetry: true,
          canRefresh: false,
        });
        return;
      }
      if (this.disposed) return;
      this.setState({ session });
    }
    await this.openSessionCheckout(session);
  }

  private async openSessionCheckout(session: ActiveCheckoutSession): Promise<void> {
    const keyId = this.deps.resolveKeyId
      ? this.deps.resolveKeyId(session)
      : resolveCheckoutKeyId(session.keyId, null);

    if (!keyId) {
      this.setState({
        phase: "config_missing",
        message:
          "Payments are not available right now. Please try again later or contact support.",
        canRetry: false,
        canRefresh: false,
      });
      return;
    }

    this.setState({ phase: "loading_script", message: null, status: null, canRetry: false, canRefresh: false });
    try {
      await this.deps.loadScript();
    } catch {
      if (this.disposed) return;
      this.setState({
        phase: "script_load_failed",
        message: "Secure checkout could not be loaded. Check your connection and try again.",
        canRetry: true,
        canRefresh: false,
      });
      return;
    }
    if (this.disposed) return;

    this.handle?.removeAllListeners?.();
    this.handle = null;
    this.successSeen = false;
    this.failureSeen = false;

    const options = buildRazorpayCheckoutOptions({
      keyId,
      amountPaise: session.amountPaise ?? 0,
      currency: session.currency ?? "INR",
      gatewayOrderId: session.gatewayOrderId,
      description: session.courseTitle ?? "Course enrollment",
      prefill: session.prefill,
      onSuccess: (response) => {
        if (this.handle === handle) void this.handleSuccess(response);
      },
      onDismiss: () => { if (this.handle === handle) this.handleDismiss(); },
    });

    let handle: RazorpayInstanceLike;
    try {
      handle = this.deps.createCheckout(options);
    } catch {
      if (this.disposed) return;
      this.setState({
        phase: "script_load_failed",
        message: "Secure checkout could not be opened. Please try again.",
        canRetry: true,
      });
      return;
    }
    this.handle = handle;

    try {
      handle.on?.("payment.failed", () => { if (this.handle === handle) this.handleFailure(); });
    } catch {
      // Listener registration is best-effort; dismissal/success still handled.
    }

    this.setState({ phase: "opening_checkout", message: null });
    try {
      handle.open();
    } catch {
      if (this.disposed) return;
      this.setState({
        phase: "error",
        message: "Secure checkout could not be opened. Please try again.",
        canRetry: true,
      });
      return;
    }
    if (this.disposed) return;
    if (this.state.phase !== "opening_checkout") return;
    this.setState({ phase: "checkout_open", message: "Complete your payment in the secure checkout." });
  }

  private handleFailure(): void {
    if (this.disposed) return;
    if (this.successSeen) return;
    this.failureSeen = true;
    this.setState({
      phase: "payment_failed",
      message: "Your payment could not be completed. Please try again.",
      canRetry: true,
      canRefresh: true,
    });
  }

  private handleDismiss(): void {
    if (this.disposed || this.successSeen || this.failureSeen) return;
    this.setState({
      phase: "cancelled",
      message: "Checkout was closed before payment. No payment was confirmed.",
      canRetry: true,
      canRefresh: true,
    });
  }

  private async handleSuccess(response: RazorpaySuccessResponse): Promise<void> {
    if (this.disposed) return;
    if (this.successSeen) return;
    if (response?.razorpay_order_id !== this.state.session?.gatewayOrderId) {
      this.successSeen = true;
      this.setState({ phase: "verification_delayed", message: "Check payment status before paying again.", canRetry: false, canRefresh: true });
      return;
    }
    const paymentId = response.razorpay_payment_id;
    if (paymentId) {
      if (this.handledPaymentIds.has(paymentId)) return;
      this.handledPaymentIds.add(paymentId);
    }
    this.successSeen = true;

    const gatewayOrderId = this.state.session?.gatewayOrderId ?? response.razorpay_order_id;
    this.setState({ phase: "verifying_payment", message: "Verifying your payment securely…", canRetry: false });

    let verified: boolean | undefined;
    try {
      const outcome = await this.deps.verifyPayment({
        gatewayOrderId,
        gatewayPaymentId: paymentId,
        razorpaySignature: response.razorpay_signature,
      });
      verified = outcome.verified === true;
    } catch {
      // Network interruption during verification: polling authoritative
      // status may still confirm settlement; never show false success here.
      verified = undefined;
    }
    if (this.disposed) return;

    if (verified === false) {
      this.setState({
        phase: "error",
        message: "We could not verify that payment. Please check your payment status before paying again.",
        canRetry: false,
        canRefresh: true,
      });
      return;
    }

    this.setState({
      phase: "awaiting_settlement",
      message: "Checking payment and enrollment status…",
      canRetry: false,
      canRefresh: true,
    });
    await this.pollUntilSettled(gatewayOrderId);
  }

  private applyStatus(snapshot: PaymentStatusSnapshot): void {
    // A failed attempt may precede a delayed capture on this same order.
    const display = this.successSeen && ["payment_failed", "order_expired"].includes(snapshot.displayStatus)
      ? "reconciliation_required" : snapshot.displayStatus;
    if (display === "enrolled") {
      this.setState({
        phase: "enrolled",
        status: snapshot,
        message: "Payment confirmed. Your enrollment is now active.",
        canRetry: false,
        canRefresh: false,
      });
    } else if (display === "reconciliation_required") {
      this.setState({
        phase: "reconciliation_required",
        status: snapshot,
        message:
          "Your payment needs a manual review before access is enabled. Please contact support and do not pay again.",
        canRetry: false,
        canRefresh: true,
      });
    } else if (display === "payment_failed") {
      this.setState({
        phase: "payment_failed",
        status: snapshot,
        message: "Your payment could not be completed. Please try again.",
        canRetry: true,
        canRefresh: true,
      });
    } else if (display === "order_expired") {
      this.setState({
        phase: "order_expired",
        status: snapshot,
        message: "This payment order has expired. Please start a new payment.",
        canRetry: true,
        canRefresh: false,
      });
    } else if (display === "order_refunded") {
      this.setState({
        phase: "order_refunded",
        status: snapshot,
        message: "This payment was refunded. Please contact support before paying again.",
        canRetry: false,
        canRefresh: true,
      });
    } else {
      this.setState({
        phase: "awaiting_settlement",
        status: snapshot,
        message: "Checking payment and enrollment status…",
        canRetry: false,
        canRefresh: true,
      });
    }
  }

  private async pollUntilSettled(gatewayOrderId: string): Promise<void> {
    const generation = ++this.pollGeneration;
    const intervalMs = this.deps.pollIntervalMs ?? 2_000;
    const deadlineMs = this.deps.pollDeadlineMs ?? 30_000;
    const maxAttempts =
      this.deps.pollMaxAttempts ?? Math.max(1, Math.ceil(deadlineMs / Math.max(1, intervalMs)));
    const startedAt = this.now();
    let attempts = 0;

    while (!this.disposed && generation === this.pollGeneration) {
      attempts += 1;
      let snapshot: PaymentStatusSnapshot | null = null;
      try {
        snapshot = await this.deps.fetchStatus(gatewayOrderId);
      } catch {
        snapshot = null; // transient; bounded below
      }
      if (this.disposed || generation !== this.pollGeneration) return;

      if (snapshot) {
        this.applyStatus(snapshot);
        if (isTerminalPaymentDisplayStatus(snapshot.displayStatus)) return;
      }

      const elapsed = this.now() - startedAt;
      if (attempts >= maxAttempts || elapsed >= deadlineMs) break;
      await this.sleep(Math.min(intervalMs, Math.max(0, deadlineMs - elapsed)));
    }

    if (this.disposed || generation !== this.pollGeneration) return;
    if (this.state.phase === "awaiting_settlement" || this.state.phase === "verifying_payment") {
      this.setState({
        phase: "verification_delayed",
        message:
          "Your payment confirmation is taking longer than usual. Please do not pay again — check your payment status or refresh in a few minutes.",
        canRetry: false,
        canRefresh: true,
      });
    }
  }

  /**
   * Safe retry: reconciles with authoritative status first so a pending or
   * completed payment is never charged twice. Reopens the same server order
   * when still payable; otherwise starts a fresh order.
   */
  async retry(): Promise<void> {
    if (this.disposed || this.state.busy || !this.state.canRetry) return;
    this.handle?.removeAllListeners?.();
    this.handle = null;
    const session = this.state.session;
    if (!session?.gatewayOrderId) {
      await this.start();
      return;
    }

    this.setState({ phase: "creating_order", canRetry: false, canRefresh: false });
    let snapshot: PaymentStatusSnapshot;
    try {
      snapshot = await this.deps.fetchStatus(session.gatewayOrderId);
    } catch {
      if (this.disposed) return;
      this.setState({
        phase: "error",
        message: "We could not check your payment status. Please try again.",
        canRetry: true,
        canRefresh: true,
      });
      return;
    }
    if (this.disposed) return;
    this.applyStatus(snapshot);

    switch (snapshot.displayStatus) {
      case "enrolled":
      case "reconciliation_required":
      case "order_refunded":
        return;
      case "order_created":
        // Revalidate pricing, eligibility and ownership through the same key.
        this.state = { ...this.state, session: null };
        await this.doStart();
        return;
      case "verification_pending":
        this.setState({ phase: "awaiting_settlement", canRetry: false, canRefresh: true });
        await this.pollUntilSettled(session.gatewayOrderId);
        return;
      case "payment_failed":
      case "order_expired":
        this.state = { ...this.state, session: null };
        await this.start();
        return;
      default:
        return;
    }
  }

  /** Single manual status refresh (no new payment is initiated). */
  async refreshStatus(): Promise<PaymentStatusSnapshot | null> {
    const gatewayOrderId = this.state.session?.gatewayOrderId;
    if (this.disposed || this.state.busy || !this.state.canRefresh || !gatewayOrderId) return this.state.status;
    const previous = this.getState();
    this.setState({ phase: "awaiting_settlement", canRetry: false });
    try {
      const snapshot = await this.deps.fetchStatus(gatewayOrderId);
      if (this.disposed) return snapshot;
      if (previous.canRetry && snapshot.displayStatus === "order_created") {
        this.setState(previous);
        return snapshot;
      }
      this.applyStatus(snapshot);
      if (!isTerminalPaymentDisplayStatus(snapshot.displayStatus)) {
        this.setState({ phase: "verification_delayed", message: "Confirmation is pending. Please check again later and do not pay again." });
      }
      return snapshot;
    } catch {
      if (this.disposed) return null;
      this.setState({
        phase: this.state.phase === "awaiting_settlement" ? "verification_delayed" : this.state.phase,
        message:
          this.state.phase === "awaiting_settlement"
            ? "Your payment confirmation is taking longer than usual. Please do not pay again — check your payment status or refresh in a few minutes."
            : "We could not check your payment status. Please try again.",
        canRefresh: true,
      });
      return null;
    }
  }

  /** Resumes tracking after a page refresh with a known gateway order. */
  async resume(gatewayOrderId: string, callbackSeen = false): Promise<void> {
    if (this.disposed || !gatewayOrderId) return;
    this.setState({ phase: "awaiting_settlement", message: "Checking payment status…" });
    this.successSeen = callbackSeen;
    if (!this.state.session) {
      this.state = { ...this.state, session: { gatewayOrderId } };
    }
    let snapshot: PaymentStatusSnapshot;
    try {
      snapshot = await this.deps.fetchStatus(gatewayOrderId);
    } catch {
      if (this.disposed) return;
      this.setState({
        phase: "verification_delayed",
        message:
          "Your payment confirmation is taking longer than usual. Please do not pay again — check your payment status or refresh in a few minutes.",
        canRetry: false,
        canRefresh: true,
      });
      return;
    }
    if (this.disposed) return;
    this.applyStatus(snapshot);
    if (!isTerminalPaymentDisplayStatus(snapshot.displayStatus)) {
      this.setState({ phase: "awaiting_settlement", canRetry: false, canRefresh: true });
      await this.pollUntilSettled(gatewayOrderId);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.pollGeneration += 1;
    try {
      this.handle?.removeAllListeners?.();
    } catch {
      // ignore
    }
    this.handle = null;
  }
}
