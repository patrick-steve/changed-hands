// Landing page. Owned by the landing session (see coordination/OWNERSHIP.md).
// Built on the taste-skill kit (public/assets) plus the shared tokens in globals.css.
// Deal: type software · palette mint-pink-accounts (ledger paper, green) · type Epilogue + JetBrains Mono ·
// hero centred · nav centre · close type · footer statement · rhythm surface pairs · buttons solid ·
// mark wordmark · ground sage · moment line-carries-colour (#ensv2).
import type { Metadata } from "next";
import { KitHead, KitScripts } from "@/components/landing/KitHead";
import { Nav } from "@/components/landing/Nav";
import { Hero } from "@/components/landing/Hero";
import { Proof } from "@/components/landing/Proof";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { WhyEnsv2 } from "@/components/landing/WhyEnsv2";
import { Governed } from "@/components/landing/Governed";
import { Closing } from "@/components/landing/Closing";
import { ActionBar } from "@/components/landing/Nav";
import "@/components/landing/landing.css";

export const metadata: Metadata = {
  title: "Changed Hands: a payment guard for AI agents that pay ENS names",
  description:
    "About 75 expired ENS names are re-registered by someone new every day. Changed Hands makes sure your AI agent never pays the new owner by accident.",
  other: { "page-type": "software", "site-kind": "software" },
};

// Mock data must look mock (STEERING.md rule 7): DEMO_MOCK is on unless set to "0".
const MOCK = process.env.DEMO_MOCK !== "0";

export default function Home() {
  return (
    <>
      <KitHead />
      <Nav />
      <main id="top">
        <Hero />
        <Proof mock={MOCK} />
        <HowItWorks />
        <WhyEnsv2 />
        <Governed />
      </main>
      <Closing />
      <ActionBar />
      <KitScripts />
    </>
  );
}
