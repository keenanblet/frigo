"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { safeNextPath } from "@/lib/auth/next-path";
import { toUserMessage } from "@/lib/errors";
import {
  PASSWORD_MIN_LENGTH,
  signInSchema,
  signUpSchema,
  type CredentialsFormValues,
} from "@/lib/schemas/auth";
import { createClient } from "@/lib/supabase/client";

const LAST_EMAIL_KEY = "frigo:last-email";

const LINK_ERRORS: Record<string, string> = {
  link: "Ce lien n'est plus valide. Connecte-toi avec ton e-mail et ton mot de passe.",
};

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/**
 * Connexion et inscription par e-mail + mot de passe.
 * Si le projet Supabase exige la confirmation de l'adresse, l'inscription
 * n'ouvre pas de session : on invite à ouvrir le lien reçu (/auth/confirm).
 * Respecte `?next=` (chemin interne uniquement).
 */
export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const linkError = LINK_ERRORS[searchParams.get("error") ?? ""] ?? null;

  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [navigating, startNavigation] = useTransition();
  const signingUp = mode === "sign-up";

  const form = useForm<CredentialsFormValues>({
    resolver: zodResolver(signingUp ? signUpSchema : signInSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;

  // Adresse pré-remplie (session expirée, retour sur l'écran).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LAST_EMAIL_KEY);
      if (saved && !form.getValues("email")) form.setValue("email", saved);
    } catch {
      // stockage indisponible (navigation privée) : sans conséquence
    }
  }, [form]);

  function switchMode() {
    setMode(signingUp ? "sign-in" : "sign-up");
    setConfirmEmail(null);
    form.clearErrors();
  }

  const onSubmit = form.handleSubmit(async (values) => {
    const email = values.email.trim().toLowerCase();
    const { password } = values;
    const fallback = signingUp ? "Impossible de créer le compte. Réessaie." : "Connexion impossible. Réessaie.";

    try {
      const supabase = createClient();

      if (signingUp) {
        const redirectTo = new URL("/auth/confirm", window.location.origin);
        if (next !== "/") redirectTo.searchParams.set("next", next);
        const timezone = browserTimezone();
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: redirectTo.toString(),
            data: timezone ? { timezone } : undefined,
          },
        });
        if (error) {
          form.setError("root", { message: toUserMessage(error, fallback) });
          return;
        }
        if (!data.session) {
          setConfirmEmail(email);
          setMode("sign-in");
          form.setValue("password", "");
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          form.setError("root", { message: toUserMessage(error, fallback) });
          return;
        }
      }

      try {
        window.localStorage.setItem(LAST_EMAIL_KEY, email);
      } catch {
        // ignoré
      }
      startNavigation(() => {
        router.replace(next);
        router.refresh();
      });
    } catch (e) {
      form.setError("root", { message: toUserMessage(e, fallback) });
    }
  });

  const busy = isSubmitting || navigating;
  const submitLabel = signingUp ? "Créer mon compte" : "Se connecter";

  return (
    <form onSubmit={onSubmit} noValidate className="mt-10 flex flex-col gap-4">
      {linkError ? (
        <p role="alert" className="rounded-card border border-line bg-surface p-3 text-body text-urgent">
          {linkError}
        </p>
      ) : null}
      {confirmEmail ? (
        <p role="status" className="rounded-card border border-line bg-surface p-3 text-body">
          Ouvre le lien envoyé à <span className="font-medium break-all">{confirmEmail}</span> pour confirmer ton
          adresse, puis connecte-toi. Rien reçu ? Tu as peut-être déjà un compte.
        </p>
      ) : null}

      <h1 className="text-item font-semibold">{signingUp ? "Créer un compte" : "Connexion"}</h1>

      <Input
        label="Adresse e-mail"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="next"
        error={errors.email?.message}
        {...form.register("email")}
      />
      <Input
        key={mode}
        label="Mot de passe"
        type="password"
        autoComplete={signingUp ? "new-password" : "current-password"}
        enterKeyHint="go"
        hint={signingUp ? `${PASSWORD_MIN_LENGTH} caractères au minimum.` : undefined}
        error={errors.password?.message}
        {...form.register("password")}
      />

      {errors.root?.message ? (
        <p role="alert" className="text-body text-urgent">
          {errors.root.message}
        </p>
      ) : null}

      <Button type="submit" size="lg" fullWidth loading={busy}>
        {busy ? "Un instant…" : submitLabel}
      </Button>
      <Button type="button" variant="ghost" fullWidth disabled={busy} onClick={switchMode}>
        {signingUp ? "J'ai déjà un compte" : "Créer un compte"}
      </Button>
    </form>
  );
}
