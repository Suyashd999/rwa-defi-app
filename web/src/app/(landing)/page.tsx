import { Closing } from "@/components/landing/closing";
import { Compliance } from "@/components/landing/compliance";
import { Demo } from "@/components/landing/demo";
import { Hero } from "@/components/landing/hero";
import { Lending } from "@/components/landing/lending";
import { LandingNav } from "@/components/landing/nav";
import { Pricing } from "@/components/landing/pricing";
import { Statement } from "@/components/landing/statement";

// "/" is the landing page: one screen a section, server-rendered, no wallet and no providers. The route group
// (landing) has its own root layout (kit CSS, tokens, KitRuntime); the app lives in (app).
export default function LandingPage() {
  return (
    <>
      <LandingNav />
      <main id="top">
        <Hero />
        <Pricing />
        <Statement />
        <Compliance />
        <Lending />
        <Demo />
      </main>
      <Closing />
    </>
  );
}
