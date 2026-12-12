import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { JoinInvitation } from "@/components/household/join-invitation";
import { buttonStyles } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser, getUserHouseholds } from "@/lib/household/server";
import { isValidInviteCode, normalizeInviteCode } from "@/lib/schemas/household";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Invitation" };

type Props = { params: Promise<{ code: string }> };

/**
 * Lien d'invitation. Non connecté : le proxy renvoie vers /login?next=/rejoindre/CODE.
 * Aperçu via preview_invitation (nom du foyer, membres, expiration), puis
 * adhésion via join_household_by_code.
 */
export default function JoinPage({ params }: Props) {
  return (
    <Suspense fallback={<JoinFallback />}>
      <JoinContent params={params} />
    </Suspense>
  );
}

async function JoinContent({ params }: Props) {
  const { code: raw } = await params;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // segment mal encodé : traité comme un code invalide
  }
  const code = normalizeInviteCode(decoded);
  // Filet de sécurité si le proxy n'a pas redirigé : on revient ici après connexion.
  await getCurrentUser(`/rejoindre/${code}`);
  const { user, households } = await getUserHouseholds();
  const hasHousehold = households.length > 0;

  let preview: { household_name: string; expires_at: string; member_count: number } | null = null;
  if (isValidInviteCode(code)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("preview_invitation", { p_code: code });
    preview = data?.[0] ?? null;
  }

  if (!preview) {
    return (
      <>
        <h1 className="mt-8 font-serif text-title font-medium tracking-[-0.01em]">Invitation expirée</h1>
        <p className="mt-2 text-body text-ink-muted">
          Ce lien a expiré ou a été révoqué. Demande un nouveau lien à un membre du foyer.
        </p>
        <Link href={hasHousehold ? "/" : "/bienvenue"} className={buttonStyles({ size: "lg", fullWidth: true, className: "mt-8" })}>
          {hasHousehold ? "Retour à mon frigo" : "Créer ou rejoindre un foyer"}
        </Link>
      </>
    );
  }

  const daysLeft = Math.max(1, Math.ceil((Date.parse(preview.expires_at) - Date.now()) / 86_400_000));
  const members = preview.member_count;

  return (
    <>
      <p className="mt-8 section-title">Invitation</p>
      <h1 className="mt-2 font-serif text-title font-medium tracking-[-0.01em] wrap-break-word">
        Rejoindre « {preview.household_name} »
      </h1>
      <p className="mt-2 flex items-center gap-2 text-body text-ink-muted">
        <Users size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
        <span>
          {members} {members > 1 ? "membres" : "membre"} · lien valable encore {daysLeft}{" "}
          {daysLeft > 1 ? "jours" : "jour"}
        </span>
      </p>
      <p className="mt-4 mb-8 text-body">
        Un seul frigo pour tout le foyer : ce que l&apos;un ajoute ou consomme apparaît chez tous.
      </p>
      <JoinInvitation code={code} defaultDisplayName={user.displayName} hasHousehold={hasHousehold} />
    </>
  );
}

function JoinFallback() {
  return (
    <div className="mt-8 flex flex-col gap-3" role="status">
      <span className="sr-only">Chargement de l&apos;invitation…</span>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="mt-8 h-11 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}
