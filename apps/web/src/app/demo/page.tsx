// Interactive demo. Owned by the demo session (see coordination/OWNERSHIP.md).
// Talks to the product only through /api/* (see coordination/API.md).
import type { Metadata } from "next";
import { DemoApp } from "@/components/demo/DemoApp";
import "./demo.css";

export const metadata: Metadata = {
  title: "Steal Alice's name · Changed Hands live demo",
  description:
    "Take an ENS name from Alice, then watch your AI agent refuse to pay you. Real Sepolia transactions, no wallet needed.",
};

export default async function Demo({ searchParams }: { searchParams: Promise<{ steal?: string | string[] }> }) {
  const { steal } = await searchParams;
  const name = Array.isArray(steal) ? steal[0] : steal;
  return <DemoApp steal={name?.trim() || undefined} />;
}
