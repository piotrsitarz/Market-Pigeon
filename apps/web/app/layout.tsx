import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Market Pigeon",
  description: "Evidence-first intelligence for Robinhood Chain.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
