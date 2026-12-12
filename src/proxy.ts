import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Convention Next.js 16 : `proxy.ts` remplace `middleware.ts`.
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Exclut les assets, le manifeste, le service worker, les icônes et la page hors ligne.
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icons/|offline|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest|js|css|woff2?)$).*)",
  ],
};
