import { Suspense } from "react";
import type { Metadata } from "next";
import type { InvitationDTO } from "@/actions/household";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { NotificationSettings } from "@/components/notifications/notification-settings";
import { HouseholdSwitcher } from "@/components/settings/household-switcher";
import { Invitations } from "@/components/settings/invitations";
import { LeaveHousehold } from "@/components/settings/leave-household";
import { MembersList, type MemberDTO } from "@/components/settings/members-list";
import { SettingsRow, SettingsSection } from "@/components/settings/settings-section";
import { HouseholdNameField, ProfileNameForm } from "@/components/settings/settings-forms";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentHousehold } from "@/lib/household/server";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Paramètres" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Paramètres" />
      <Suspense fallback={<SettingsFallback />}>
        <SettingsContent />
      </Suspense>
    </>
  );
}

async function SettingsContent() {
  const { user, household } = await getCurrentHousehold();
  const supabase = await createClient();

  const [membersRes, invitationsRes] = await Promise.all([
    supabase
      .from("household_members")
      .select("user_id, role, joined_at, profiles(display_name)")
      .eq("household_id", household.id)
      .order("joined_at", { ascending: true }),
    supabase
      .from("household_invitations")
      .select("id, code, expires_at, created_at, use_count, max_uses, created_by")
      .eq("household_id", household.id)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
  ]);

  const members: MemberDTO[] = (membersRes.data ?? []).map((m) => ({
    userId: m.user_id,
    displayName: m.profiles?.display_name ?? "",
    role: m.role,
    joinedAt: m.joined_at,
  }));
  const invitations: InvitationDTO[] = (invitationsRes.data ?? [])
    .filter((i) => i.max_uses === null || i.use_count < i.max_uses)
    .map((i) => ({
      id: i.id,
      code: i.code,
      expiresAt: i.expires_at,
      createdAt: i.created_at,
      useCount: i.use_count,
      maxUses: i.max_uses,
      createdBy: i.created_by,
    }));
  const ownerCount = members.filter((m) => m.role === "owner").length;

  return (
    <div className="pb-4">
      <SettingsSection title="Profil">
        <ProfileNameForm displayName={user.displayName} />
        <SettingsRow label="E-mail" value={user.email ?? "—"} />
      </SettingsSection>

      <SettingsSection title="Foyer" description={`Les dates « du jour » suivent le fuseau ${household.timezone}.`}>
        <HouseholdNameField />
        <SettingsRow label="Fuseau horaire" value={household.timezone} />
      </SettingsSection>

      <SettingsSection
        title={`Membres · ${members.length}`}
        description={members.length <= 1 ? "Partage le frigo avec ton foyer : invite tes proches ci-dessous." : undefined}
      >
        {membersRes.error ? (
          <p role="alert" className="px-4 py-3 text-body text-urgent">
            Impossible de charger les membres. Recharge la page.
          </p>
        ) : (
          <MembersList members={members} />
        )}
      </SettingsSection>

      <SettingsSection title="Inviter quelqu'un">
        {invitationsRes.error ? (
          <p role="alert" className="px-4 py-3 text-body text-urgent">
            Impossible de charger les invitations. Recharge la page.
          </p>
        ) : (
          <Invitations invitations={invitations} />
        )}
      </SettingsSection>

      <SettingsSection title="Notifications" bare>
        <NotificationSettings householdId={household.id} />
      </SettingsSection>

      <SettingsSection title="Mes foyers">
        <HouseholdSwitcher />
      </SettingsSection>

      <SettingsSection title="Compte">
        <SignOutButton />
        <LeaveHousehold memberCount={members.length} ownerCount={ownerCount} />
      </SettingsSection>
    </div>
  );
}

function SettingsFallback() {
  return (
    <div className="flex flex-col gap-7 px-5 pt-3" role="status">
      <span className="sr-only">Chargement des paramètres…</span>
      {[2, 2, 3].map((rows, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-3.5 w-24" />
          <div className="flex flex-col gap-px overflow-hidden rounded-card border border-line">
            {Array.from({ length: rows }, (_, j) => (
              <Skeleton key={j} className="h-12 rounded-none" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
