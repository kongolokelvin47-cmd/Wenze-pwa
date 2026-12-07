import type { Metadata, Viewport } from "next";
import "./globals.css";
import { GlobalBridgeProvider } from "./GlobalBridgeProvider";
import SplashScreen from "./components/SplashScreen";

export const metadata: Metadata = {
  title: "WENZE WENZE BUSINESS - Achetez, Vendez, Gagnez à Kinshasa",
  description:
    "Le marketplace qui booste votre business à Kinshasa. Mode, téléphones, beauté, maison, services Pro. 0% commission. Wenze Video 60s.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "WENZE WENZE",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: "/icon-192.png",
    apple: "/icon-192.png",
  },
  keywords: [
    "Wenze",
    "Wenze Business",
    "Kinshasa",
    "marketplace RDC",
    "vendre Kinshasa",
    "acheter Kinshasa",
    "0% commission",
  ],
};

export const viewport: Viewport = {
  themeColor: "#6C3CE0",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

const BRIDGE_SYNC_SCRIPT = `
(function () {
  try {
    var rawDesign = localStorage.getItem("wenze_theme_design");
    var rawCfg = localStorage.getItem("wenze_config_publique");
    var d = rawDesign ? JSON.parse(rawDesign) : {};
    var c = rawCfg ? JSON.parse(rawCfg) : {};
    var theme = d.theme || "clair";
    var fond = d.fond || (theme === "sombre" ? "#0F1115" : theme === "creme" ? "#FFFBF0" : "#F9FAFB");
    var surface = d.surface || (theme === "sombre" ? "#181B22" : "#FFFFFF");
    var texte = d.texte || (theme === "sombre" ? "#F9FAFB" : "#111827");
    var main = d.main || c.main || "#FF6B00";
    var btn = d.btn || c.btn || "#111111";
    var radius = d.radius || "16px";
    var font = d.font || "sans";
    var root = document.documentElement;
    root.style.setProperty("--wenze-bg", fond);
    root.style.setProperty("--wenze-surface", surface);
    root.style.setProperty("--wenze-text", texte);
    root.style.setProperty("--wenze-main", main);
    root.style.setProperty("--wenze-btn", btn);
    root.style.setProperty("--wenze-radius", radius);
    root.dataset.wenzeTheme = theme;
    root.dataset.wenzeFont = font;
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <link rel="manifest" href="/manifest.json" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="WENZE WENZE" />
        <script dangerouslySetInnerHTML={{ __html: BRIDGE_SYNC_SCRIPT }} />
      </head>
      <body className="bg-gray-50 antialiased min-h-screen">
        <SplashScreen />
        <GlobalBridgeProvider>{children}</GlobalBridgeProvider>
      </body>
    </html>
  );
}
