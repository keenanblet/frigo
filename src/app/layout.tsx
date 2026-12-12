import type { Metadata, Viewport } from "next";
import { Inter, Newsreader } from "next/font/google";
import { ToastProvider } from "@/components/ui/toast";
import { ServiceWorkerRegistrar } from "@/components/pwa/service-worker-registrar";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Frigo", template: "%s · Frigo" },
  description: "Le frigo partagé du foyer : ce qu'il faut manger en premier, sans gaspiller.",
  applicationName: "Frigo",
  appleWebApp: { capable: true, title: "Frigo", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F5F0" },
    { media: "(prefers-color-scheme: dark)", color: "#151513" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${inter.variable} ${newsreader.variable} h-full`}>
      <body className="min-h-dvh bg-paper text-ink">
        <ToastProvider>
          {children}
          <ServiceWorkerRegistrar />
        </ToastProvider>
      </body>
    </html>
  );
}
