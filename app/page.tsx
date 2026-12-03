"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";
import {
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  usd,
  toCDFString,
} from "@/lib/paiement";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";

interface OffreAccueil {
  id: string;
  titre: string;
  description: string;
  categorie: string;
  typeCompte: TypeCompteWenze;
  prixUSD: number;
  prixCDF: number;
  image?: string;
  videoUrl?: string;
  vendeur: string;
  nomBoutique: string;
  whatsapp: string;
  quartier: string;
  commune: string;
  province: string;
  pays: string;
  estFlash?: boolean;
  note?: number;
  avis?: number;
}

interface BoutiqueAccueil {
  id: string;
  ownerKey: string;
  nom: string;
  typeCompte: TypeCompteWenze;
  commune: string;
  province: string;
  whatsapp: string;
  note: string;
  abonnes: string;
}

const CATEGORIES_RAPIDES = [
  { slug: "mode", label: "Mode", emoji: "👕", bg: "#FEF3C7" },
  { slug: "telephones", label: "Téléphones", emoji: "📱", bg: "#EDE9FE" },
  { slug: "electronique", label: "Électronique", emoji: "💻", bg: "#E0F2FE" },
  { slug: "maison", label: "Maison", emoji: "🏠", bg: "#FFEDD5" },
  { slug: "alimentation", label: "Alimentation", emoji: "🍏", bg: "#DCFCE7" },
  { slug: "beaute", label: "Beauté", emoji: "💄", bg: "#FCE7F3" },
  { slug: "pharmacie", label: "Pharmacie", emoji: "💊", bg: "#DBEAFE" },
  { slug: "services", label: "Services", emoji: "🛠️", bg: "#F3E8FF" },
];

function safeParseList(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function lireUtilisateurActif(): any | null {
  try {
    if (typeof window === "undefined") return null;
    const sess: any = lireSession();
    if (sess && typeof sess === "object") return sess;
    const raw = window.localStorage.getItem("wenze_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function estAcheteurPur(user: any): boolean {
  if (!user) return false;
  const typeNorm = normalizeTypeCompte(
    user?.typeCompte || user?.type_compte || user?.role
  );
  const aBoutique = Boolean(
    user?.aBoutique ||
      user?.boutique_id ||
      user?.nomBoutique ||
      user?.nomEtablissement ||
      ["detail", "grossiste", "prestataire"].includes(typeNorm)
  );
  return !aBoutique && typeNorm === "acheteur";
}

function formatPrixCDF(montantUsd: number, taux: number): string {
  const cdf = Math.round(Number(montantUsd || 0) * Number(taux || 2850));
  return `${cdf.toLocaleString("fr-FR")} CDF`;
}

export default function HomePage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const [annoncesBrutes, setAnnoncesBrutes] = useState<any[]>([]);
  const [utilisateursBruts, setUtilisateursBruts] = useState<any[]>([]);
  const [favoris, setFavoris] = useState<string[]>([]);
  const [nbPanier, setNbPanier] = useState<number>(0);
  const [nbNotifsNonLues, setNbNotifsNonLues] = useState<number>(0);

  // Recherche & filtres
  const [requete, setRequete] = useState("");
  const [filtrePole, setFiltrePole] = useState<
    "TOUS" | "detail" | "grossiste" | "prestataire"
  >("TOUS");

  // Compte à rebours Ventes Flash
  const [secondesFlash, setSecondesFlash] = useState<number>(
    4 * 3600 + 27 * 60 + 3
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondesFlash((prev) => (prev > 0 ? prev - 1 : 4 * 3600));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const horlogeFlash = useMemo(() => {
    const h = Math.floor(secondesFlash / 3600);
    const m = Math.floor((secondesFlash % 3600) / 60);
    const s = secondesFlash % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return { h: pad(h), m: pad(m), s: pad(s) };
  }, [secondesFlash]);

  const synchroniserDonnees = useCallback(async () => {
    if (typeof window === "undefined") return;

    const u = lireUtilisateurActif();
    setUser(u);
    setTauxActif(getTauxCDFActif());
    setAnnoncesBrutes(safeParseList("wenze_annonces_list"));
    setUtilisateursBruts(safeParseList("wenze_all_users"));
    setFavoris(safeParseList("wenze_favoris_ids"));

    const panier = safeParseList("wenze_panier");
    setNbPanier(panier.length);

    const owner = cle9(
      u?.ownerWhatsapp || u?.whatsapp || u?.phone_e164 || u?.telephone || ""
    );
    if (owner) {
      const notifs = safeParseList(`wenze_notifications_perso_${owner}`);
      setNbNotifsNonLues(notifs.filter((n: any) => !n?.lu).length);
    } else {
      setNbNotifsNonLues(0);
    }

    try {
      await hydraterDepuisSupabase();
      if (supabase) {
        await chargerConfigTarifsDepuisSupabase(supabase);
      }
      setTauxActif(getTauxCDFActif());
      setAnnoncesBrutes(safeParseList("wenze_annonces_list"));
      setUtilisateursBruts(safeParseList("wenze_all_users"));
    } catch {}
  }, []);

  useEffect(() => {
    void synchroniserDonnees();
    if (typeof window === "undefined") return;

    const onSync = () => {
      void synchroniserDonnees();
    };
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    window.addEventListener("wenze-notifications-update", onSync);

    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
      window.removeEventListener("wenze_annonces_updated", onSync);
      window.removeEventListener("wenze-notifications-update", onSync);
    };
  }, [synchroniserDonnees]);

  const acheteurConnecte = estAcheteurPur(user);

  // Normalisation des offres réelles + respect des règles métier Wenze Wenze
  const offresNormalisees: OffreAccueil[] = useMemo(() => {
    return annoncesBrutes
      .filter((item: any) => {
        if (!item) return false;
        if (
          item.is_visible === false ||
          item.is_public === false ||
          item.masque === true
        ) {
          return false;
        }
        const rawRole = String(
          item.typeCompte || item.type_compte || item.role || "detail"
        )
          .trim()
          .toLowerCase();
        // Jamais de compte acheteur pur dans les résultats publics
        if (rawRole === "acheteur" || rawRole === "client") return false;

        const typeNorm = normalizeTypeCompte(rawRole);
        // Si l'utilisateur connecté est un acheteur pur : uniquement vente au détail et prestataires
        if (acheteurConnecte && typeNorm === "grossiste") return false;

        return true;
      })
      .map((item: any, idx: number) => {
        const typeNorm = normalizeTypeCompte(
          item.typeCompte ||
            item.type_compte ||
            item.typeAnnonce ||
            item.categorie ||
            "detail"
        );
        const prixUsd = Number(item.prixUSD ?? item.prix ?? 0);
        const images = Array.isArray(item.images) ? item.images : [];
        return {
          id: String(item.id || `offre_${idx}`),
          titre: String(item.titre || item.nom || "Article Wenze"),
          description: String(item.description || ""),
          categorie: String(item.categorie || "Général"),
          typeCompte: typeNorm === "acheteur" ? "detail" : typeNorm,
          prixUSD: prixUsd,
          prixCDF:
            Number(item.prixCDF || 0) > 0
              ? Number(item.prixCDF)
              : Math.round(prixUsd * tauxActif),
          image: item.image || images[0] || "",
          videoUrl: item.videoUrl || item.video || "",
          vendeur: String(item.vendeur || item.nomVendeur || "Vendeur Wenze"),
          nomBoutique: String(
            item.nomBoutique || item.vendeur || "Boutique Wenze"
          ),
          whatsapp: String(item.whatsapp || item.ownerWhatsapp || ""),
          quartier: String(item.quartier || ""),
          commune: String(item.commune || "Kinshasa"),
          province: String(item.province || "Kinshasa"),
          pays: String(item.pays || "RD Congo"),
          estFlash: Boolean(item.estFlash || item.flash || idx < 4),
          note: Number(item.note || 4.7),
          avis: Number(item.avis || 120 + idx * 17),
        };
      });
  }, [annoncesBrutes, acheteurConnecte, tauxActif]);

  // Filtrage selon la recherche et le pôle sélectionné
  const offresFiltrees = useMemo(() => {
    const q = requete.trim().toLowerCase();
    return offresNormalisees.filter((o) => {
      if (filtrePole !== "TOUS" && o.typeCompte !== filtrePole) return false;
      if (!q) return true;
      return (
        o.titre.toLowerCase().includes(q) ||
        o.description.toLowerCase().includes(q) ||
        o.categorie.toLowerCase().includes(q) ||
        o.nomBoutique.toLowerCase().includes(q) ||
        o.commune.toLowerCase().includes(q) ||
        o.province.toLowerCase().includes(q)
      );
    });
  }, [offresNormalisees, requete, filtrePole]);

  // Boutiques populaires réelles (exclut strictement tout acheteur pur)
  const boutiquesPopulaires: BoutiqueAccueil[] = useMemo(() => {
    const vus = new Set<string>();
    const resultat: BoutiqueAccueil[] = [];

    for (const u of utilisateursBruts) {
      if (!u) continue;
      const typeNorm = normalizeTypeCompte(
        u.typeCompte || u.type_compte || u.role
      );
      const aBoutique = Boolean(
        u.aBoutique ||
          u.nomBoutique ||
          u.nomEtablissement ||
          ["detail", "grossiste", "prestataire"].includes(typeNorm)
      );
      if (!aBoutique || typeNorm === "acheteur") continue;
      if (acheteurConnecte && typeNorm === "grossiste") continue;

      const key = String(u.ownerWhatsapp || u.whatsapp || u.id || "");
      if (!key || vus.has(key)) continue;
      vus.add(key);

      resultat.push({
        id: String(u.id || key),
        ownerKey: key,
        nom: String(u.nomBoutique || u.nomEtablissement || u.nom || "Boutique"),
        typeCompte: typeNorm,
        commune: String(u.commune || "Kinshasa"),
        province: String(u.province || "Kinshasa"),
        whatsapp: String(u.whatsapp || u.telephone || ""),
        note: "4.8",
        abonnes: "1.2K",
      });
    }

    // Complément depuis les boutiques présentes sur les annonces publiées
    for (const o of offresNormalisees) {
      const key = o.whatsapp || o.nomBoutique;
      if (!key || vus.has(key)) continue;
      vus.add(key);
      resultat.push({
        id: `btq_${o.id}`,
        ownerKey: key,
        nom: o.nomBoutique,
        typeCompte: o.typeCompte,
        commune: o.commune,
        province: o.province,
        whatsapp: o.whatsapp,
        note: String(o.note || "4.7"),
        abonnes: "850",
      });
    }

    return resultat.slice(0, 8);
  }, [utilisateursBruts, offresNormalisees, acheteurConnecte]);

  const ventesFlash = useMemo(
    () => offresFiltrees.filter((o) => o.estFlash).slice(0, 6),
    [offresFiltrees]
  );

  const toggleFavori = (id: string) => {
    if (typeof window === "undefined") return;
    const suivant = favoris.includes(id)
      ? favoris.filter((f) => f !== id)
      : [id, ...favoris];
    setFavoris(suivant);
    window.localStorage.setItem("wenze_favoris_ids", JSON.stringify(suivant));
  };

  const ajouterAuPanier = (offre: OffreAccueil) => {
    if (typeof window === "undefined") return;
    const panier = safeParseList("wenze_panier");
    const nouveau = [
      {
        id: offre.id,
        titre: offre.titre,
        prixUSD: offre.prixUSD,
        prixCDF: offre.prixCDF,
        vendeur: offre.nomBoutique,
        whatsapp: offre.whatsapp,
        quantite: 1,
      },
      ...panier,
    ];
    window.localStorage.setItem("wenze_panier", JSON.stringify(nouveau));
    setNbPanier(nouveau.length);
    notifierFluxDG(
      "commande",
      `Ajout panier : "${offre.titre}" (${formatPrixCDF(
        offre.prixUSD,
        tauxActif
      )})`,
      { offreId: offre.id }
    );
    window.dispatchEvent(new Event("wenze-update"));
  };

  return (
    <div
      className="min-h-dvh pb-24 md:pb-10"
      style={{
        background: "var(--wenze-bg, #FFFBF0)",
        color: "var(--wenze-text, #111827)",
      }}
    >
      {/* CONTENEUR RESPONSIVE MULTI-ÉCRANS (TÉLÉPHONE, TABLETTE, PC) */}
      <div className="w-full max-w-[460px] sm:max-w-xl md:max-w-4xl lg:max-w-6xl mx-auto px-3 sm:px-5 pt-3 space-y-5">
        {/* 1. EN-TÊTE STYLE MAQUETTE */}
        <header className="flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 min-w-0">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center text-white font-black text-xl shadow-sm shrink-0"
              style={{
                background:
                  "linear-gradient(135deg, var(--wenze-btn, #6C3CE0) 0%, #F97316 100%)",
              }}
            >
              W
            </div>
            <div className="min-w-0">
              <div className="font-black text-base leading-none tracking-tight text-[#4C1D95] truncate">
                WENZE WENZE
              </div>
              <p className="text-[10px] font-bold text-gray-500 truncate mt-0.5">
                Kinshasa &amp; 26 provinces RDC • 0 % commission
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/notifications"
              aria-label="Notifications"
              className="relative w-9 h-9 rounded-full bg-white border flex items-center justify-center shadow-xs"
            >
              <span className="text-base">🔔</span>
              {nbNotifsNonLues > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center">
                  {nbNotifsNonLues}
                </span>
              ) : null}
            </Link>

            <Link
              href="/panier"
              aria-label="Panier"
              className="relative w-9 h-9 rounded-full bg-white border flex items-center justify-center shadow-xs"
            >
              <span className="text-base">🛒</span>
              {nbPanier > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center">
                  {nbPanier}
                </span>
              ) : null}
            </Link>

            <Link
              href={
                user
                  ? acheteurConnecte
                    ? "/acheteur"
                    : "/profil"
                  : "/connexion"
              }
              aria-label="Compte"
              className="w-9 h-9 rounded-full text-white font-black text-xs flex items-center justify-center shadow-xs"
              style={{ background: "var(--wenze-btn, #6C3CE0)" }}
            >
              {user?.nom ? String(user.nom).slice(0, 2).toUpperCase() : "👤"}
            </Link>
          </div>
        </header>

        {/* 2. BARRE DE RECHERCHE */}
        <div className="flex items-center gap-2 bg-white border rounded-full pl-4 pr-1.5 py-1.5 shadow-xs">
          <span className="text-gray-400 text-sm">🔍</span>
          <input
            type="text"
            value={requete}
            onChange={(e) => setRequete(e.target.value)}
            placeholder="Que recherchez-vous à Kinshasa ou en province ?"
            className="flex-1 min-w-0 text-xs sm:text-sm bg-transparent outline-none text-gray-800"
          />
          {requete ? (
            <button
              type="button"
              onClick={() => setRequete("")}
              className="text-xs text-gray-400 px-1.5"
            >
              ✕
            </button>
          ) : null}
          <button
            type="button"
            onClick={() =>
              router.push(acheteurConnecte ? "/acheteur" : "/categories")
            }
            className="w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0"
            style={{ background: "var(--wenze-btn, #6C3CE0)" }}
            aria-label="Rechercher"
          >
            🔎
          </button>
        </div>

        {/* 3. BANNIÈRE HÉRO PRINCIPALE */}
        <section
          className="p-4 sm:p-6 text-white shadow-md relative overflow-hidden"
          style={{
            borderRadius: "var(--wenze-radius, 16px)",
            background:
              "linear-gradient(125deg, #3B0764 0%, var(--wenze-btn, #6C3CE0) 58%, #F97316 100%)",
          }}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="md:col-span-2 space-y-2">
              <span className="inline-block text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15">
                1 $ = {tauxActif.toLocaleString("fr-FR")} FC • 0 % Commission
              </span>
              <h1 className="text-xl sm:text-2xl md:text-3xl font-black leading-tight">
                Wenze Wenze — Achetez, Vendez, Gagnez.
              </h1>
              <p className="text-xs sm:text-sm text-white/90 max-w-xl">
                Connectez-vous directement aux boutiques et prestataires de
                Kinshasa et des 26 provinces de la RDC sans intermédiaire.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href="/publier"
                  className="px-4 py-2 rounded-full bg-amber-400 text-gray-950 font-black text-xs shadow-xs"
                >
                  + Publier une offre
                </Link>
                <Link
                  href="/video"
                  className="px-4 py-2 rounded-full bg-white/20 hover:bg-white/30 text-white font-black text-xs"
                >
                  🎬 Wenze Vidéo
                </Link>
              </div>
            </div>

            <div className="hidden md:flex flex-col items-end justify-center text-right space-y-1.5">
              <div className="bg-white/15 backdrop-blur-xs rounded-2xl p-3 text-xs space-y-1">
                <p className="font-black">
                  📦 {offresNormalisees.length} offres actives
                </p>
                <p className="font-bold text-amber-200">
                  🏪 {boutiquesPopulaires.length} boutiques vérifiées
                </p>
                <p className="text-[11px] text-white/80">
                  Contact direct WhatsApp RDC
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. GRILLE DES CATÉGORIES RAPIDES */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-sm sm:text-base">
              Catégories rapides
            </h2>
            <Link
              href="/categories"
              className="text-xs font-bold text-[#6C3CE0]"
            >
              Voir tout &gt;
            </Link>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 sm:gap-3">
            {CATEGORIES_RAPIDES.map((cat) => (
              <Link
                key={cat.slug}
                href={`/categories/${cat.slug}`}
                className="flex flex-col items-center gap-1.5 p-2 rounded-2xl bg-white border hover:shadow-xs transition text-center"
              >
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center text-lg"
                  style={{ background: cat.bg }}
                >
                  {cat.emoji}
                </div>
                <span className="text-[11px] font-bold text-gray-800 truncate w-full">
                  {cat.label}
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* 5. LES 3 PÔLES WENZE WENZE (COMME SUR LA MAQUETTE) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-sm sm:text-base">
              Espaces Wenze Wenze
            </h2>
            {filtrePole !== "TOUS" ? (
              <button
                type="button"
                onClick={() => setFiltrePole("TOUS")}
                className="text-xs font-bold text-orange-600 underline"
              >
                Afficher tout
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            <button
              type="button"
              onClick={() =>
                setFiltrePole((p) => (p === "detail" ? "TOUS" : "detail"))
              }
              className={`p-3 sm:p-4 border text-center space-y-1.5 transition ${
                filtrePole === "detail"
                  ? "ring-2 ring-[#6C3CE0] bg-purple-50"
                  : "bg-white"
              }`}
              style={{ borderRadius: "var(--wenze-radius, 16px)" }}
            >
              <div className="w-11 h-11 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-xl">
                ❤️
              </div>
              <div className="font-black text-xs sm:text-sm leading-tight">
                Vente en détail
              </div>
              <p className="text-[10px] text-gray-500">Particuliers &amp; boutiques</p>
            </button>

            {!acheteurConnecte ? (
              <button
                type="button"
                onClick={() =>
                  setFiltrePole((p) =>
                    p === "grossiste" ? "TOUS" : "grossiste"
                  )
                }
                className={`p-3 sm:p-4 border text-center space-y-1.5 transition ${
                  filtrePole === "grossiste"
                    ? "ring-2 ring-[#6C3CE0] bg-purple-50"
                    : "bg-white"
                }`}
                style={{ borderRadius: "var(--wenze-radius, 16px)" }}
              >
                <div className="w-11 h-11 mx-auto rounded-full bg-amber-100 text-amber-700 flex items-center justify-center text-xl">
                  🏪
                </div>
                <div className="font-black text-xs sm:text-sm leading-tight">
                  Vente en gros et autres
                </div>
                <p className="text-[10px] text-gray-500">Lots &amp; fournisseurs</p>
              </button>
            ) : (
              <Link
                href="/acheteur"
                className="p-3 sm:p-4 border bg-white text-center space-y-1.5 flex flex-col justify-center"
                style={{ borderRadius: "var(--wenze-radius, 16px)" }}
              >
                <div className="w-11 h-11 mx-auto rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-xl">
                  📍
                </div>
                <div className="font-black text-xs sm:text-sm leading-tight">
                  Recherche par Quartier
                </div>
                <p className="text-[10px] text-gray-500">Espace Acheteur</p>
              </Link>
            )}

            <button
              type="button"
              onClick={() =>
                setFiltrePole((p) =>
                  p === "prestataire" ? "TOUS" : "prestataire"
                )
              }
              className={`p-3 sm:p-4 border text-center space-y-1.5 transition ${
                filtrePole === "prestataire"
                  ? "ring-2 ring-[#6C3CE0] bg-purple-50"
                  : "bg-white"
              }`}
              style={{ borderRadius: "var(--wenze-radius, 16px)" }}
            >
              <div className="w-11 h-11 mx-auto rounded-full bg-purple-100 text-[#6C3CE0] flex items-center justify-center text-xl">
                🛠️
              </div>
              <div className="font-black text-xs sm:text-sm leading-tight">
                Prestataires de services
              </div>
              <p className="text-[10px] text-gray-500">Métiers &amp; expertise</p>
            </button>
          </div>
        </section>

        {/* 6. VENTES FLASH AVEC COMPTE À REBOURS */}
        <section
          className="p-3.5 sm:p-4 border space-y-3"
          style={{
            background: "var(--wenze-surface, #FFFFFF)",
            borderRadius: "var(--wenze-radius, 16px)",
          }}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-base">🔥</span>
              <h2 className="font-black text-sm sm:text-base">Ventes Flash</h2>
              <div className="flex items-center gap-1 text-[11px] font-black">
                <span className="px-1.5 py-0.5 rounded bg-gray-900 text-white">
                  {horlogeFlash.h}
                </span>
                <span>:</span>
                <span className="px-1.5 py-0.5 rounded bg-gray-900 text-white">
                  {horlogeFlash.m}
                </span>
                <span>:</span>
                <span className="px-1.5 py-0.5 rounded bg-orange-600 text-white">
                  {horlogeFlash.s}
                </span>
              </div>
            </div>
            <Link
              href="/flash-vente"
              className="text-xs font-bold text-[#6C3CE0]"
            >
              Voir tout &gt;
            </Link>
          </div>

          {ventesFlash.length === 0 ? (
            <p className="text-xs text-gray-500">
              Aucune vente flash publiée pour le moment.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {ventesFlash.map((off) => (
                <Link
                  key={off.id}
                  href={`/produit/${encodeURIComponent(off.id)}`}
                  className="border rounded-xl p-2 bg-gray-50/60 hover:bg-white transition space-y-1.5"
                >
                  <div className="aspect-square rounded-lg bg-white border overflow-hidden flex items-center justify-center">
                    {off.image ? (
                      <img
                        src={off.image}
                        alt={off.titre}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-2xl">⚡</span>
                    )}
                  </div>
                  <p className="text-xs font-bold truncate">{off.titre}</p>
                  <p className="text-xs font-black text-orange-600">
                    {off.prixUSD > 0
                      ? formatPrixCDF(off.prixUSD, tauxActif)
                      : "Sur devis"}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* 7. BOUTIQUES POPULAIRES (EXCLUT TOUT COMPTE ACHETEUR) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-sm sm:text-base">
              🏪 Boutiques populaires
            </h2>
            <Link
              href="/boutiques"
              className="text-xs font-bold text-[#6C3CE0]"
            >
              Voir tout &gt;
            </Link>
          </div>

          {boutiquesPopulaires.length === 0 ? (
            <div
              className="p-4 border bg-white text-xs text-gray-500"
              style={{ borderRadius: "var(--wenze-radius, 16px)" }}
            >
              Les boutiques créées par nos vendeurs et prestataires apparaîtront
              ici automatiquement.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {boutiquesPopulaires.map((btq) => (
                <div
                  key={btq.id}
                  className="p-3 border bg-white flex flex-col items-center text-center justify-between gap-2"
                  style={{ borderRadius: "var(--wenze-radius, 16px)" }}
                >
                  <div className="w-11 h-11 rounded-full bg-gray-900 text-white font-black text-sm flex items-center justify-center">
                    {btq.nom.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 w-full">
                    <h3 className="font-black text-xs truncate">{btq.nom}</h3>
                    <p className="text-[10px] text-gray-500 truncate">
                      {btq.commune} • {btq.province}
                    </p>
                    <p className="text-[11px] font-bold text-amber-600 mt-0.5">
                      ★ {btq.note} • {btq.abonnes}
                    </p>
                  </div>
                  <Link
                    href={`/boutiques?q=${encodeURIComponent(btq.nom)}`}
                    className="w-full py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-[11px] font-black text-gray-800"
                  >
                    Voir la boutique
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 8. RECOMMANDÉ POUR VOUS (VOS DONNÉES RÉELLES EN CDF & USD) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-sm sm:text-base">
              🛍️ Recommandé pour vous
            </h2>
            <Link
              href="/categories"
              className="text-xs font-bold text-[#6C3CE0]"
            >
              Voir tout &gt;
            </Link>
          </div>

          {offresFiltrees.length === 0 ? (
            <div
              className="p-5 border bg-white text-center space-y-2"
              style={{ borderRadius: "var(--wenze-radius, 16px)" }}
            >
              <p className="text-xs text-gray-600">
                Aucune offre ne correspond à votre filtre actuel.
              </p>
              <Link
                href="/publier"
                className="inline-block px-4 py-2 rounded-xl text-xs font-black text-white"
                style={{ background: "var(--wenze-btn, #6C3CE0)" }}
              >
                Publier la première annonce (0 % commission)
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {offresFiltrees.slice(0, 12).map((off) => {
                const estFav = favoris.includes(off.id);
                return (
                  <div
                    key={off.id}
                    className="border bg-white overflow-hidden flex flex-col justify-between shadow-2xs"
                    style={{ borderRadius: "var(--wenze-radius, 16px)" }}
                  >
                    <div>
                      <div className="relative aspect-square bg-gray-50 flex items-center justify-center overflow-hidden">
                        <Link
                          href={`/produit/${encodeURIComponent(off.id)}`}
                          className="w-full h-full flex items-center justify-center"
                        >
                          {off.image ? (
                            <img
                              src={off.image}
                              alt={off.titre}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-3xl">📦</span>
                          )}
                        </Link>
                        <button
                          type="button"
                          onClick={() => toggleFavori(off.id)}
                          aria-label="Favori"
                          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white/90 border flex items-center justify-center text-xs shadow-2xs"
                        >
                          {estFav ? "❤️" : "🤍"}
                        </button>
                      </div>

                      <div className="p-2.5 space-y-1">
                        <Link
                          href={`/produit/${encodeURIComponent(off.id)}`}
                          className="font-bold text-xs text-gray-900 line-clamp-1 block"
                        >
                          {off.titre}
                        </Link>
                        <p className="font-black text-xs text-gray-950">
                          {off.prixUSD > 0
                            ? formatPrixCDF(off.prixUSD, tauxActif)
                            : "Sur devis"}
                        </p>
                        {off.prixUSD > 0 ? (
                          <p className="text-[10px] text-gray-500">
                            {usd(off.prixUSD)} • {off.commune}
                          </p>
                        ) : null}
                        <p className="text-[10px] font-bold text-amber-600">
                          ★ {off.note} ({off.avis})
                        </p>
                      </div>
                    </div>

                    <div className="px-2.5 pb-2.5">
                      <button
                        type="button"
                        onClick={() => ajouterAuPanier(off)}
                        className="w-full py-1.5 rounded-xl text-white font-black text-[11px]"
                        style={{ background: "var(--wenze-btn, #6C3CE0)" }}
                      >
                        + Panier
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 9. BANNIÈRE BOOST VISIBILITÉ (ÉCRAN 2 DE LA MAQUETTE) */}
        <section
          className="p-4 sm:p-5 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
          style={{
            borderRadius: "var(--wenze-radius, 16px)",
            background: "linear-gradient(135deg, #4C1D95 0%, #6C3CE0 100%)",
          }}
        >
          <div className="space-y-1">
            <h2 className="font-black text-base sm:text-lg">
              📣 Boostez votre visibilité !
            </h2>
            <p className="text-xs text-white/85 max-w-md">
              Mettez vos produits et services en tête des recherches à Kinshasa
              et dans les 26 provinces de la RDC.
            </p>
            <Link
              href="/abonnement"
              className="inline-block mt-1 px-4 py-1.5 rounded-full bg-white text-[#4C1D95] font-black text-xs"
            >
              Découvrir les formules →
            </Link>
          </div>
          <div className="text-4xl self-end sm:self-center">📢</div>
        </section>
      </div>

      {/* 10. BARRE DE NAVIGATION BASSE MOBILE (5 ONGLETS COMME LA MAQUETTE) */}
      <nav className="fixed bottom-0 left-0 right-0 md:hidden bg-white border-t z-40 px-2 py-1.5">
        <div className="max-w-[460px] mx-auto grid grid-cols-5 text-center text-[10px] font-bold">
          <Link href="/" className="flex flex-col items-center text-[#6C3CE0]">
            <span className="text-base">🏠</span>
            <span>Accueil</span>
          </Link>
          <Link
            href="/categories"
            className="flex flex-col items-center text-gray-600"
          >
            <span className="text-base">🎛️</span>
            <span>Catégories</span>
          </Link>
          <Link
            href="/video"
            className="flex flex-col items-center text-gray-600"
          >
            <span className="text-base">🎬</span>
            <span>Vidéo</span>
          </Link>
          <Link
            href="/panier"
            className="relative flex flex-col items-center text-gray-600"
          >
            <span className="text-base">🛒</span>
            <span>Panier</span>
            {nbPanier > 0 ? (
              <span className="absolute top-0 right-3 px-1 rounded-full bg-red-600 text-white text-[9px] font-black">
                {nbPanier}
              </span>
            ) : null}
          </Link>
          <Link
            href={
              user ? (acheteurConnecte ? "/acheteur" : "/profil") : "/connexion"
            }
            className="flex flex-col items-center text-gray-600"
          >
            <span className="text-base">👤</span>
            <span>Compte</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
