import type { Metadata, Viewport } from "next";
import { Epilogue, JetBrains_Mono } from "next/font/google";
import "./globals.css";

// Shared fonts (tokens in globals.css). Epilogue for display and text, JetBrains Mono for
// names, addresses, hashes and version numbers.
const epilogue = Epilogue({
  variable: "--font-epilogue",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

// Absolute URLs for the share image: the deploy's own URL when there is one.
const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Soter: a payment guard for AI agents that pay ENS names",
  description:
    "About 75 expired ENS names are re-registered by someone new every day. Soter makes sure your AI agent never pays the new owner by accident.",
  applicationName: "Soter",
  openGraph: {
    title: "Soter. Names change hands. Your agent notices.",
    description: "About 75 expired ENS names are re-registered by someone new every day. Soter makes sure your AI agent never pays the new owner by accident.",
    siteName: "Soter",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Soter. Names change hands. Your agent notices.",
    description: "About 75 expired ENS names are re-registered by someone new every day. Soter makes sure your AI agent never pays the new owner by accident.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f8f8f8",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-radius="sharp" suppressHydrationWarning className={`${epilogue.variable} ${jetbrainsMono.variable}`}>
      <body className="antialiased">{children}</body>
    </html>
  );
}
