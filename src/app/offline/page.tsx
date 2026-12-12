import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { RetryButton } from "./retry-button";

export const metadata: Metadata = {
  title: "Hors ligne",
  robots: { index: false },
};

/**
 * Page de secours servie par le service worker quand une navigation échoue
 * faute de réseau. Statique : elle est mise en cache à l'installation du SW.
 */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-8 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center">
      <WifiOff aria-hidden="true" size={40} strokeWidth={1.25} className="mb-4 text-ink-muted" />
      <h1 className="font-serif text-[22px] leading-7 font-medium">Tu es hors ligne</h1>
      <p className="mt-2 max-w-xs text-body text-ink-muted">
        Impossible d&apos;afficher cette page sans connexion. Vérifie ton réseau, puis réessaie.
      </p>
      <div className="mt-6">
        <RetryButton />
      </div>
    </main>
  );
}
