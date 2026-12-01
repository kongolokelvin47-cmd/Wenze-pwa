"use client";

import React, { useCallback, useEffect } from "react";
import { supabase } from "../lib/supabase";
import {
  chargerConfigTarifsDepuisSupabase,
  getGrilleTarifaireComplete,
  getTauxCDFActif,
} from "../lib/paiement";

interface ThemePayload {
  theme?: "clair" | "sombre" | "creme";
  fond?: string;
  surface?: string;
  texte?: string;
  main?: string;
  btn?: string;
  radius?: "12px" | "16px" | "24px";
  font?: "sans" | "serif" | "mono";
}

function appliquerStylesGlobaux() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const rawDesign = localStorage.getItem("wenze_theme_design");
    const rawCfg = localStorage.getItem("wenze_config_publique");
    const d: ThemePayload = rawDesign ? JSON.parse(rawDesign) : {};
    const c = rawCfg ? JSON.parse(rawCfg) : {};

    const theme = d.theme || "clair";
    const fond =
      d.fond ||
      (theme === "sombre"
        ? "#0F1115"
        : theme === "creme"
        ? "#FFFBF0"
        : "#F9FAFB");
    const surface = d.surface || (theme === "sombre" ? "#181B22" : "#FFFFFF");
    const texte = d.texte || (theme === "sombre" ? "#F9FAFB" : "#111827");
    const main = d.main || c.main || "#FF6B00";
    const btn = d.btn || c.btn || "#111111";
    const radius = d.radius || "16px";
    const font = d.font || "sans";

    const root = document.documentElement;
    root.style.setProperty("--wenze-bg", fond);
    root.style.setProperty("--wenze-surface", surface);
    root.style.setProperty("--wenze-text", texte);
    root.style.setProperty("--wenze-main", main);
    root.style.setProperty("--wenze-btn", btn);
    root.style.setProperty("--wenze-radius", radius);
    root.dataset.wenzeTheme = theme;
    root.dataset.wenzeFont = font;
    root.style.setProperty("--wenze-primary", main);
root.style.setProperty("--wenze-card", surface);
    

    document.body.style.backgroundColor = fond;
    document.body.style.color = texte;
  } catch {}
}

export function GlobalBridgeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const synchroniserTout = useCallback(async () => {
    appliquerStylesGlobaux();
    getTauxCDFActif();
    getGrilleTarifaireComplete();

    if (supabase) {
      await chargerConfigTarifsDepuisSupabase(supabase);
      appliquerStylesGlobaux();
    }
  }, []);

  useEffect(() => {
    void synchroniserTout();

    const onSync = () => {
      appliquerStylesGlobaux();
    };

    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-dg-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    window.addEventListener("wenze-design-update", onSync);

    if (!supabase) {
      return () => {
        window.removeEventListener("storage", onSync);
        window.removeEventListener("wenze-update", onSync);
        window.removeEventListener("wenze-dg-update", onSync);
        window.removeEventListener("wenze-tarifs-update", onSync);
        window.removeEventListener("wenze-design-update", onSync);
      };
    }

    const ch = supabase
      .channel("wenze-global-bridge")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "config_publique" },
        (payload: any) => {
          try {
            if (payload?.new) {
              localStorage.setItem(
                "wenze_config_publique",
                JSON.stringify(payload.new)
              );
              if (payload.new?.tarifs_json?.design) {
                localStorage.setItem(
                  "wenze_theme_design",
                  JSON.stringify(payload.new.tarifs_json.design)
                );
              }
            }
          } catch {}
          void synchroniserTout();
          window.dispatchEvent(new Event("wenze-tarifs-update"));
          window.dispatchEvent(new Event("wenze-design-update"));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-dg-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
      window.removeEventListener("wenze-design-update", onSync);
    };
  }, [synchroniserTout]);

  return <>{children}</>;
  }
      
