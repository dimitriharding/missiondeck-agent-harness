import type { Metadata } from "next";

import { ConvexClientProvider } from "@/components/convex-provider";

import "streamdown/styles.css";

import "./globals.css";

export const metadata: Metadata = {
  title: "MissionDeck",
  description: "Realtime task board between you and your AI assistants.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <ConvexClientProvider>{children}</ConvexClientProvider>
      </body>
    </html>
  );
}
