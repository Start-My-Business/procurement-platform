import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Inter, served from this app (no call to Google at runtime). Licence: src/app/fonts/Inter-LICENSE.txt
const inter = localFont({ src: "./fonts/Inter-Variable.woff2", variable: "--font-inter", weight: "100 900", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Start My Business", template: "%s | Start My Business" },
  description: "Start My Business customer platform",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${inter.variable} h-full`}>
      <body className="min-h-full font-sans text-[15px] leading-normal">{children}</body>
    </html>
  );
}
