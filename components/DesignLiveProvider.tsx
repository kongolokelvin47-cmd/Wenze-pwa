"use client";

import { useEffect } from "react";
import { supabase } from "@/lib/supabase";

export interface WenzeDesignConfig {
  couleurFond: string;
  couleurSurface: string;
  couleurBouton: string;
  couleurTexte: string;
  rayonCarte: string;
  nomPlateforme: string;
  slogan: string;
}

export const DESIGN_DEFAUT: WenzeDesignConfig = {
  couleurFond: "#FFFBF0",
  couleurSurface: "#FFFFFF",
  couleurBouton: "#6C3CE0",
  couleurTexte: "#111827",
  rayonCarte: "16px",
  nomPlateforme: "WENZE WENZE",
  slogan: "Kinshasa & 26 provinces RDC • 0 % commission",
};

export function appliquerDesignSurDocument(cfg: Partial<WenzeDesignConfig>) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const merged: WenzeDesignConfig = { ...DESIGN_DEFAUT, ...cfg };
  const root = document.documentElement;

  root.style.setProperty("--wenze-bg", merged.couleurFond);
  root.style.setProperty("--wenze-surface", merged.couleurSurface);
  root.style.setProperty("--wenze-btn", merged.couleurBouton);
  root.style.setProperty("--wenze-text", merged.couleurTexte);
  root.style.setProperty("--wenze-radius", merged.rayonCarte);

  try {
    localStorage.setItem(
      "wenze_theme_design",
      JSON.stringify({
        bg: merged.couleurFond,
        surface: merged.couleurSurface,
        btn: merged.couleurBouton,
        text: merged.couleurTexte,
        radius: merged.rayonCarte,
        nomPlateforme: merged.nomPlateforme,
        slogan: merged.slogan,
      })
    );
    localStorage.setItem("wenze_design_pub", JSON.stringify(merged));
  } catch {}
}

export function lireDesignLocal(): WenzeDesignConfig {
  if (typeof window === "undefined") return DESIGN_DEFAUT;
  try {
    const rawPub = localStorage.getItem("wenze_design_pub");
    if (rawPub) {
      return { ...DESIGN_DEFAUT, ...JSON.parse(rawPub) };
    }
    const rawTheme = localStorage.getItem("wenze_theme_design");
    if (rawTheme) {
      const t = JSON.parse(rawTheme);
      return {
        ...DESIGN_DEFAUT,
        couleurFond: t.bg || DESIGN_DEFAUT.couleurFond,
        couleurSurface: t.surface || DESIGN_DEFAUT.couleurSurface,
        couleurBouton: t.btn || DESIGN_DEFAUT.couleurBouton,
        couleurTexte: t.text || DESIGN_DEFAUT.couleurTexte,
        rayonCarte: t.radius || DESIGN_DEFAUT.rayonCarte,
        nomPlateforme: t.nomPlateforme || DESIGN_DEFAUT.nomPlateforme,
        slogan: t.slogan || DESIGN_DEFAUT.slogan,
      };
    }
  } catch {}
  return DESIGN_DEFAUT;
}

export default function DesignLiveProvider() {
  useEffect(() => {
    // 1. Application immédiate depuis le cache local
    appliquerDesignSurDocument(lireDesignLocal());

    // 2. Chargement initial depuis Supabase
    const chargerDepuisSupabase = async () => {
      if (!supabase?.from) return;
      try {
        const { data } = await supabase
          .from("design_config")
          .select("*")
          .eq("id", "global")
          .maybeSingle();

        if (data) {
          appliquerDesignSurDocument({
            couleurFond: data.couleur_fond || DESIGN_DEFAUT.couleurFond,
            couleurSurface: data.couleur_surface || DESIGN_DEFAUT.couleurSurface,
            couleurBouton: data.couleur_bouton || DESIGN_DEFAUT.couleurBouton,
            couleurTexte: data.couleur_texte || DESIGN_DEFAUT.couleurTexte,
            rayonCarte: data.rayon_carte || DESIGN_DEFAUT.rayonCarte,
            nomPlateforme: data.nom_plateforme || DESIGN_DEFAUT.nomPlateforme,
            slogan: data.slogan || DESIGN_DEFAUT.slogan,
          });
          window.dispatchEvent(new Event("wenze-design-update"));
        }
      } catch {}
    };

    void chargerDepuisSupabase();

    // 3. Écoute temps réel Supabase (dès que le DG enregistre une modification)
    let channel: any = null;
    if (supabase?.channel) {
      channel = supabase
        .channel("wenze-design-realtime")
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "design_config",
            filter: "id=eq.global",
          },
          (payload: any) => {
            const row = payload?.new;
            if (!row) return;
            appliquerDesignSurDocument({
              couleurFond: row.couleur_fond || DESIGN_DEFAUT.couleurFond,
              couleurSurface: row.couleur_surface || DESIGN_DEFAUT.couleurSurface,
              couleurBouton: row.couleur_bouton || DESIGN_DEFAUT.couleurBouton,
              couleurTexte: row.couleur_texte || DESIGN_DEFAUT.couleurTexte,
              rayonCarte: row.rayon_carte || DESIGN_DEFAUT.rayonCarte,
              nomPlateforme: row.nom_plateforme || DESIGN_DEFAUT.nomPlateforme,
              slogan: row.slogan || DESIGN_DEFAUT.slogan,
            });
            window.dispatchEvent(new Event("wenze-design-update"));
          }
        )
        .subscribe();
    }

    // 4. Écoute inter-onglets / événements locaux
    const onLocalSync = () => {
      appliquerDesignSurDocument(lireDesignLocal());
    };
    window.addEventListener("storage", onLocalSync);
    window.addEventListener("wenze-design-update", onLocalSync);

    return () => {
      window.removeEventListener("storage", onLocalSync);
      window.removeEventListener("wenze-design-update", onLocalSync);
      if (channel && supabase?.removeChannel) {
        void supabase.removeChannel(channel);
      }
    };
  }, []);

  return null;
                         }
            
