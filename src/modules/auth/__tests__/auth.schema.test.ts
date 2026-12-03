import { describe, expect, it } from "vitest";
import {
  indianMobileSchema,
  loginSchema,
  registerSchema,
  strongPasswordSchema,
} from "@/modules/auth/schemas/auth.schema";

describe("auth.schema", () => {
  it("normalizes valid 10-digit Indian mobile numbers to +91 format", () => {
    expect(indianMobileSchema.parse("9876543210")).toBe("+919876543210");
    expect(indianMobileSchema.parse("+91 9876543210")).toBe("+919876543210");
    expect(indianMobileSchema.parse("+91-8123456789")).toBe("+918123456789");
  });

  it("rejects invalid Indian mobile numbers", () => {
    expect(() => indianMobileSchema.parse("1234567890")).toThrow();
    expect(() => indianMobileSchema.parse("98765")).toThrow();
  });

  it("enforces strong password policy", () => {
    expect(strongPasswordSchema.safeParse("Weak123").success).toBe(false);
    expect(strongPasswordSchema.safeParse("weakpass1!").success).toBe(false);
    expect(strongPasswordSchema.safeParse("StrongPass1!").success).toBe(true);
  });

  it("rejects unknown injected fields like role on registerSchema", () => {
    const result = registerSchema.safeParse({
      fullName: "Aarav Sharma",
      email: "aarav@college.edu.in",
      mobile: "9876543210",
      password: "StrongPass1!",
      role: "super_admin",
    });

    expect(result.success).toBe(false);
  });

  it("lowercases and trims email on loginSchema", () => {
    const parsed = loginSchema.parse({
      email: "  Student@College.EDU.IN ",
      password: "Password1!",
    });
    expect(parsed.email).toBe("student@college.edu.in");
  });
});
