import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CheckoutController,
  SingleFlight,
  buildRazorpayCheckoutOptions,
  formatINR,
  loadRazorpayCheckoutScript,
  resetRazorpayCheckoutScriptCacheForTest,
  resolveCheckoutKeyId,
  type CheckoutControllerState,
  type CheckoutScriptDocumentLike,
  type CheckoutScriptElementLike,
  type RazorpayCheckoutOptions,
  type RazorpayInstanceLike,
} from "@/modules/payments/lib/razorpay-checkout";
import type {
  CreatePaymentOrderSession,
  PaymentStatusSnapshot,
} from "@/modules/payments/types/payments.types";

// ---------------------------------------------------------------------------
// Fixtures / fakes
// ---------------------------------------------------------------------------

function makeSession(
  overrides: Partial<CreatePaymentOrderSession> = {}
): CreatePaymentOrderSession {
  return {
    id: "ord-db-1",
    studentId: "student-1",
    courseId: "11111111-1111-4111-8111-111111111111",
    amountPaise: 199900,
    currency: "INR",
    idempotencyKey: "idem-key-12345678",
    gatewayOrderId: "order_rzp_123",
    status: "created",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    keyId: "rzp_test_key123",
    courseTitle: "System Design Basics",
    prefill: { name: "Aarav Sharma", email: "student@nexorium.in", contact: "+919876543210" },
    ...overrides,
  };
}

function makeSnapshot(
  overrides: Partial<PaymentStatusSnapshot> = {}
): PaymentStatusSnapshot {
  return {
    orderId: "ord-db-1",
    gatewayOrderId: "order_rzp_123",
    courseId: "11111111-1111-4111-8111-111111111111",
    amountPaise: 199900,
    currency: "INR",
    orderStatus: "created",
    displayStatus: "order_created",
    enrolled: false,
    enrollmentStatus: null,
    canRetry: true,
    checkedAt: new Date().toISOString(),
    ...overrides,
  };
}

class MockCheckoutHandle implements RazorpayInstanceLike {
  opened = false;
  listenersRemoved = false;
  private readonly listeners = new Map<string, (response: never) => void>();

  constructor(public readonly options: RazorpayCheckoutOptions) {}

  open(): void {
    this.opened = true;
  }

  on(event: string, callback: (response: never) => void): void {
    this.listeners.set(event, callback);
  }

  removeAllListeners(): void {
    this.listenersRemoved = true;
    this.listeners.clear();
  }

  emitFailure(): void {
    this.listeners.get("payment.failed")?.({ error: { description: "card declined" } } as never);
  }

  emitSuccess(paymentId = "pay_123"): void {
    this.options.handler({
      razorpay_payment_id: paymentId,
      razorpay_order_id: this.options.order_id,
      razorpay_signature: "a".repeat(64),
    });
  }

  emitDismiss(): void {
    this.options.modal.ondismiss?.();
  }
}

interface ControllerHarness {
  controller: CheckoutController;
  states: CheckoutControllerState[];
  handle: MockCheckoutHandle;
  createOrderSpy: ReturnType<typeof vi.fn>;
  loadScriptSpy: ReturnType<typeof vi.fn>;
  verifySpy: ReturnType<typeof vi.fn>;
  fetchStatusSpy: ReturnType<typeof vi.fn>;
}

function makeController(options?: {
  session?: CreatePaymentOrderSession;
  verifyImpl?: () => Promise<{ verified: boolean }>;
  statusImpl?: (gatewayOrderId: string, call: number) => Promise<PaymentStatusSnapshot>;
  resolveKeyId?: () => string | null;
  loadScriptImpl?: () => Promise<void>;
  pollMaxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
}): ControllerHarness {
  const states: CheckoutControllerState[] = [];
  let handle: MockCheckoutHandle | null = null;

  const createOrderSpy = vi.fn(async () => options?.session ?? makeSession());
  const loadScriptSpy = vi.fn(async () => {
    if (options?.loadScriptImpl) await options.loadScriptImpl();
  });
  const verifySpy = vi.fn(
    options?.verifyImpl ??
      (async () => ({ verified: true as const }))
  );
  let statusCall = 0;
  const fetchStatusSpy = vi.fn(async (gatewayOrderId: string) => {
    statusCall += 1;
    if (options?.statusImpl) return options.statusImpl(gatewayOrderId, statusCall);
    return makeSnapshot({ orderStatus: "paid", displayStatus: "enrolled", enrolled: true, enrollmentStatus: "active", canRetry: false });
  });

  const controller = new CheckoutController({
    createOrder: createOrderSpy,
    loadScript: loadScriptSpy,
    createCheckout: (checkoutOptions) => {
      handle = new MockCheckoutHandle(checkoutOptions);
      return handle;
    },
    verifyPayment: verifySpy,
    fetchStatus: fetchStatusSpy,
    resolveKeyId: options?.resolveKeyId ?? ((s) => s.keyId ?? "rzp_test_key123"),
    pollIntervalMs: 1_000,
    pollDeadlineMs: 30_000,
    pollMaxAttempts: options?.pollMaxAttempts ?? 30,
    sleep: options?.sleep ?? (async () => {}),
    onStateChange: (state) => states.push(state),
  });

  return {
    controller,
    states,
    get handle() {
      return handle as MockCheckoutHandle;
    },
    createOrderSpy,
    loadScriptSpy,
    verifySpy,
    fetchStatusSpy,
  } as ControllerHarness;
}

async function flush(times = 8): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// Fake document for script loader tests.
class FakeScriptElement implements CheckoutScriptElementLike {
  id?: string;
  src?: string;
  async?: boolean;
  onload: (() => void) | null = null;
  onerror: ((event?: unknown) => void) | null = null;
  removed = false;
  addEventListener(): void {}
  remove(): void {
    this.removed = true;
  }
}

function makeFakeDocument(mode: "load" | "error" | "hang") {
  const created: FakeScriptElement[] = [];
  const doc: CheckoutScriptDocumentLike = {
    getElementById: () => null,
    querySelector: () => null,
    createElement: () => {
      const el = new FakeScriptElement();
      created.push(el);
      return el;
    },
    head: {
      appendChild: (child) => {
        const el = child as FakeScriptElement;
        if (mode === "load") queueMicrotask(() => el.onload?.());
        if (mode === "error") queueMicrotask(() => el.onerror?.(new Error("network")));
      },
    },
  };
  return { doc, created };
}

// ---------------------------------------------------------------------------
// Script loader (TC-008..TC-011, SSR safety)
// ---------------------------------------------------------------------------

describe("loadRazorpayCheckoutScript", () => {
  beforeEach(() => resetRazorpayCheckoutScriptCacheForTest());
  afterEach(() => {
    resetRazorpayCheckoutScriptCacheForTest();
    vi.useRealTimers();
  });

  it("TC-008: loads the official checkout script successfully", async () => {
    const { doc, created } = makeFakeDocument("load");
    await loadRazorpayCheckoutScript({ doc, hasCheckoutGlobal: () => false });
    expect(created).toHaveLength(1);
    expect(created[0]?.src).toBe("https://checkout.razorpay.com/v1/checkout.js");
    expect(created[0]?.id).toBeTruthy();
  });

  it("TC-011: simultaneous loads share one injection and duplicate calls are deduplicated", async () => {
    const { doc, created } = makeFakeDocument("load");
    const first = loadRazorpayCheckoutScript({ doc, hasCheckoutGlobal: () => false });
    const second = loadRazorpayCheckoutScript({ doc, hasCheckoutGlobal: () => false });
    expect(second).toBe(first);
    await first;
    const third = loadRazorpayCheckoutScript({ doc, hasCheckoutGlobal: () => true });
    await third;
    expect(created).toHaveLength(1);
  });

  it("TC-009: script loading failure rejects and a later retry can succeed", async () => {
    const failing = makeFakeDocument("error");
    await expect(
      loadRazorpayCheckoutScript({ doc: failing.doc, hasCheckoutGlobal: () => false })
    ).rejects.toThrow(/failed to load/i);
    expect(failing.created[0]?.removed).toBe(true);

    const succeeding = makeFakeDocument("load");
    await loadRazorpayCheckoutScript({ doc: succeeding.doc, hasCheckoutGlobal: () => false });
    expect(succeeding.created).toHaveLength(1);
  });

  it("TC-010: script loading timeout rejects and cleans up the element", async () => {
    vi.useFakeTimers();
    const { doc, created } = makeFakeDocument("hang");
    const promise = loadRazorpayCheckoutScript({
      doc,
      hasCheckoutGlobal: () => false,
      timeoutMs: 5_000,
    });
    const expectation = expect(promise).rejects.toThrow(/timed out/i);
    vi.advanceTimersByTime(5_000);
    await expectation;
    expect(created[0]?.removed).toBe(true);
  });

  it("rejects instead of throwing when document is unavailable (SSR)", async () => {
    await expect(loadRazorpayCheckoutScript()).rejects.toThrow(/browser/i);
  });
});

// ---------------------------------------------------------------------------
// Pure helpers (TC-013, TC-014, TC-028)
// ---------------------------------------------------------------------------

describe("checkout option helpers", () => {
  it("TC-013/TC-014: builds documented options with server order, amount and currency", () => {
    const onSuccess = vi.fn();
    const options = buildRazorpayCheckoutOptions({
      keyId: "rzp_test_key123",
      amountPaise: 199900,
      currency: "INR",
      gatewayOrderId: "order_rzp_123",
      description: "System Design Basics",
      prefill: { name: " Aarav ", email: "", contact: "+919876543210" },
      onSuccess,
    });

    expect(options).toMatchObject({
      key: "rzp_test_key123",
      amount: 199900,
      currency: "INR",
      name: "Nexorium Ed Tech",
      description: "System Design Basics",
      order_id: "order_rzp_123",
      theme: { color: "#0f766e" },
      modal: { escape: true, backdropclose: true },
    });
    expect(options.prefill).toEqual({ name: "Aarav", contact: "+919876543210" });
    expect(options.handler).toBe(onSuccess);
  });

  it("TC-028: missing public checkout key resolves to null (config missing)", () => {
    expect(resolveCheckoutKeyId("", undefined)).toBeNull();
    expect(resolveCheckoutKeyId("   ", "")).toBeNull();
    expect(resolveCheckoutKeyId(null, "rzp_test_pub")).toBe("rzp_test_pub");
    expect(resolveCheckoutKeyId("rzp_test_server", "rzp_test_pub")).toBe("rzp_test_server");
  });

  it("formats INR amounts with Indian grouping", () => {
    expect(formatINR(199900)).toBe("₹1,999");
    expect(formatINR(199950)).toBe("₹1,999.50");
    expect(formatINR(10000000)).toBe("₹1,00,000");
  });

  it("SingleFlight deduplicates concurrent calls and reruns after settlement", async () => {
    const flight = new SingleFlight();
    let executions = 0;
    const task = async () => {
      executions += 1;
      await flush(1);
      return executions;
    };
    const [a, b] = await Promise.all([flight.run("k", task), flight.run("k", task)]);
    expect(a).toBe(1);
    expect(b).toBe(1);
    expect(executions).toBe(1);
    await flight.run("k", task);
    expect(executions).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Checkout controller (TC-001, TC-006/007, TC-009, TC-012, TC-015,
// TC-019..TC-027, TC-029, TC-030, TC-033, TC-034)
// ---------------------------------------------------------------------------

describe("CheckoutController", () => {
  it("TC-001: eligible student opens checkout with server order details", async () => {
    const harness = makeController();
    await harness.controller.start();

    expect(harness.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(harness.handle.opened).toBe(true);
    expect(harness.handle.options).toMatchObject({
      key: "rzp_test_key123",
      amount: 199900,
      currency: "INR",
      order_id: "order_rzp_123",
      name: "Nexorium Ed Tech",
      description: "System Design Basics",
    });
    expect(harness.controller.getState().phase).toBe("checkout_open");
    harness.controller.dispose();
  });

  it("TC-012: multiple rapid start calls share one order creation and one checkout", async () => {
    const harness = makeController();
    const first = harness.controller.start();
    const second = harness.controller.start();
    const third = harness.controller.start();
    expect(second).toBe(first);
    await Promise.all([first, second, third]);

    expect(harness.createOrderSpy).toHaveBeenCalledTimes(1);
    expect(harness.handle.opened).toBe(true);
    harness.controller.dispose();
  });

  it("TC-006/TC-007: order creation failure surfaces a safe retryable error; retry succeeds", async () => {
    let attempts = 0;
    const harness = makeController();
    harness.createOrderSpy.mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("gateway down");
      return makeSession();
    });

    await harness.controller.start();
    expect(harness.controller.getState()).toMatchObject({
      phase: "error",
      canRetry: true,
    });
    expect(harness.controller.getState().message).not.toContain("gateway down");

    await harness.controller.retry();
    expect(harness.controller.getState().phase).toBe("checkout_open");
    harness.controller.dispose();
  });

  it("TC-009 (controller): script load failure is retryable after revalidating the order", async () => {
    let loads = 0;
    const harness = makeController({
      loadScriptImpl: async () => {
        loads += 1;
        if (loads === 1) throw new Error("network");
      },
      statusImpl: async () => makeSnapshot({ displayStatus: "order_created" }),
    });

    await harness.controller.start();
    expect(harness.controller.getState().phase).toBe("script_load_failed");

    await harness.controller.retry();
    expect(harness.controller.getState().phase).toBe("checkout_open");
    expect(harness.createOrderSpy).toHaveBeenCalledTimes(2);
    harness.controller.dispose();
  });

  it("TC-028 (controller): missing checkout key stops at config_missing without opening checkout", async () => {
    const harness = makeController({ resolveKeyId: () => null });
    await harness.controller.start();
    const state = harness.controller.getState();
    expect(state.phase).toBe("config_missing");
    expect(state.canRetry).toBe(false);
    expect(harness.handle).toBeFalsy();
    harness.controller.dispose();
  });

  it("TC-015: successful checkout callback verifies then confirms enrollment", async () => {
    const harness = makeController();
    await harness.controller.start();

    harness.handle.emitSuccess("pay_success_1");
    await flush();

    expect(harness.verifySpy).toHaveBeenCalledWith({
      gatewayOrderId: "order_rzp_123",
      gatewayPaymentId: "pay_success_1",
      razorpaySignature: "a".repeat(64),
    });
    expect(harness.controller.getState().phase).toBe("enrolled");
    harness.controller.dispose();
  });

  it("TC-027: duplicate success callbacks are deduplicated", async () => {
    const harness = makeController();
    await harness.controller.start();

    harness.handle.emitSuccess("pay_dup_1");
    harness.handle.emitSuccess("pay_dup_1");
    await flush();

    expect(harness.verifySpy).toHaveBeenCalledTimes(1);
    expect(harness.controller.getState().phase).toBe("enrolled");
    harness.controller.dispose();
  });

  it("TC-029: network interruption during verification still polls to authoritative confirmation", async () => {
    const harness = makeController({
      verifyImpl: async () => {
        throw new Error("network down");
      },
    });
    await harness.controller.start();
    harness.handle.emitSuccess("pay_network_1");
    await flush();

    expect(harness.controller.getState().phase).toBe("enrolled");
    harness.controller.dispose();
  });

  it("TC-019: payment failure event sets a safe failed state with retry", async () => {
    const harness = makeController();
    await harness.controller.start();
    harness.handle.emitFailure();
    await flush();

    const state = harness.controller.getState();
    expect(state.phase).toBe("payment_failed");
    expect(state.canRetry).toBe(true);
    expect(state.message).not.toContain("card declined");
    harness.controller.dispose();
  });

  it("TC-020: checkout dismissal before payment sets cancelled state", async () => {
    const harness = makeController();
    await harness.controller.start();
    harness.handle.emitDismiss();
    await flush();

    expect(harness.controller.getState()).toMatchObject({
      phase: "cancelled",
      canRetry: true,
    });
    harness.controller.dispose();
  });

  it("TC-021: safe retry after failure checks status and creates a fresh order when previous failed", async () => {
    const harness = makeController({
      statusImpl: async () =>
        makeSnapshot({ orderStatus: "failed", displayStatus: "payment_failed", canRetry: true }),
    });
    await harness.controller.start();
    harness.handle.emitFailure();
    await flush();

    await harness.controller.retry();
    expect(harness.createOrderSpy).toHaveBeenCalledTimes(2);
    expect(harness.handle.opened).toBe(true);
    expect(harness.controller.getState().phase).toBe("checkout_open");
    harness.controller.dispose();
  });

  it("TC-021b: retry reopens the same server order while it is still payable", async () => {
    const harness = makeController({
      statusImpl: async () =>
        makeSnapshot({ orderStatus: "created", displayStatus: "order_created", canRetry: true }),
    });
    await harness.controller.start();
    harness.handle.emitDismiss();
    await flush();

    await harness.controller.retry();
    expect(harness.createOrderSpy).toHaveBeenCalledTimes(2);
    expect(harness.controller.getState().phase).toBe("checkout_open");
    harness.controller.dispose();
  });

  it("TC-022: delayed webhook confirmation polls through pending states to enrolled", async () => {
    const sequence = [
      makeSnapshot({ displayStatus: "order_created" }),
      makeSnapshot({ displayStatus: "verification_pending", orderStatus: "created" }),
      makeSnapshot({
        orderStatus: "paid",
        displayStatus: "enrolled",
        enrolled: true,
        enrollmentStatus: "active",
        canRetry: false,
      }),
    ];
    const harness = makeController({
      statusImpl: async (_id, call) => sequence[Math.min(call - 1, sequence.length - 1)]!,
    });
    await harness.controller.start();
    harness.handle.emitSuccess("pay_delayed_1");
    await flush();

    expect(harness.fetchStatusSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(harness.controller.getState().phase).toBe("enrolled");
    harness.controller.dispose();
  });

  it("TC-023/TC-033: verification timeout never falsely enrolls and blocks re-payment", async () => {
    const harness = makeController({
      pollMaxAttempts: 3,
      statusImpl: async () => makeSnapshot({ displayStatus: "order_created" }),
    });
    await harness.controller.start();
    harness.handle.emitSuccess("pay_pending_1");
    await flush();

    const state = harness.controller.getState();
    expect(state.phase).toBe("verification_delayed");
    expect(state.canRetry).toBe(false);
    expect(state.canRefresh).toBe(true);
    harness.controller.dispose();
  });

  it("TC-024: manual status refresh recovers from delayed confirmation", async () => {
    let enrolledNow = false;
    const harness = makeController({
      pollMaxAttempts: 2,
      statusImpl: async () =>
        enrolledNow
          ? makeSnapshot({ orderStatus: "paid", displayStatus: "enrolled", enrolled: true, enrollmentStatus: "active", canRetry: false })
          : makeSnapshot({ displayStatus: "order_created" }),
    });
    await harness.controller.start();
    harness.handle.emitSuccess("pay_manual_1");
    await flush();
    expect(harness.controller.getState().phase).toBe("verification_delayed");

    enrolledNow = true;
    await harness.controller.refreshStatus();
    expect(harness.controller.getState().phase).toBe("enrolled");
    harness.controller.dispose();
  });

  it("TC-026: page refresh resume tracks a pending gateway order to enrollment", async () => {
    const harness = makeController({
      statusImpl: async (_id, call) =>
        call === 1
          ? makeSnapshot({ displayStatus: "verification_pending", orderStatus: "created" })
          : makeSnapshot({ orderStatus: "paid", displayStatus: "enrolled", enrolled: true, enrollmentStatus: "completed", canRetry: false }),
    });

    await harness.controller.resume("order_rzp_123");
    expect(harness.controller.getState().phase).toBe("enrolled");
    expect(harness.controller.getState().status?.enrollmentStatus).toBe("completed");
    harness.controller.dispose();
  });

  it("TC-030: disposing the controller stops polling immediately", async () => {
    let releaseSleep: () => void = () => {};
    const harness = makeController({
      pollMaxAttempts: 50,
      statusImpl: async () => makeSnapshot({ displayStatus: "order_created" }),
      sleep: () =>
        new Promise<void>((resolve) => {
          releaseSleep = resolve;
        }),
    });
    await harness.controller.start();
    harness.handle.emitSuccess("pay_cleanup_1");
    await flush(4);

    const callsBeforeDispose = harness.fetchStatusSpy.mock.calls.length;
    expect(callsBeforeDispose).toBeGreaterThanOrEqual(1);

    harness.controller.dispose();
    releaseSleep();
    await flush(4);
    expect(harness.fetchStatusSpy.mock.calls.length).toBe(callsBeforeDispose);
  });

  it("TC-034: reconciliation-required status is surfaced without offering re-payment", async () => {
    const harness = makeController({
      statusImpl: async () =>
        makeSnapshot({
          orderStatus: "paid",
          displayStatus: "reconciliation_required",
          enrolled: false,
          canRetry: false,
        }),
    });
    await harness.controller.start();
    harness.handle.emitSuccess("pay_recon_1");
    await flush();

    const state = harness.controller.getState();
    expect(state.phase).toBe("reconciliation_required");
    expect(state.canRetry).toBe(false);
    expect(state.canRefresh).toBe(true);
    harness.controller.dispose();
  });

  it("TC-031: expired order status offers a fresh start instead of reopening the dead order", async () => {
    const harness = makeController({
      statusImpl: async () =>
        makeSnapshot({ orderStatus: "expired", displayStatus: "order_expired", canRetry: true }),
    });
    await harness.controller.start();
    harness.handle.emitDismiss();
    await flush();

    await harness.controller.retry();
    expect(harness.createOrderSpy).toHaveBeenCalledTimes(2);
    expect(harness.controller.getState().phase).toBe("checkout_open");
    harness.controller.dispose();
  });
});

it("keeps a contradictory late failure under review across reload", async () => {
  const harness = makeController({
    statusImpl: async () => makeSnapshot({ displayStatus: "payment_failed", orderStatus: "failed" }),
  });
  await harness.controller.resume("order_rzp_123", true);
  await harness.controller.retry();
  expect(harness.controller.getState().phase).toBe("reconciliation_required");
  expect(harness.createOrderSpy).not.toHaveBeenCalled();
});

it("prevents re-opening an active modal and retry after invalid verification", async () => {
  const harness = makeController({ verifyImpl: async () => ({ verified: false }) });
  await harness.controller.start();
  await harness.controller.start();
  harness.handle.emitSuccess("pay_invalid");
  await flush();
  await harness.controller.retry();
  expect(harness.controller.getState().canRetry).toBe(false);
  expect(harness.loadScriptSpy).toHaveBeenCalledTimes(1);
});
