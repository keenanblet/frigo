"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { House, KeyRound, type LucideIcon } from "lucide-react";
import { createHousehold, joinHousehold } from "@/actions/household";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import {
  INVITE_CODE_LENGTH,
  displayNameSchema,
  householdNameSchema,
  inviteCodeSchema,
  normalizeInviteCode,
} from "@/lib/schemas/household";
import { z } from "zod";

type Mode = "create" | "join";

const createFormSchema = z.object({ displayName: displayNameSchema, name: householdNameSchema });
const joinFormSchema = z.object({ displayName: displayNameSchema, code: inviteCodeSchema });
type CreateFormValues = z.input<typeof createFormSchema>;
type JoinFormValues = z.input<typeof joinFormSchema>;

function browserTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function ModeButton({
  selected,
  icon: Icon,
  title,
  description,
  onClick,
}: {
  selected: boolean;
  icon: LucideIcon;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-11 w-full items-start gap-3 rounded-card border p-4 text-left transition-colors duration-150 ease-out-soft",
        selected ? "border-accent bg-surface" : "border-line bg-surface hover:bg-sunken",
      )}
    >
      <Icon
        size={22}
        strokeWidth={1.75}
        aria-hidden="true"
        className={cn("mt-0.5 shrink-0", selected ? "text-accent" : "text-ink-muted")}
      />
      <span className="min-w-0">
        <span className="block text-item font-medium">{title}</span>
        <span className="mt-0.5 block text-meta text-ink-muted">{description}</span>
      </span>
    </button>
  );
}

/**
 * Onboarding : créer un foyer (nom + fuseau du navigateur) ou rejoindre un foyer
 * avec un code. Le prénom sert à afficher « ajouté par Léa » dans un foyer partagé.
 */
export function OnboardingForm({ defaultDisplayName }: { defaultDisplayName: string }) {
  const [mode, setMode] = useState<Mode>("create");

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: { displayName: defaultDisplayName, name: "Mon foyer" },
  });
  const joinForm = useForm<JoinFormValues>({
    resolver: zodResolver(joinFormSchema),
    defaultValues: { displayName: defaultDisplayName, code: "" },
  });

  const onCreate = createForm.handleSubmit(async (values) => {
    const result = await createHousehold({ ...values, timezone: browserTimezone() });
    // En cas de succès, l'action redirige vers l'accueil.
    if (!result.ok) createForm.setError("root", { message: result.error });
  });

  const onJoin = joinForm.handleSubmit(async (values) => {
    const result = await joinHousehold(values);
    if (!result.ok) joinForm.setError("root", { message: result.error });
  });

  // Le prénom est partagé entre les deux formulaires.
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (next === "join") joinForm.setValue("displayName", createForm.getValues("displayName"));
    else createForm.setValue("displayName", joinForm.getValues("displayName"));
    setMode(next);
  };

  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label="Que veux-tu faire ?" className="flex flex-col gap-2">
        <ModeButton
          selected={mode === "create"}
          icon={House}
          title="Créer mon foyer"
          description="Tu inviteras ensuite les autres membres."
          onClick={() => switchMode("create")}
        />
        <ModeButton
          selected={mode === "join"}
          icon={KeyRound}
          title="J'ai un code d'invitation"
          description={`Le code à ${INVITE_CODE_LENGTH} caractères reçu d'un membre du foyer.`}
          onClick={() => switchMode("join")}
        />
      </div>

      {mode === "create" ? (
        <form onSubmit={onCreate} noValidate className="flex flex-col gap-4" aria-label="Créer un foyer">
          <Input
            label="Ton prénom"
            autoComplete="given-name"
            enterKeyHint="next"
            error={createForm.formState.errors.displayName?.message}
            {...createForm.register("displayName")}
          />
          <Input
            label="Nom du foyer"
            autoComplete="off"
            enterKeyHint="go"
            hint="Modifiable plus tard dans les paramètres."
            error={createForm.formState.errors.name?.message}
            {...createForm.register("name")}
          />
          {createForm.formState.errors.root ? (
            <p role="alert" className="text-meta text-urgent">
              {createForm.formState.errors.root.message}
            </p>
          ) : null}
          <Button type="submit" size="lg" fullWidth loading={createForm.formState.isSubmitting}>
            {createForm.formState.isSubmitting ? "Création…" : "C'est parti"}
          </Button>
        </form>
      ) : (
        <form onSubmit={onJoin} noValidate className="flex flex-col gap-4" aria-label="Rejoindre un foyer">
          <Input
            label="Ton prénom"
            autoComplete="given-name"
            enterKeyHint="next"
            error={joinForm.formState.errors.displayName?.message}
            {...joinForm.register("displayName")}
          />
          <Input
            label="Code d'invitation"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="ABCD2345"
            className="font-medium tracking-[0.2em] uppercase tabular"
            error={joinForm.formState.errors.code?.message}
            {...joinForm.register("code", { setValueAs: (v: string) => normalizeInviteCode(v ?? "") })}
          />
          {joinForm.formState.errors.root ? (
            <p role="alert" className="text-meta text-urgent">
              {joinForm.formState.errors.root.message}
            </p>
          ) : null}
          <Button type="submit" size="lg" fullWidth loading={joinForm.formState.isSubmitting}>
            {joinForm.formState.isSubmitting ? "Connexion au foyer…" : "Rejoindre"}
          </Button>
        </form>
      )}
    </div>
  );
}
