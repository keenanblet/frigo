"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { ActionResult } from "@/lib/action-result";

type Values = { value: string };

/**
 * Champ texte unique enregistré par une Server Action (prénom, nom du foyer).
 * Le bouton « Enregistrer » n'est actif que si la valeur a changé.
 */
export function NameForm({
  label,
  defaultValue,
  schema,
  onSave,
  successMessage,
  autoComplete = "off",
  hint,
}: {
  label: string;
  defaultValue: string;
  schema: z.ZodType<string, string>;
  onSave: (value: string) => Promise<ActionResult>;
  successMessage: string;
  autoComplete?: string;
  hint?: string;
}) {
  const { toast } = useToast();
  const form = useForm<Values>({
    resolver: zodResolver(z.object({ value: schema })),
    defaultValues: { value: defaultValue },
  });
  const { isDirty, isSubmitting, errors } = form.formState;

  const onSubmit = form.handleSubmit(async ({ value }) => {
    const result = await onSave(value.trim());
    if (!result.ok) {
      form.setError("value", { message: result.error });
      return;
    }
    form.reset({ value: value.trim() });
    toast({ message: successMessage });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex items-end gap-2 px-4 py-3">
      <Input
        label={label}
        autoComplete={autoComplete}
        enterKeyHint="done"
        hint={hint}
        error={errors.value?.message}
        containerClassName="min-w-0 flex-1"
        {...form.register("value")}
      />
      <Button
        type="submit"
        variant={isDirty ? "primary" : "secondary"}
        disabled={!isDirty}
        loading={isSubmitting}
        className={errors.value || hint ? "mb-6" : undefined}
      >
        Enregistrer
      </Button>
    </form>
  );
}
