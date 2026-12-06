// Interactive demo. Owned by the demo session (see coordination/OWNERSHIP.md).
// Talks to the product only through /api/* (see coordination/API.md).
import type { Metadata } from "next";
import { DemoApp } from "@/components/demo/DemoApp";
import "./demo.css";

export const metadata: Metadata = {
  title: "Steal Alice's name · Soter live demo",
  description:
    "Take an ENS name from Alice, then watch your AI agent refuse to pay you. Real Sepolia transactions, no wallet needed.",
};

type Params = { steal?: string | string[]; record?: string | string[] };
const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);

export default async function Demo({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const name = first(p.steal)?.trim();
  // /demo?record=1: clean frames for the video (no free-text chat, no Next dev indicator).
  return <DemoApp steal={name || undefined} record={first(p.record) === "1"} />;
}
