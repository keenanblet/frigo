"use client";

import { useEffect } from "react";
import { useToast } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/client";
import { syncPushSubscription } from "@/lib/push/client";
import {
  SERVICE_WORKER_URL,
  isServiceWorkerSupported,
  shouldAutoRegisterServiceWorker,
} from "@/lib/push/service-worker";
import { listenForInstallPrompt } from "./install-store";

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Monté une fois dans le layout racine (dans <ToastProvider>), ne rend rien :
 *  - enregistre le service worker (production, ou NEXT_PUBLIC_ENABLE_SW=true) ;
 *  - propose « Mettre à jour » quand une nouvelle version du SW est prête ;
 *  - capte `beforeinstallprompt` pour <InstallPrompt /> ;
 *  - re-synchronise l'abonnement push à l'ouverture et à la connexion.
 */
export function ServiceWorkerRegistrar() {
  const { toast } = useToast();

  useEffect(() => {
    listenForInstallPrompt();
    if (!isServiceWorkerSupported()) return;

    let cancelled = false;
    let updateRequested = false;
    let lastUpdateCheck = Date.now();
    let registration: ServiceWorkerRegistration | undefined;

    const promptUpdate = (worker: ServiceWorker) => {
      toast({
        message: "Une nouvelle version de Frigo est prête.",
        duration: 15_000,
        action: {
          label: "Mettre à jour",
          onAction: () => {
            updateRequested = true;
            worker.postMessage({ type: "SKIP_WAITING" });
          },
        },
      });
    };

    const onControllerChange = () => {
      // Ne recharge que si l'utilisateur l'a demandé (le premier contrôle,
      // via clients.claim(), ne doit pas recharger la page).
      if (updateRequested) window.location.reload();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible" || !registration) return;
      if (Date.now() - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) return;
      lastUpdateCheck = Date.now();
      registration.update().catch(() => undefined);
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibilityChange);

    async function register() {
      if (!shouldAutoRegisterServiceWorker) return;
      try {
        const reg = await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
          scope: "/",
          updateViaCache: "none",
        });
        if (cancelled) return;
        registration = reg;
        if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              promptUpdate(worker);
            }
          });
        });
      } catch (error) {
        console.warn("[sw] enregistrement impossible", error);
      }
    }

    // Supabase non configuré (env manquante) : pas de synchronisation push.
    let supabase: ReturnType<typeof createClient> | null = null;
    try {
      supabase = createClient();
    } catch {
      supabase = null;
    }

    const sync = () => {
      if (!supabase || cancelled) return;
      syncPushSubscription(supabase).catch((error) =>
        console.warn("[push] re-synchronisation impossible", error),
      );
    };

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "PUSH_SUBSCRIPTION_CHANGED") sync();
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);

    // Une synchro à l'ouverture (session restaurée) puis à chaque changement de
    // compte. SIGNED_IN peut être réémis au retour sur l'onglet : dédoublonné par id.
    let syncedUserId: string | null = null;
    const authListener = supabase?.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION" && event !== "SIGNED_IN") return;
      const userId = session?.user.id ?? null;
      if (!userId || userId === syncedUserId) return;
      syncedUserId = userId;
      // Hors du callback : la doc Supabase déconseille d'y appeler le client (verrou).
      setTimeout(sync, 0);
    });

    void register();

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      authListener?.data.subscription.unsubscribe();
    };
  }, [toast]);

  return null;
}
