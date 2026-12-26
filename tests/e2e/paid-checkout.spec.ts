import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { readdirSync } from "node:fs";

// Exercise the actual React checkout in an isolated page, with no external requests.
const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(), loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { PaidCourseCheckout } from "./src/modules/payments/components/PaidCourseCheckout";
      createRoot(document.querySelector("#checkout")).render(
        <PaidCourseCheckout courseId="course" courseTitle="Applied Mathematics" pricePaise={129950} />
      );`,
  },
  bundle: true, write: false, jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`mock checkout and settlement at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 620 });
    const keys: string[] = [];
    let settled = false;
    let checks = 0;
    let verifies = 0;
    const order = { gatewayOrderId: "order_Synthetic123", courseId: "course", amountPaise: 129950,
      keyId: "rzp_test_synthetic", currency: "INR", courseTitle: "Applied Mathematics" };
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.href === "https://checkout.razorpay.com/v1/checkout.js") {
        return route.fulfill({ contentType: "application/javascript", body: `
          window.Razorpay = class {
            constructor(o) { this.o = o }
            on(event, cb) { if (event === 'payment.failed') this.fail = cb }
            open() {
              const o = this.o;
              if (o.order_id !== "order_Synthetic123" || o.amount !== 129950 || o.currency !== "INR"
                || o.name !== "Nexorium Ed Tech" || o.description !== "Applied Mathematics") throw Error();
              const dialog = document.createElement('dialog');
              dialog.style.cssText = 'margin:auto;padding:20px;border:1px solid #ccc;border-radius:12px';
              dialog.innerHTML = '<strong>Mock checkout Â· â‚¹1,299.50</strong><br>';
              for (const [name, cb] of Object.entries({
                Cancel: o.modal.ondismiss, Fail: this.fail,
                Complete: () => {
                  const response = {razorpay_order_id:o.order_id,razorpay_payment_id:"pay_Synthetic123",razorpay_signature:"a".repeat(64)};
                  o.handler(response); o.handler(response); o.modal.ondismiss();
                }
              })) {
                const b = document.createElement('button');
                b.textContent = name; b.style.padding = '8px';
                b.onclick = () => { dialog.remove(); cb() };
                dialog.append(b);
              }
              document.body.append(dialog); dialog.showModal();
            }
          }` });
      }
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();
      if (url.pathname === "/fixture") return route.fulfill({ contentType: "text/html", body:
        '<meta charset="utf-8"><main class="p-6 max-w-xl mx-auto"><p>Mock checkout Â· Applied Mathematics</p><br><div id="checkout"></div></main>' });
      if (url.pathname.endsWith("/orders")) {
        keys.push(route.request().postDataJSON().idempotencyKey);
        if (keys.length === 1) return route.abort();
        return route.fulfill({ json: { success: true, data: order } });
      }
      if (url.pathname.endsWith("/verify")) {
        verifies++;
        if (width === 360) return route.abort();
        return route.fulfill({ json: { success: true, data: { verified: true } } });
      }
      if (url.pathname.endsWith("/status")) {
        checks++;
        return route.fulfill({ json: { success: true, data: { ...order,
          displayStatus: settled ? "enrolled" : "order_created", enrolled: settled } } });
      }
      return route.abort();
    });
    const mount = async () => {
      for (const file of readdirSync(".next/static/chunks").filter(f => f.endsWith(".css"))) {
        await page.addStyleTag({ path: ".next/static/chunks/" + file });
      }
      await page.evaluate(bundle);
    };
    const shot = async (state: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `docs/remediation/phase-1/evidence/P1-T02/mock-${width}-${state}.png` });
    };
    await page.goto("/fixture");
    await mount();
    const button = page.getByTestId("paid-enroll-button");
    await expect(button).toContainText("1,299.50");
    await shot("idle");
    await button.evaluate(b => { (b as HTMLElement).click(); (b as HTMLElement).click(); });
    await expect(button).toHaveText("Retry payment");
    expect(keys).toHaveLength(1);
    await button.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(button).toBeDisabled();
    await shot("open");
    await page.getByText("Cancel", { exact: true }).click();
    await expect(page.getByRole("status")).toContainText("closed");
    await shot("cancel");
    await button.click();
    await page.getByText("Fail", { exact: true }).click();
    await expect(page.getByRole("status")).toContainText("could not be completed");
    await shot("failed");
    await button.click();
    await page.getByText("Complete", { exact: true }).click();
    await expect.poll(() => checks).toBeGreaterThanOrEqual(3);
    expect(verifies).toBe(1);
    expect(keys[0]).toBe(keys[1]);
    await expect(button).toBeDisabled();
    await shot("pending");
    await page.reload();
    await mount();
    await expect(button).toBeDisabled();
    await expect(page.getByTestId("go-to-my-learning")).toHaveCount(0);
    settled = true;
    await expect(page.getByTestId("go-to-my-learning")).toBeVisible({ timeout: 8000 });
    expect(keys).toHaveLength(4);
    await shot("enrolled");
  });
}
