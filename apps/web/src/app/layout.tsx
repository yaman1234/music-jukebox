import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ScrollNavButtons } from "@/components/ScrollNavButtons";

export const metadata: Metadata = {
  title: "SongSangai — Listen Together, Vote Live",
  description:
    "SongSangai (सङ्गै — Together) is a collaborative YouTube jukebox. Create a shared music room or personal playlist, queue songs from any phone, and vote live on what plays next.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "SongSangai",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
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
