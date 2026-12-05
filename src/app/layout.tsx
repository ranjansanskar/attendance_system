import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RegisterServiceWorker } from "@/components/register-sw";
import { FloatingThemeToggle, themeScript } from "@/components/theme-toggle";
import "./globals.css";

// Fonts are bundled in src/app/fonts (Latin only, SIL Open Font License), so the build never downloads anything.
const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});
const jakarta = localFont({
  src: "./fonts/plus-jakarta-sans-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-jakarta",
  display: "swap",
});
const caveat = localFont({
  src: "./fonts/caveat-latin-600-normal.woff2",
  weight: "600",
  variable: "--font-caveat",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Ranjan Tutorials Attendance", template: "%s · Ranjan Tutorials" },
  description: "Automatic attendance for Ranjan Tutorials",
  appleWebApp: { capable: true, title: "Attendance", statusBarStyle: "default" },
  icons: { apple: "/icon-192.png" },
};

export const viewport: Viewport = { themeColor: "#0f2a5c" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: the theme script sets class/style on <html> before React loads.
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={`${inter.variable} ${jakarta.variable} ${caveat.variable} font-sans antialiased`}>
        {children}
        <FloatingThemeToggle />
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
