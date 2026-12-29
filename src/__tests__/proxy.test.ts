import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import type { CookieOptions } from "@supabase/ssr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { APP_ROLES } from "@/modules/auth/types/auth.types";

const { createServerClientMock } = vi.hoisted(() => ({
  createServerClientMock: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

import { proxy, config } from "../proxy";

const SYNTHETIC_URL = "https://synthetic-project.supabase.co";
const SYNTHETIC_ANON_KEY = "synthetic-anon-key";
const BASE_URL = "http://localhost:3000";

const ENV_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const ORIGINAL_ENV: Record<(typeof ENV_KEYS)[number], string | undefined> = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
};

interface SupabaseCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

interface SupabaseCookieMethods {
  getAll(): { name: string; value: string }[];
  setAll(cookies: SupabaseCookie[]): void;
}

interface SupabaseServerClientOptions {
  cookies: SupabaseCookieMethods;
}

interface AuthUser {
  id: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
}

interface GetUserResult {
  data: { user: AuthUser | null };
  error?: unknown;
}

type AuthHandler = (
  options: SupabaseServerClientOptions
) => Promise<GetUserResult> | GetUserResult;

function mockSupabase(handler: AuthHandler) {
  createServerClientMock.mockImplementation(
    (_url: string, _key: string, options: SupabaseServerClientOptions) => ({
      auth: {
        getUser: async () => handler(options),
      },
    })
  );
}

function makeRequest(pathname: string, cookie?: string): NextRequest {
  const headers = new Headers();
  if (cookie) {
    headers.set("cookie", cookie);
  }
  return new NextRequest(new URL(pathname, BASE_URL), { headers });
}

function expectNextResponse(response: Response): void {
  expect(response.status).toBe(200);
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("x-middleware-next")).toBe("1");
}

function expectRedirect(response: Response, expectedLocation: string): void {
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe(expectedLocation);
  expect(response.headers.get("x-middleware-next")).toBeNull();
}

beforeEach(() => {
  createServerClientMock.mockReset();
  process.env.NEXT_PUBLIC_SUPABASE_URL = SYNTHETIC_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = SYNTHETIC_ANON_KEY;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const original = ORIGINAL_ENV[key];
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }
  vi.restoreAllMocks();
});

describe("proxy authentication behavior", () => {
  describe("anonymous users", () => {
    it("allows anonymous access to public routes and auth pages", async () => {
      mockSupabase(() => ({ data: { user: null } }));
      const publicPaths = [
        "/",
        "/login",
        "/register",
        "/forgot-password",
        "/reset-password",
        "/courses",
        "/colleges",
        "/careers",
      ];

      for (const pathname of publicPaths) {
        const response = await proxy(makeRequest(pathname));
        expectNextResponse(response);
      }
    });

    it("redirects anonymous /dashboard requests to login with the encoded next destination", async () => {
      mockSupabase(() => ({ data: { user: null } }));
      const response = await proxy(makeRequest("/dashboard"));
      expectRedirect(response, `${BASE_URL}/login?next=%2Fdashboard`);
    });

    it("redirects anonymous nested dashboard routes preserving the nested destination", async () => {
      mockSupabase(() => ({ data: { user: null } }));
      const nestedPaths = [
        "/dashboard/profile",
        "/dashboard/courses",
        "/dashboard/admin/verifications",
        "/dashboard/analytics",
        "/dashboard/onboarding",
      ];

      for (const pathname of nestedPaths) {
        const response = await proxy(makeRequest(pathname));
        expectRedirect(
          response,
          `${BASE_URL}/login?next=${encodeURIComponent(pathname)}`
        );
      }
    });

    it("preserves the legacy startsWith boundary for similarly named dashboard prefixes", async () => {
      mockSupabase(() => ({ data: { user: null } }));
      const response = await proxy(makeRequest("/dashboard-preview"));
      expectRedirect(response, `${BASE_URL}/login?next=%2Fdashboard-preview`);
    });

    it("forwards API routes without login redirects so route-level API auth guards remain authoritative", async () => {
      mockSupabase(() => ({ data: { user: null } }));
      for (const pathname of ["/api/v1/health", "/api/v1/students/me"]) {
        const response = await proxy(makeRequest(pathname));
        expectNextResponse(response);
      }
    });
  });

  describe("authenticated users", () => {
    it("allows authenticated access to dashboard and nested dashboard routes", async () => {
      mockSupabase(() => ({ data: { user: { id: "user-1" } } }));
      const dashboardPaths = [
        "/dashboard",
        "/dashboard/profile",
        "/dashboard/courses",
        "/dashboard/admin/verifications",
      ];

      for (const pathname of dashboardPaths) {
        const response = await proxy(makeRequest(pathname));
        expectNextResponse(response);
      }
    });

    it("redirects authenticated users from login, register, and forgot-password to dashboard", async () => {
      mockSupabase(() => ({ data: { user: { id: "user-1" } } }));
      for (const pathname of ["/login", "/register", "/forgot-password"]) {
        const response = await proxy(makeRequest(pathname));
        expectRedirect(response, `${BASE_URL}/dashboard`);
      }
    });

    it("allows authenticated users to public routes and reset-password", async () => {
      mockSupabase(() => ({ data: { user: { id: "user-1" } } }));
      for (const pathname of ["/", "/courses", "/colleges", "/careers", "/reset-password"]) {
        const response = await proxy(makeRequest(pathname));
        expectNextResponse(response);
      }
    });

    it("preserves the legacy startsWith boundary for similarly named auth prefixes", async () => {
      mockSupabase(() => ({ data: { user: { id: "user-1" } } }));
      const response = await proxy(makeRequest("/login-help"));
      expectRedirect(response, `${BASE_URL}/dashboard`);
    });

    it("applies no-store cache headers to protected dashboard responses without altering public routes (DEF-016)", async () => {
      mockSupabase(() => ({ data: { user: { id: "user-1" } } }));
      for (const pathname of ["/dashboard", "/dashboard/analytics", "/dashboard/admin/users"]) {
        const response = await proxy(makeRequest(pathname));
        expectNextResponse(response);
        expect(response.headers.get("cache-control")).toBe(
          "private, no-store, no-cache, must-revalidate"
        );
        expect(response.headers.get("pragma")).toBe("no-cache");
        expect(response.headers.get("expires")).toBe("0");
      }

      const publicResponse = await proxy(makeRequest("/courses"));
      expectNextResponse(publicResponse);
      expect(publicResponse.headers.get("cache-control")).toBeNull();

      mockSupabase(() => ({ data: { user: null } }));
      const redirectResponse = await proxy(makeRequest("/dashboard/analytics"));
      expectRedirect(redirectResponse, `${BASE_URL}/login?next=%2Fdashboard%2Fanalytics`);
      expect(redirectResponse.headers.get("cache-control")).toBe(
        "private, no-store, no-cache, must-revalidate"
      );
    });

    it("applies the same session-aware routing to all supported app roles without performing role authorization in Proxy", async () => {
      for (const role of APP_ROLES) {
        mockSupabase(() => ({
          data: {
            user: {
              id: `synthetic-${role}`,
              email: `${role}@synthetic.nexorium.in`,
              app_metadata: { role },
            },
          },
        }));

        expectNextResponse(await proxy(makeRequest("/dashboard")));
        expectNextResponse(await proxy(makeRequest("/dashboard/admin/users")));
        expectRedirect(await proxy(makeRequest("/login")), `${BASE_URL}/dashboard`);
      }
    });
  });

  describe("environment handling", () => {
    it.each([
      {
        name: "missing Supabase URL",
        url: undefined,
        key: SYNTHETIC_ANON_KEY,
      },
      {
        name: "missing anonymous key",
        url: SYNTHETIC_URL,
        key: undefined,
      },
      {
        name: "missing both Supabase values",
        url: undefined,
        key: undefined,
      },
      {
        name: "empty Supabase URL",
        url: "",
        key: SYNTHETIC_ANON_KEY,
      },
      {
        name: "empty anonymous key",
        url: SYNTHETIC_URL,
        key: "",
      },
      {
        name: "empty both Supabase values",
        url: "",
        key: "",
      },
    ])("returns NextResponse.next without Supabase calls when $name", async ({ url, key }) => {
      if (url === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      } else {
        process.env.NEXT_PUBLIC_SUPABASE_URL = url;
      }
      if (key === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      } else {
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = key;
      }

      for (const pathname of ["/", "/dashboard", "/login"]) {
        const response = await proxy(makeRequest(pathname));
        expectNextResponse(response);
      }
      expect(createServerClientMock).not.toHaveBeenCalled();
    });

    it("initializes Supabase with the configured public env values and validates via auth.getUser only", async () => {
      const getUser = vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } });
      const getSession = vi.fn();
      createServerClientMock.mockReturnValue({
        auth: { getUser, getSession },
      });

      const response = await proxy(makeRequest("/courses"));
      expectNextResponse(response);

      expect(createServerClientMock).toHaveBeenCalledTimes(1);
      const [url, anonKey, options] = createServerClientMock.mock.calls[0] as [
        string,
        string,
        SupabaseServerClientOptions,
      ];
      expect(url).toBe(SYNTHETIC_URL);
      expect(anonKey).toBe(SYNTHETIC_ANON_KEY);
      expect(typeof options.cookies.getAll).toBe("function");
      expect(typeof options.cookies.setAll).toBe("function");
      expect(getUser).toHaveBeenCalledTimes(1);
      expect(getSession).not.toHaveBeenCalled();
    });
  });

  describe("error handling", () => {
    it("treats an expired session as unauthenticated and redirects protected routes", async () => {
      mockSupabase(() => ({
        data: { user: null },
        error: { name: "AuthApiError", status: 401, message: "JWT expired" },
      }));
      const response = await proxy(makeRequest("/dashboard/courses"));
      expectRedirect(
        response,
        `${BASE_URL}/login?next=${encodeURIComponent("/dashboard/courses")}`
      );
    });

    it("allows public routes when the authenticated user is missing without an error", async () => {
      mockSupabase(() => ({ data: { user: null } }));
      const response = await proxy(makeRequest("/courses"));
      expectNextResponse(response);
    });

    it("fails closed on protected routes when Supabase Auth returns an error response", async () => {
      mockSupabase(() => ({
        data: { user: null },
        error: { name: "AuthRetryableFetchError", message: "Auth service unavailable" },
      }));
      const response = await proxy(makeRequest("/dashboard"));
      expectRedirect(response, `${BASE_URL}/login?next=%2Fdashboard`);
    });

    it("allows public routes when Supabase Auth returns an error response", async () => {
      mockSupabase(() => ({
        data: { user: null },
        error: { name: "AuthRetryableFetchError", message: "Auth service unavailable" },
      }));
      const response = await proxy(makeRequest("/"));
      expectNextResponse(response);
    });

    it("propagates unexpected auth.getUser rejections (legacy behavior has no try/catch fallback)", async () => {
      mockSupabase(() => {
        throw new Error("Supabase unreachable");
      });
      await expect(proxy(makeRequest("/dashboard"))).rejects.toThrow("Supabase unreachable");
      await expect(proxy(makeRequest("/"))).rejects.toThrow("Supabase unreachable");
    });
  });

  describe("cookie and session handling", () => {
    it("passes existing request cookies to Supabase through getAll and preserves them in forwarded request headers", async () => {
      let receivedCookies: { name: string; value: string }[] = [];
      mockSupabase((options) => {
        receivedCookies = options.cookies.getAll();
        return { data: { user: { id: "user-1" } } };
      });

      const response = await proxy(
        makeRequest("/dashboard", "sb-access-token=existing-token; theme=dark")
      );
      expectNextResponse(response);
      expect(receivedCookies).toEqual(
        expect.arrayContaining([
          { name: "sb-access-token", value: "existing-token" },
          { name: "theme", value: "dark" },
        ])
      );
      const forwardedCookie = response.headers.get("x-middleware-request-cookie") ?? "";
      expect(forwardedCookie).toContain("sb-access-token=existing-token");
      expect(forwardedCookie).toContain("theme=dark");
    });

    it("propagates refreshed session cookies to both request and response while preserving cookie options", async () => {
      const refreshExpires = new Date("2027-01-08T00:00:00.000Z");
      const refreshedCookies: SupabaseCookie[] = [
        {
          name: "sb-access-token",
          value: "refreshed-access",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 3600,
          },
        },
        {
          name: "sb-refresh-token",
          value: "refreshed-refresh",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            expires: refreshExpires,
          },
        },
      ];

      mockSupabase((options) => {
        options.cookies.setAll(refreshedCookies);
        return { data: { user: { id: "user-1" } } };
      });

      const request = makeRequest("/dashboard", "theme=dark");
      const response = await proxy(request);
      expectNextResponse(response);

      expect(request.cookies.get("theme")?.value).toBe("dark");
      expect(request.cookies.get("sb-access-token")?.value).toBe("refreshed-access");
      expect(request.cookies.get("sb-refresh-token")?.value).toBe("refreshed-refresh");

      expect(response.cookies.get("sb-access-token")).toMatchObject({
        name: "sb-access-token",
        value: "refreshed-access",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 3600,
      });
      const accessCookie = response.cookies.get("sb-access-token");
      expect(accessCookie?.expires).toBeInstanceOf(Date);
      const accessExpires = accessCookie?.expires;
      expect(accessExpires instanceof Date ? accessExpires.getTime() : 0).toBeGreaterThan(
        Date.now()
      );
      expect(response.cookies.get("sb-refresh-token")).toMatchObject({
        name: "sb-refresh-token",
        value: "refreshed-refresh",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        expires: refreshExpires,
      });
      expect(response.cookies.get("sb-refresh-token")?.maxAge).toBeUndefined();

      const forwardedCookie = response.headers.get("x-middleware-request-cookie") ?? "";
      expect(forwardedCookie).toContain("sb-access-token=refreshed-access");
      expect(forwardedCookie).toContain("sb-refresh-token=refreshed-refresh");
      expect(forwardedCookie).toContain("theme=dark");

      const setCookie = response.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("sb-access-token=refreshed-access");
      expect(setCookie).toContain("sb-refresh-token=refreshed-refresh");
      expect(setCookie).toContain("Max-Age=3600");
      expect(setCookie).toContain("Expires=Fri, 08 Jan 2027 00:00:00 GMT");
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("Secure");
      expect(setCookie).toContain("SameSite=lax");
    });

    it("applies multiple cookie updates across repeated setAll batches with the latest values", async () => {
      mockSupabase((options) => {
        options.cookies.setAll([
          {
            name: "sb-access-token",
            value: "intermediate-access",
            options: { path: "/", httpOnly: true, secure: true, sameSite: "lax" },
          },
          {
            name: "sb-refresh-token",
            value: "intermediate-refresh",
            options: { path: "/", httpOnly: true, secure: true, sameSite: "lax" },
          },
        ]);
        options.cookies.setAll([
          {
            name: "sb-access-token",
            value: "final-access",
            options: {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              maxAge: 1800,
            },
          },
          {
            name: "sb-refresh-token",
            value: "final-refresh",
            options: {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              maxAge: 86400,
            },
          },
        ]);
        return { data: { user: { id: "user-1" } } };
      });

      const request = makeRequest("/dashboard");
      const response = await proxy(request);
      expectNextResponse(response);

      expect(request.cookies.get("sb-access-token")?.value).toBe("final-access");
      expect(request.cookies.get("sb-refresh-token")?.value).toBe("final-refresh");
      expect(response.cookies.get("sb-access-token")).toMatchObject({
        value: "final-access",
        maxAge: 1800,
      });
      expect(response.cookies.get("sb-refresh-token")).toMatchObject({
        value: "final-refresh",
        maxAge: 86400,
      });
    });

    it("propagates sign-out cookie deletion options on pass-through responses", async () => {
      const expiredAt = new Date("2020-01-01T00:00:00.000Z");
      mockSupabase((options) => {
        options.cookies.setAll([
          {
            name: "sb-access-token",
            value: "",
            options: {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              maxAge: 0,
            },
          },
          {
            name: "sb-refresh-token",
            value: "",
            options: {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              expires: expiredAt,
            },
          },
        ]);
        return { data: { user: null } };
      });

      const request = makeRequest("/courses", "sb-access-token=old; sb-refresh-token=old");
      const response = await proxy(request);
      expectNextResponse(response);

      expect(request.cookies.get("sb-access-token")?.value).toBe("");
      expect(request.cookies.get("sb-refresh-token")?.value).toBe("");
      expect(response.cookies.get("sb-access-token")).toMatchObject({
        value: "",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 0,
      });
      expect(response.cookies.get("sb-refresh-token")).toMatchObject({
        value: "",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        expires: expiredAt,
      });
      expect(response.cookies.get("sb-refresh-token")?.maxAge).toBeUndefined();
      const forwardedCookie = response.headers.get("x-middleware-request-cookie") ?? "";
      expect(forwardedCookie).toContain("sb-access-token=");
      expect(forwardedCookie).toContain("sb-refresh-token=");
      const setCookie = response.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("Max-Age=0");
      expect(setCookie).toContain("Expires=Wed, 01 Jan 2020 00:00:00 GMT");
    });

    it("propagates cookies written by setAll onto redirect responses", async () => {
      mockSupabase((options) => {
        options.cookies.setAll([
          {
            name: "sb-access-token",
            value: "",
            options: { path: "/", httpOnly: true, secure: true, sameSite: "lax", maxAge: 0 },
          },
        ]);
        return { data: { user: null } };
      });

      const anonymousResponse = await proxy(
        makeRequest("/dashboard", "sb-access-token=expired-synthetic")
      );
      expectRedirect(anonymousResponse, `${BASE_URL}/login?next=%2Fdashboard`);
      expect(anonymousResponse.cookies.get("sb-access-token")).toMatchObject({
        name: "sb-access-token",
        value: "",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 0,
      });
      const anonymousSetCookie = anonymousResponse.headers.get("set-cookie") ?? "";
      expect(anonymousSetCookie).toContain("sb-access-token=");
      expect(anonymousSetCookie).toContain("Max-Age=0");
      expect(anonymousSetCookie).toContain("HttpOnly");
      expect(anonymousSetCookie).toContain("Secure");
      expect(anonymousSetCookie).toContain("SameSite=lax");

      mockSupabase((options) => {
        options.cookies.setAll([
          {
            name: "sb-access-token",
            value: "refreshed-access",
            options: { path: "/", httpOnly: true, secure: true, sameSite: "lax", maxAge: 3600 },
          },
        ]);
        return { data: { user: { id: "user-1" } } };
      });

      const authenticatedResponse = await proxy(makeRequest("/login"));
      expectRedirect(authenticatedResponse, `${BASE_URL}/dashboard`);
      expect(authenticatedResponse.cookies.get("sb-access-token")).toMatchObject({
        name: "sb-access-token",
        value: "refreshed-access",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 3600,
      });
      const authenticatedSetCookie = authenticatedResponse.headers.get("set-cookie") ?? "";
      expect(authenticatedSetCookie).toContain("sb-access-token=refreshed-access");
      expect(authenticatedSetCookie).toContain("Max-Age=3600");
      expect(authenticatedSetCookie).toContain("HttpOnly");
      expect(authenticatedSetCookie).toContain("Secure");
      expect(authenticatedSetCookie).toContain("SameSite=lax");
    });
  });
});

describe("proxy matcher behavior", () => {
  const matches = (url: string): boolean =>
    unstable_doesMiddlewareMatch({
      config,
      url,
    });

  it("exports the exact statically analyzable matcher without runtime configuration", () => {
    expect(config).toEqual({
      matcher: [
        "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
      ],
    });
    expect(Object.keys(config)).toEqual(["matcher"]);
  });

  it("matches application routes including API paths", () => {
    for (const pathname of [
      "/",
      "/dashboard",
      "/dashboard/profile",
      "/dashboard/courses",
      "/login",
      "/register",
      "/forgot-password",
      "/reset-password",
      "/courses",
      "/colleges",
      "/careers",
      "/api/v1/health",
    ]) {
      expect(matches(pathname), pathname).toBe(true);
    }
  });

  it("excludes Next.js static resources, image optimizer, and favicon", () => {
    for (const pathname of [
      "/_next/static/example.js",
      "/_next/image",
      "/_next/image?url=%2Fimages%2Flogo.png&w=256&q=75",
      "/favicon.ico",
    ]) {
      expect(matches(pathname), pathname).toBe(false);
    }
  });

  it("excludes image asset extensions", () => {
    for (const pathname of [
      "/images/logo.png",
      "/images/example.jpg",
      "/images/example.jpeg",
      "/images/example.gif",
      "/images/example.webp",
      "/images/example.svg",
    ]) {
      expect(matches(pathname), pathname).toBe(false);
    }
  });

  it("continues to match non-image static asset paths", () => {
    expect(matches("/images/example.txt")).toBe(true);
    expect(matches("/dashboard/report.pdf")).toBe(true);
  });
});

describe("proxy file convention", () => {
  it("uses the supported src/proxy.ts entry point with no legacy src/middleware.ts entry", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const proxyPath = path.join(srcDir, "proxy.ts");
    const middlewarePath = path.join(srcDir, "middleware.ts");
    expect(fs.existsSync(proxyPath)).toBe(true);
    expect(fs.existsSync(middlewarePath)).toBe(false);
  });

  it("exports the supported named proxy function", () => {
    expect(typeof proxy).toBe("function");
    expect(proxy.name).toBe("proxy");
  });
});
