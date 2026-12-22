import type { Metadata } from "next";
import "./globals.css";
import { ScrollNavButtons } from "@/components/ScrollNavButtons";

export const metadata: Metadata = {
  title: "VibeQueue — Collaborative YouTube Jukebox",
  description: "Create a group playlist, add YouTube tracks, and vote on what plays next in real time.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {children}
        <ScrollNavButtons />
      </body>
    </html>
  );
}
