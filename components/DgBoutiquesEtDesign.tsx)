"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, notifierFluxDG } from "@/lib/supabase";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";
import {
  DESIGN_DEFAUT,
  WenzeDesignConfig,
  appliquerDesignSurDocument,
  lireDesignLocal,
} from "@/components/DesignLiveProvider";

type FiltrePartieDG = "TOUTES" | "detail" | "grossiste" | "prestataire";

interface BoutiqueDGItem {
  id: string;
  owner_key: string;
  nom_espace: string;
  proprietaire: string;
  whatsapp: string;
  partie: TypeCompteWenze;
  quartier: string;
  commune: string;
  province: string;
  pays: string;
  nb_annonces_actives: number;
  updated_at?: string;
}

export default function DgBoutiquesEtDesign() {
  const [boutiques, setBoutiques] = useState<BoutiqueDGItem[]>([]);
  const [filtrePartie, setFiltrePartie] = useState<FiltrePartieDG>("TOUTES");
  const [recherche, setRecherche] = useState("");
  const [chargement, setChargement] = useState(true);

  const [design, setDesign] = useState<WenzeDesignConfig>(() =>
    lireDesignLocal()
  );
  const [statutDesign, setStatutDesign] = useState("");
  const [sauvegardeEnCours, setSauvegardeEnCours] = useState(false);

  const chargerBoutiquesDG = useCallback(async () => {
    setChargement(true);
    const listeFusionnee: BoutiqueDGItem[] = [];
    const vus = new Set<string>();

    // 1. Lecture depuis Supabase (vue v_dg_boutiques_parties ou table profiles)
    if (supabase?.from) {
      try {
        const { data } = await supabase
          .from("v_dg_boutiques_parties")
          .select("*");

        if (Array.isArray(data)) {
          for (const row of data) {
            const key = String(row.owner_key || row.id || "");
            if (!key || vus.has(key)) continue;
            vus.add(key);
            listeFusionnee.push({
              id: String(row.id || key),
              owner_key: key,
              nom_espace:
                row.nom_espace || row.nom_boutique || row.nom || "Espace Pro",
              proprietaire: row.proprietaire || row.nom || "Gérant",
              whatsapp: row.whatsapp || row.telephone || "",
              partie: normalizeTypeCompte(row.partie || row.type_compte),
              quartier: row.quartier || "",
              commune: row.commune || "Kinshasa",
              province: row.province || "Kinshasa",
              pays: row.pays || "RD Congo",
              nb_annonces_actives: Number(row.nb_annonces_actives || 0),
              updated_at: row.updated_at,
            });
          }
        }
      } catch {}
    }

    // 2. Complément depuis le cache local (wenze_all_users / wenze_annonces_list)
    if (typeof window !== "undefined") {
      try {
        const rawUsers = localStorage.getItem("wenze_all_users");
        const users = rawUsers ? JSON.parse(rawUsers) : [];
        const rawAnnonces = localStorage.getItem("wenze_annonces_list");
        const annonces = rawAnnonces ? JSON.parse(rawAnnonces) : [];

        if (Array.isArray(users)) {
          for (const u of users) {
            const typeNorm = normalizeTypeCompte(
              u?.typeCompte || u?.type_compte || u?.role
            );
            const aBoutique =
              Boolean(u?.aBoutique || u?.nomBoutique || u?.nomEtablissement) ||
              ["detail", "grossiste", "prestataire"].includes(typeNorm);

            // Exclure les acheteurs purs de la liste des boutiques
            if (!aBoutique || typeNorm === "acheteur") continue;

            const key = String(
              u?.ownerWhatsapp || u?.whatsapp || u?.telephone || u?.id || ""
            );
            if (!key || vus.has(key)) continue;
            vus.add(key);

            const nbActives = Array.isArray(annonces)
              ? annonces.filter(
                  (a: any) =>
                    String(a?.ownerWhatsapp || a?.whatsapp || "") === key &&
                    a?.is_visible !== false
                ).length
              : 0;

            listeFusionnee.push({
              id: String(u?.id || key),
              owner_key: key,
              nom_espace:
                u?.nomBoutique || u?.nomEtablissement || u?.nom || "Boutique",
              proprietaire: u?.nom || "Propriétaire",
              whatsapp: u?.whatsapp || u?.telephone || "",
              partie: typeNorm,
              quartier: u?.quartier || "",
              commune: u?.commune || "Kinshasa",
              province: u?.province || "Kinshasa",
              pays: u?.pays || "RD Congo",
              nb_annonces_actives: nbActives,
            });
          }
        }
      } catch {}
    }

    setBoutiques(listeFusionnee);
    setChargement(false);
  }, []);

  useEffect(() => {
    void chargerBoutiquesDG();
    if (typeof window === "undefined") return;

    const onRefresh = () => {
      void chargerBoutiquesDG();
    };
    window.addEventListener("wenze-update", onRefresh);
    window.addEventListener("storage", onRefresh);

    let channel: any = null;
    if (supabase?.channel) {
      channel = supabase
        .channel("dg-boutiques-live")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "profiles" },
          onRefresh
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "annonces" },
          onRefresh
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener("wenze-update", onRefresh);
      window.removeEventListener("storage", onRefresh);
      if (channel && supabase?.removeChannel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [chargerBoutiquesDG]);

  // Prévisualisation immédiate à chaque changement du DG
  const mettreAJourChampDesign = (
    champ: keyof WenzeDesignConfig,
    valeur: string
  ) => {
    const suivant = { ...design, [champ]: valeur };
    setDesign(suivant);
    appliquerDesignSurDocument(suivant);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("wenze-design-update"));
    }
  };

  // Publication officielle vers Supabase (se répercute en temps réel côté privé)
  const publierDesignTempsReel = async (e: React.FormEvent) => {
    e.preventDefault();
    setSauvegardeEnCours(true);
    setStatutDesign("");

    appliquerDesignSurDocument(design);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("wenze-design-update"));
    }

    try {
      if (supabase?.from) {
        const { error } = await supabase.from("design_config").upsert(
          {
            id: "global",
            couleur_fond: design.couleurFond,
            couleur_surface: design.couleurSurface,
            couleur_bouton: design.couleurBouton,
            couleur_texte: design.couleurTexte,
            rayon_carte: design.rayonCarte,
            nom_plateforme: design.nomPlateforme,
            slogan: design.slogan,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
        if (error) throw error;
      }

      notifierFluxDG(
        "design",
        `Design mis à jour en temps réel (Bouton: ${design.couleurBouton}, Fond: ${design.couleurFond}, Rayon: ${design.rayonCarte})`,
        design
      );
      setStatutDesign(
        "✅ Design appliqué en temps réel sur tous les espaces privés et publics."
      );
    } catch {
      setStatutDesign(
        "⚠️ Design appliqué localement (vérifie la table design_config dans Supabase)."
      );
    } finally {
      setSauvegardeEnCours(false);
    }
  };

  const compteurs = useMemo(() => {
    return {
      total: boutiques.length,
      detail: boutiques.filter((b) => b.partie === "detail").length,
      grossiste: boutiques.filter((b) => b.partie === "grossiste").length,
      prestataire: boutiques.filter((b) => b.partie === "prestataire").length,
    };
  }, [boutiques]);

  const boutiquesFiltrees = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return boutiques.filter((b) => {
      if (filtrePartie !== "TOUTES" && b.partie !== filtrePartie) return false;
      if (!q) return true;
      return (
        b.nom_espace.toLowerCase().includes(q) ||
        b.proprietaire.toLowerCase().includes(q) ||
        b.commune.toLowerCase().includes(q) ||
        b.province.toLowerCase().includes(q) ||
        b.quartier.toLowerCase().includes(q) ||
        b.whatsapp.includes(q)
      );
    });
  }, [boutiques, filtrePartie, recherche]);

  const badgePartie = (partie: TypeCompteWenze) => {
    if (partie === "grossiste") {
      return {
        label: "Grossiste et autres",
        classe: "bg-purple-100 text-purple-800",
      };
    }
    if (partie === "prestataire") {
      return {
        label: "Prestataire de service",
        classe: "bg-emerald-100 text-emerald-800",
      };
    }
    return {
      label: "Vente en détail",
      classe: "bg-amber-100 text-amber-800",
    };
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1 : STUDIO DESIGN DG EN TEMPS RÉEL */}
      <section
        className="p-4 sm:p-5 border shadow-sm space-y-4"
        style={{
          background: "var(--wenze-surface, #FFFFFF)",
          borderRadius: "var(--wenze-radius, 16px)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-black">
              🎨 Studio Design DG (Temps Réel Côté Privé)
            </h2>
            <p className="text-xs text-gray-500">
              Toute modification ici s&apos;applique automatiquement sur les
              espaces privés (Acheteur, Détail, Grossiste, Prestataire).
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDesign(DESIGN_DEFAUT);
              appliquerDesignSurDocument(DESIGN_DEFAUT);
            }}
            className="text-xs font-bold px-3 py-1.5 rounded-xl border bg-gray-50 hover:bg-gray-100"
          >
            Réinitialiser par défaut
          </button>
        </div>

        <form
          onSubmit={publierDesignTempsReel}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs"
        >
          <label className="flex items-center justify-between gap-2 p-2.5 border rounded-xl bg-white">
            <span className="font-bold">Couleur de fond</span>
            <input
              type="color"
              value={design.couleurFond}
              onChange={(e) =>
                mettreAJourChampDesign("couleurFond", e.target.value)
              }
              className="w-8 h-8 cursor-pointer border-0 bg-transparent"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-2.5 border rounded-xl bg-white">
            <span className="font-bold">Couleur des cartes</span>
            <input
              type="color"
              value={design.couleurSurface}
              onChange={(e) =>
                mettreAJourChampDesign("couleurSurface", e.target.value)
              }
              className="w-8 h-8 cursor-pointer border-0 bg-transparent"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-2.5 border rounded-xl bg-white">
            <span className="font-bold">Couleur boutons</span>
            <input
              type="color"
              value={design.couleurBouton}
              onChange={(e) =>
                mettreAJourChampDesign("couleurBouton", e.target.value)
              }
              className="w-8 h-8 cursor-pointer border-0 bg-transparent"
            />
          </label>

          <label className="flex flex-col justify-center gap-1 p-2.5 border rounded-xl bg-white">
            <span className="font-bold">Arrondi des cartes</span>
            <select
              value={design.rayonCarte}
              onChange={(e) =>
                mettreAJourChampDesign("rayonCarte", e.target.value)
              }
              className="border rounded-lg px-2 py-1 font-bold bg-gray-50"
            >
              <option value="8px">Carré léger (8px)</option>
              <option value="12px">Moderne (12px)</option>
              <option value="16px">Standard Wenze (16px)</option>
              <option value="24px">Arrondi doux (24px)</option>
            </select>
          </label>

          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-1">
            {statutDesign ? (
              <span className="text-xs font-bold text-emerald-700">
                {statutDesign}
              </span>
            ) : (
              <span className="text-[11px] text-gray-500">
                Aperçu instantané actif • Cliquez sur Publier pour diffuser à
                tous les utilisateurs connectés.
              </span>
            )}
            <button
              type="submit"
              disabled={sauvegardeEnCours}
              className="px-4 py-2.5 rounded-xl font-black text-white text-xs shadow-sm"
              style={{ background: design.couleurBouton }}
            >
              {sauvegardeEnCours
                ? "Diffusion en cours..."
                : "🚀 Publier le design en temps réel"}
            </button>
          </div>
        </form>
      </section>

      {/* SECTION 2 : BOUTIQUES VISIBLES CÔTÉ DG PAR DIFFÉRENTES PARTIES */}
      <section
        className="p-4 sm:p-5 border shadow-sm space-y-4"
        style={{
          background: "var(--wenze-surface, #FFFFFF)",
          borderRadius: "var(--wenze-radius, 16px)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-black">
              🏪 Boutiques &amp; Espaces Pro par Partie (Vue DG)
            </h2>
            <p className="text-xs text-gray-500">
              Suivi en direct par catégorie : Vente en détail, Grossiste et
              autres, Prestataire de service (0 % commission • Quota max 50
              annonces actives).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void chargerBoutiquesDG()}
            className="text-xs font-bold px-3 py-1.5 rounded-xl border bg-gray-50 hover:bg-gray-100"
          >
            🔄 Actualiser
          </button>
        </div>

        {/* Onglets des différentes parties */}
        <div className="flex flex-wrap gap-2 text-xs">
          {(
            [
              {
                id: "TOUTES",
                label: `Toutes les parties (${compteurs.total})`,
              },
              {
                id: "detail",
                label: `🛍️ Vente en détail (${compteurs.detail})`,
              },
              {
                id: "grossiste",
                label: `📦 Grossiste et autres (${compteurs.grossiste})`,
              },
              {
                id: "prestataire",
                label: `🛠️ Prestataire de service (${compteurs.prestataire})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFiltrePartie(tab.id)}
              className={`px-3 py-2 rounded-xl font-black border transition ${
                filtrePartie === tab.id
                  ? "text-white border-transparent"
                  : "bg-gray-50 text-gray-800 border-gray-200"
              }`}
              style={
                filtrePartie === tab.id
                  ? { background: "var(--wenze-btn, #6C3CE0)" }
                  : undefined
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Rechercher une boutique, un gérant, un quartier, une commune ou une province..."
          className="w-full border rounded-xl px-3 py-2.5 text-xs bg-white"
        />

        {chargement ? (
          <p className="text-xs text-gray-500">
            Chargement des boutiques par partie...
          </p>
        ) : boutiquesFiltrees.length === 0 ? (
          <p className="text-xs text-gray-500">
            Aucune boutique trouvée dans cette partie.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {boutiquesFiltrees.map((b) => {
              const badge = badgePartie(b.partie);
              const waDigits = b.whatsapp.replace(/[^0-9]/g, "");
              return (
                <div
                  key={b.id}
                  className="border p-3.5 bg-white flex flex-col justify-between gap-2.5"
                  style={{ borderRadius: "var(--wenze-radius, 16px)" }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${badge.classe}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-[11px] font-bold text-gray-500">
                        {b.nb_annonces_actives}/50 actives
                      </span>
                    </div>

                    <h3 className="font-black text-sm text-gray-900 truncate">
                      {b.nom_espace}
                    </h3>
                    <p className="text-xs text-gray-600">
                      👤 Gérant : <b>{b.proprietaire}</b>
                    </p>
                    <p className="text-[11px] text-gray-500">
                      📍 {b.quartier ? `Q/ ${b.quartier} • ` : ""}
                      {b.commune} • {b.province} ({b.pays})
                    </p>
                  </div>

                  <div className="pt-2 border-t flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[11px] text-gray-600">
                      {b.whatsapp || "Sans numéro"}
                    </span>
                    {waDigits ? (
                      <a
                        href={`https://wa.me/${waDigits}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-[#25D366] text-white font-black text-[11px]"
                      >
                        💬 WhatsApp
                      </a>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
