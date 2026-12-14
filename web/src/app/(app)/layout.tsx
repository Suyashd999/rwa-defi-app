import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";

import "../globals.css";
import { Providers } from "../providers";
import { AppFooter } from "@/components/app/app-footer";
import { SiteHeader } from "@/components/site-header";

// Geist is self-hosted: the `geist` package ships next/font/local files, so the build never fetches from Google.
// GeistSans.variable / GeistMono.variable define --font-geist-sans / --font-geist-mono, which globals.css maps to the type tokens.

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3200"),
  title: "RWA Vault",
  description:
    "Buy tokenized invoices and gold, lock them as collateral and borrow USDC. Every price comes from a formula you can read on-chain.",
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
  openGraph: {
    title: "RWA Vault: RWA lending for verified investors",
    description: "Tokenized real-world assets with readable pricing, KYC-gated trading and collateralized USDC lending.",
    type: "website",
    images: [{ url: "/share.jpg" }],
  },
  twitter: { card: "summary_large_image", title: "RWA Vault", images: ["/share.jpg"] },
  // canonical stays unset until the product has its own domain
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f7f9f8",
  colorScheme: "light",
};

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <Providers>
          <SiteHeader />
          <main id="top" className="app-container min-h-[calc(100dvh-6rem)] pt-[calc(var(--app-nav)+2rem)] pb-24 outline-none">
            {children}
          </main>
          <AppFooter />
        </Providers>
      </body>
    </html>
  );
}
