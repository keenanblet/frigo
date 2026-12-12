"use client";

import { useState, useTransition } from "react";
import { Copy, Link2, Share2 } from "lucide-react";
import { createInvitation, revokeInvitation, type InvitationDTO } from "@/actions/household";
import { useHousehold } from "@/components/household/household-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

function inviteUrl(code: string) {
  return `${window.location.origin}/rejoindre/${code}`;
}

/** Copie dans le presse-papier, avec repli pour les contextes non sécurisés (http sur IP locale). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // on tente le repli
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  } catch {
    return false;
  }
}

function formatCode(code: string) {
  return `${code.slice(0, 4)} ${code.slice(4)}`;
}

function InvitationCard({ invitation, timezone }: { invitation: InvitationDTO; timezone: string }) {
  const { household, user, isOwner } = useHousehold();
  const { toast } = useToast();
  const [revoking, startRevoke] = useTransition();
  // Même règle que la RLS : un propriétaire, ou la personne qui a créé le code.
  const canRevoke = isOwner || invitation.createdBy === user.id;

  const expires = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(invitation.expiresAt));

  const copyLink = async () => {
    const copied = await copyText(inviteUrl(invitation.code));
    toast(
      copied
        ? { message: "Lien copié" }
        : { message: `Copie impossible. Code : ${formatCode(invitation.code)}`, tone: "error" },
    );
  };

  const share = async () => {
    const url = inviteUrl(invitation.code);
    const data: ShareData = {
      title: "Rejoindre mon frigo",
      text: `Rejoins le foyer « ${household.name} » sur Frigo (code ${invitation.code}).`,
      url,
    };
    if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare(data))) {
      try {
        await navigator.share(data);
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // partage annulé
      }
    }
    await copyLink();
  };

  const revoke = () =>
    startRevoke(async () => {
      const result = await revokeInvitation(invitation.id);
      toast(result.ok ? { message: "Invitation révoquée" } : { message: result.error, tone: "error" });
    });

  return (
    <div className="px-4 py-4">
      <p className="text-meta text-ink-muted">Code d&apos;invitation</p>
      <p className="mt-1 text-[28px] leading-8 font-medium tracking-[0.12em] tabular select-all">
        {formatCode(invitation.code)}
      </p>
      <p className="mt-1 text-meta text-ink-muted">
        Expire le {expires}
        {invitation.useCount > 0 ? ` · utilisé ${invitation.useCount} fois` : ""}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button onClick={() => void share()}>
          <Share2 size={18} strokeWidth={1.75} aria-hidden="true" />
          Partager
        </Button>
        <Button variant="secondary" onClick={() => void copyLink()}>
          <Copy size={18} strokeWidth={1.75} aria-hidden="true" />
          Copier le lien
        </Button>
      </div>
      {canRevoke ? (
        <Button variant="ghost" className="mt-2 -ml-3 text-urgent" onClick={revoke} loading={revoking}>
          {revoking ? "Révocation…" : "Révoquer ce code"}
        </Button>
      ) : null}
    </div>
  );
}

/** Invitations du foyer : générer (7 jours), partager / copier (tout membre), révoquer (owner ou auteur). */
export function Invitations({ invitations }: { invitations: InvitationDTO[] }) {
  const { household, timezone } = useHousehold();
  const { toast } = useToast();
  const [creating, startCreate] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const create = () =>
    startCreate(async () => {
      setError(null);
      const result = await createInvitation(household.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast({ message: "Invitation créée, valable 7 jours" });
    });

  return (
    <>
      {invitations.map((inv) => (
        <InvitationCard key={inv.id} invitation={inv} timezone={timezone} />
      ))}
      <div className="px-4 py-3">
        {invitations.length === 0 ? (
          <p className="mb-3 text-body text-ink-muted">
            Crée un lien à envoyer à tes proches. Il reste valable 7 jours et peut être révoqué à tout moment.
          </p>
        ) : null}
        <Button
          variant={invitations.length === 0 ? "primary" : "secondary"}
          fullWidth
          onClick={create}
          loading={creating}
        >
          <Link2 size={18} strokeWidth={1.75} aria-hidden="true" />
          {creating ? "Création…" : invitations.length === 0 ? "Créer une invitation" : "Créer un nouveau code"}
        </Button>
        {error ? (
          <p role="alert" className="mt-2 text-meta text-urgent">
            {error}
          </p>
        ) : null}
      </div>
    </>
  );
}
