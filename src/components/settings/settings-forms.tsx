"use client";

import { renameHousehold, updateProfile } from "@/actions/household";
import { useHousehold } from "@/components/household/household-provider";
import { displayNameSchema, householdNameSchema } from "@/lib/schemas/household";
import { NameForm } from "./name-form";
import { SettingsRow } from "./settings-section";

export function ProfileNameForm({ displayName }: { displayName: string }) {
  return (
    <NameForm
      label="Prénom"
      defaultValue={displayName}
      schema={displayNameSchema}
      autoComplete="given-name"
      onSave={(value) => updateProfile({ displayName: value })}
      successMessage="Prénom enregistré"
    />
  );
}

/** Nom du foyer : modifiable par un propriétaire, en lecture seule sinon. */
export function HouseholdNameField() {
  const { household, isOwner } = useHousehold();
  if (!isOwner) {
    return <SettingsRow label="Nom" value={household.name} meta="Seul un propriétaire peut le renommer." />;
  }
  return (
    <NameForm
      // Remis à zéro si le nom change ailleurs (autre membre, temps réel).
      key={household.name}
      label="Nom du foyer"
      defaultValue={household.name}
      schema={householdNameSchema}
      onSave={(value) => renameHousehold(household.id, { name: value })}
      successMessage="Foyer renommé"
    />
  );
}
