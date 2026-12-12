"use client";

import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { joinHousehold } from "@/actions/household";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { displayNameSchema } from "@/lib/schemas/household";

const schema = z.object({ displayName: displayNameSchema });
type Values = z.input<typeof schema>;

/** Confirmation d'une invitation (/rejoindre/[code]) : prénom puis « Rejoindre ». */
export function JoinInvitation({
  code,
  defaultDisplayName,
  hasHousehold,
}: {
  code: string;
  defaultDisplayName: string;
  hasHousehold: boolean;
}) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { displayName: defaultDisplayName } });

  const onSubmit = form.handleSubmit(async ({ displayName }) => {
    const result = await joinHousehold({ code, displayName });
    if (!result.ok) form.setError("root", { message: result.error });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <Input
        label="Ton prénom"
        autoComplete="given-name"
        hint="Les autres membres verront qui a ajouté quoi."
        error={form.formState.errors.displayName?.message}
        {...form.register("displayName")}
      />
      {form.formState.errors.root ? (
        <p role="alert" className="text-meta text-urgent">
          {form.formState.errors.root.message}
        </p>
      ) : null}
      <Button type="submit" size="lg" fullWidth loading={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? "Connexion au foyer…" : "Rejoindre le foyer"}
      </Button>
      <Link href={hasHousehold ? "/" : "/bienvenue"} className={buttonStyles({ variant: "ghost", fullWidth: true })}>
        Plus tard
      </Link>
    </form>
  );
}
