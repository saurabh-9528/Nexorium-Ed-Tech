import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PATH_PREFIXES = ["/dashboard"];
const AUTH_PATH_PREFIXES = ["/login", "/register", "/forgot-password"];

interface SupabaseCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

function applyCookiesToResponse(
  response: NextResponse,
  cookies: ReadonlyMap<string, SupabaseCookie>
): NextResponse {
  for (const { name, value, options } of cookies.values()) {
    response.cookies.set(name, value, options);
  }
  return response;
}

function applyNoStoreHeaders(response: NextResponse): NextResponse {
  response.headers.set(
    "Cache-Control",
    "private, no-store, no-cache, must-revalidate"
  );
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  return response;
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });
  const supabaseCookies = new Map<string, SupabaseCookie>();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: SupabaseCookie[]) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        cookiesToSet.forEach((cookie) => {
          supabaseCookies.set(cookie.name, cookie);
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        applyCookiesToResponse(response, supabaseCookies);
      },
    },
  });

  // Refresh session if expired; validates JWT against Supabase Auth.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  const isProtected = PROTECTED_PATH_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );
  if (isProtected && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return applyNoStoreHeaders(
      applyCookiesToResponse(NextResponse.redirect(loginUrl), supabaseCookies)
    );
  }

  const isAuthPage = AUTH_PATH_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );
  if (isAuthPage && user) {
    return applyCookiesToResponse(
      NextResponse.redirect(new URL("/dashboard", request.url)),
      supabaseCookies
    );
  }

  if (isProtected) {
    return applyNoStoreHeaders(response);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
