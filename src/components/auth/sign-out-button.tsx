"use client";

import { useRef, useState, type SubmitEvent } from "react";
import { useFormStatus } from "react-dom";
import { LogOut } from "lucide-react";
import { signOut } from "@/actions/auth";
import { disablePush } from "@/lib/push/client";
import { createClient } from "@/lib/supabase/client";

/** Au-delà, on se déconnecte quand même : le désabonnement ne bloque jamais. */
const DISABLE_PUSH_TIMEOUT_MS = 1500;

/** Cet appareil ne doit plus recevoir les rappels du compte qui se déconnecte. */
async function releaseDevice(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, DISABLE_PUSH_TIMEOUT_MS);
  });
  try {
    await Promise.race([disablePush(createClient()), timeout]);
  } catch (error) {
    console.warn("[push] désabonnement à la déconnexion impossible", error);
  } finally {
    clearTimeout(timer);
  }
}

function SubmitRow({ releasing }: { releasing: boolean }) {
  const status = useFormStatus();
  const pending = releasing || status.pending;
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-body transition-colors duration-150 ease-out-soft hover:bg-sunken disabled:opacity-50"
    >
      <LogOut size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-muted" />
      {pending ? "Déconnexion…" : "Se déconnecter"}
    </button>
  );
}

/** Déconnexion (Server Action, fonctionne aussi sans JavaScript). */
export function SignOutButton() {
  const [releasing, setReleasing] = useState(false);
  const released = useRef(false);

  // Sans JavaScript, le formulaire part directement vers la Server Action.
  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    if (released.current) {
      released.current = false; // une déconnexion échouée peut être relancée
      return;
    }
    event.preventDefault();
    if (releasing) return;
    const form = event.currentTarget;
    setReleasing(true);
    await releaseDevice();
    released.current = true;
    setReleasing(false);
    form.requestSubmit();
  };

  return (
    <form action={signOut} onSubmit={handleSubmit}>
      <SubmitRow releasing={releasing} />
    </form>
  );
}
