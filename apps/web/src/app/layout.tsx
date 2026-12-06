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

export const metadata: Metadata = {
  title: "Changed Hands: a payment guard for AI agents that pay ENS names",
  description:
    "75 ENS names change hands every day. Changed Hands stops your agent from paying the new owner by accident and asks you first.",
  openGraph: {
    title: "Changed Hands",
    description: "Names change hands. Your agent notices.",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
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
