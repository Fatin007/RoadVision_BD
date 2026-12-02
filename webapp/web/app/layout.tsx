import type { Metadata, Viewport } from "next";
import { Anek_Bangla } from "next/font/google";

import SiteFooter from "./site-footer";
import SiteHeader from "./site-header";
import "./globals.css";

// One family for both scripts. Its width axis gives the condensed, sign-like headings.
const anek = Anek_Bangla({ variable: "--font-anek", subsets: ["latin", "bengali"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: { default: "RoadVision BD", template: "%s · RoadVision BD" },
  description: "Report potholes on Bangladesh roads. Photos are analysed and sent to the responsible city corporation or upazila.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1e2226" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${anek.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
