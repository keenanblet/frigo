import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { OnboardingForm } from "@/components/household/onboarding-form";
import { buttonStyles } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserHouseholds } from "@/lib/household/server";

export const metadata: Metadata = { title: "Bienvenue" };

export default function WelcomePage() {
  return (
    <Suspense fallback={<WelcomeFallback />}>
      <WelcomeContent />
    </Suspense>
  );
}

async function WelcomeContent() {
  const { user, households } = await getUserHouseholds();
  const hasHousehold = households.length > 0;

  return (
    <>
      <h1 className="mt-8 font-serif text-title font-medium tracking-[-0.01em]">
        {hasHousehold ? "Un autre foyer" : "Bienvenue"}
      </h1>
      <p className="mt-2 mb-8 text-body text-ink-muted">
        {hasHousehold
          ? "Crée un nouveau foyer ou rejoins-en un avec un code. Tu passeras de l'un à l'autre dans les paramètres."
          : "Le frigo se partage : crée ton foyer, ou rejoins celui de tes proches avec leur code."}
      </p>
      <OnboardingForm defaultDisplayName={user.displayName} />
      {hasHousehold ? (
        <Link href="/parametres" className={buttonStyles({ variant: "ghost", className: "mt-4 self-start -ml-3" })}>
          <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          Retour aux paramètres
        </Link>
      ) : null}
    </>
  );
}

function WelcomeFallback() {
  return (
    <div className="mt-8 flex flex-col gap-3" role="status">
      <span className="sr-only">Chargement…</span>
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="mt-6 h-20 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
