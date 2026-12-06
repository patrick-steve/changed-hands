// Landing page. Owned by the landing session (see coordination/OWNERSHIP.md).
// Built on the taste-skill kit (public/assets) plus the shared tokens in globals.css.
// Deal: type software · palette mint-pink-accounts (ledger paper, green) · type Epilogue + JetBrains Mono ·
// hero centred · nav centre · close type · footer statement · rhythm surface pairs · buttons solid ·
// mark wordmark · ground sage · moment line-carries-colour (#builders).
import type { Metadata } from "next";
import { KitHead, KitScripts } from "@/components/landing/KitHead";
import { Nav } from "@/components/landing/Nav";
import { Hero } from "@/components/landing/Hero";
import { Video } from "@/components/landing/Video";
import { Proof } from "@/components/landing/Proof";
import { TryIt } from "@/components/landing/TryIt";
import { UseIt } from "@/components/landing/UseIt";
import { DemoCta } from "@/components/landing/DemoCta";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { WhyEnsv2 } from "@/components/landing/WhyEnsv2";
import { Governed } from "@/components/landing/Governed";
import { Closing } from "@/components/landing/Closing";
import { ActionBar } from "@/components/landing/Nav";
import "@/components/landing/landing.css";

export const metadata: Metadata = {
  title: "Soter: Don't let your agent pay a stranger",
  description:
    "About 75 expired ENS names are re-registered by someone new every day. Soter checks who owns the name before your AI agent pays, and asks you if it changed. Know who you're paying.",
  other: { "page-type": "software", "site-kind": "software" },
};

export default function Home() {
  return (
    <>
      <KitHead />
      <Nav />
      <main id="top">
        <Hero />
        <Proof />
        <HowItWorks />
        <TryIt />
        <UseIt />
        <Video />
        <DemoCta />
        <WhyEnsv2 />
        <Governed />
      </main>
      <Closing />
      <ActionBar />
      <KitScripts />
    </>
  );
}
