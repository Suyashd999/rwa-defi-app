import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";

import { KitRuntime } from "@/components/landing/kit-runtime";

// Root layout #2: the landing is its own document (no providers, no wallet, no Tailwind) because the kit's global
// CSS (.grid, .card, .btn, .nav, .wrap, .section, html/body resets) collides with Tailwind and shadcn.
// Owned by the LANDING agent. Attributes the skill requires sit on <html> (data-type, data-radius, data-buttons,
// data-ground, data-motion) and in <head> (page-type, site-kind). The app layout never carries them.

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3200"),
  title: "RWA Vault: RWA lending for verified investors",
  description:
    "Buy tokenized invoices and gold, lock them as collateral and borrow USDC. Each price comes from a formula you can read on-chain, and every holder is KYC-checked.",
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
  openGraph: {
    title: "RWA Vault: RWA lending for verified investors",
    description: "Tokenized invoices and gold with readable pricing, KYC-gated trading and USDC lending.",
    type: "website",
    images: [{ url: "/share.jpg" }],
  },
  twitter: { card: "summary_large_image", images: ["/share.jpg"] },
  // canonical: left out until the product has its own domain
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f7f9f8",
};

const KIT_CSS = [
  "/assets/system.css",
  "/assets/ui/cards.css",
  "/assets/motion/motion.css",
  "/assets/layout/layout.css",
  "/assets/icons/icon.css",
  "/assets/ui/base.css",
  "/assets/diagrams/diagram.css",
  "/assets/landing.css", // this page's own CSS (what sits inside a visual); the kit files above stay unmodified
];

// The printed :root block for teal-on-paper + geist, with the font tokens mapped onto the self-hosted Geist files.
const ROOT_TOKENS = `:root {
  --p-bg: #f7f9f8; --p-surface: #ebf0ee; --p-ink: #06525c; --p-muted: #2f737d;
  --p-accent: #06525c; --p-accent-ink: #f7f9f8; --p-action: #06525c; --p-action-ink: #f7f9f8;
  --p-inv-bg: #06525c; --p-inv-surface: #205d66; --p-inv-ink: #f7f9f8; --p-inv-muted: #c1d0d2;
  --p-inv-accent: #f7f9f8; --p-inv-accent-ink: #06525c; --p-inv-action: #f7f9f8; --p-inv-action-ink: #06525c;
  --font-display: var(--font-geist-sans), "Geist", system-ui, sans-serif;
  --font-text: var(--font-geist-sans), "Geist", system-ui, sans-serif;
  --font-mono: var(--font-geist-mono), "Geist Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  --display-weight: 500;
  --display-tracking: -0.035em;
  --display-tracking-xl: -0.045em;
}`;

const HEAD_ENTER = `document.documentElement.classList.add('m-enter');setTimeout(()=>document.documentElement.classList.add('m-enter-done'),700);document.documentElement.classList.add('mo-js');setTimeout(()=>document.documentElement.classList.add('mo-safe'),2500)`;

export default function LandingLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      data-type="software"
      data-radius="sharp"
      data-buttons="tonal"
      data-ground="sky"
      data-motion=""
      suppressHydrationWarning
    >
      <head>
        <meta name="page-type" content="software" />
        <meta name="site-kind" content="software" />
        {KIT_CSS.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
        <style dangerouslySetInnerHTML={{ __html: ROOT_TOKENS }} />
        <script dangerouslySetInnerHTML={{ __html: HEAD_ENTER }} />
      </head>
      <body>
        {children}
        <KitRuntime />
      </body>
    </html>
  );
}
