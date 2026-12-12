/**
 * Écrans connectés SANS foyer actif requis (bienvenue, invitation) :
 * pas de barre de navigation, pas de HouseholdProvider.
 */
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col px-5 pt-[calc(env(safe-area-inset-top)+32px)] pb-[calc(env(safe-area-inset-bottom)+24px)]">
      <p className="font-serif text-[28px] leading-none font-medium tracking-[-0.01em]" aria-hidden="true">
        frigo
      </p>
      {children}
    </main>
  );
}
