import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static, _next/image
     * - favicon and common static assets
     * Webhook + OAuth callback routes are handled inside updateSession.
     */
    "/((?!_next/static|_next/image|favicon.ico|audio/(?:hello-sir|revenue-brrr-20-33-v1|revenue-poe-na-conta-39-51-v1|revenue-bada-bing-8-22-v1|revenue-bada-bing-129-139-v1|revenue-the-largest-13-33-v1|revenue-sua-amiga-vou-pegar-21-33-v1|revenue-mr-bombastic-24-39-v1|revenue-indian-gta-full-v1|revenue-happy-nation-57-90-v1|revenue-burn-this-shit-down-4-70-v1)\\.mp3$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
