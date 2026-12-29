import { NextResponse, type NextRequest } from "next/server";
import {
  buildCallbackErrorRedirectUrl,
  buildCallbackRedirectUrl,
} from "@/modules/auth/lib/callback-redirect";
import { createSupabaseServerClient } from "@/shared/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const rawNext = searchParams.get("next");
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(
        buildCallbackRedirectUrl(request.url, rawNext, configuredAppUrl)
      );
    }
  }

  return NextResponse.redirect(
    buildCallbackErrorRedirectUrl(request.url, configuredAppUrl)
  );
}
