import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { Skeleton } from "@/components/ui/skeleton";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Connexion" };

function LoginFormFallback() {
  return (
    <div className="mt-10 flex flex-col gap-4" aria-hidden="true">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

export default function LoginPage() {
  const configured = isSupabaseConfigured();

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 pt-[calc(env(safe-area-inset-top)+24px)] pb-[calc(env(safe-area-inset-bottom)+24px)]">
      <p className="font-serif text-[40px] leading-none font-medium tracking-[-0.01em]">frigo</p>
      <p className="mt-3 text-body text-ink-muted">
        Ce qu&apos;il faut manger en premier, partagé avec tout le foyer.
      </p>

      {configured ? (
        // useSearchParams (next, error) : rendu à la requête, derrière un Suspense.
        <Suspense fallback={<LoginFormFallback />}>
          <LoginForm />
        </Suspense>
      ) : (
        <div role="alert" className="mt-10 rounded-card border border-line bg-surface p-4">
          <p className="text-item font-medium text-urgent">Configuration manquante</p>
          <p className="mt-1 text-body text-ink-muted">
            Renseigne <code className="text-ink">NEXT_PUBLIC_SUPABASE_URL</code> et{" "}
            <code className="text-ink">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> dans{" "}
            <code className="text-ink">.env.local</code> (voir <code className="text-ink">.env.example</code>), puis
            relance le serveur.
          </p>
        </div>
      )}
    </main>
  );
}
