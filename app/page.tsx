"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CATEGORIES_BOUTIQUES,
  normalizeCategorieBoutique,
  normalizeTypeCompte,
} from "@/lib/categories";
import {
  toCDFString,
  usd,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  verifierAbonnement,
  isCompteCache,
  checkFreemiumWenze,
} from "@/lib/paiement";
import { estConnecte, exigerCompte, lireSession } from "@/lib/connexion";
import {
  supabase,
  TABLES,
  estActif,
  notifierFluxDG,
  hydraterDepuisSupabase,
  getConfig,
} from "@/lib/supabase";
import {
  AnnonceCard,
  ImageViewer,
  BottomNav,
  fmtUSD,
  waLink,
  APP_NAME,
} from "./HomeParts";

export const dynamic = "force-dynamic";

const MAX_ANNONCES_ACTIVES = 50;
const MAX_GRILLE_MOBILE = 18;

export const PROVINCES_RDC = [
  "Kinshasa",
  "Kongo-Central",
  "Kwango",
  "Kwilu",
  "Mai-Ndombe",
  "Kasaï",
  "Kasaï-Central",
  "Kasaï-Oriental",
  "Lomami",
  "Sankuru",
  "Maniema",
  "Sud-Kivu",
  "Nord-Kivu",
  "Ituri",
  "Haut-Uele",
  "Bas-Uele",
  "Tshopo",
  "Mongala",
  "Nord-Ubangi",
  "Sud-Ubangi",
  "Équateur",
  "Tshuapa",
  "Tanganyika",
  "Haut-Lomami",
  "Lualaba",
  "Haut-Katanga",
] as const;

export const COMMUNES_KINSHASA = [
  "Bandalungwa",
  "Barumbu",
  "Bumbu",
  "Gombe",
  "Kalamu",
  "Kasa-Vubu",
  "Kimbanseke",
  "Kinshasa",
  "Kintambo",
  "Kisenso",
  "Lemba",
  "Limete",
  "Lingwala",
  "Makala",
  "Maluku",
  "Masina",
  "Matete",
  "Mont-Ngafula",
  "Ndjili",
  "Ngaba",
  "Ngaliema",
  "Ngiri-Ngiri",
  "Nsele",
  "Selembao",
] as const;

export function distanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const cleanWa = (n: any): string =>
  (n || "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");

function isSafeImageSrc(src: any): boolean {
  if (typeof src !== "string" || !src) return false;
  if (src.startsWith("data:video")) return false;
  if (src.startsWith("data:") && src.length > 250000) return false;
  return true;
}

function readList(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function readUser(): any {
  try {
    if (typeof window === "undefined") return null;
    const sess: any = lireSession();
    if (sess && typeof sess === "object") return sess;
    const raw = localStorage.getItem("wenze_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getOwnerKey(user: any): string {
  if (!user) return "";
  const wa = cleanWa(
    user.ownerWhatsapp || user.whatsapp || user.phone_e164 || user.telephone
  );
  const id = String(user.id || user.uid || user.email || "")
    .trim()
    .toLowerCase();
  return wa || id || "";
}

function estAcheteurSansBoutique(u: any): boolean {
  if (!u || typeof u !== "object") return false;
  const typeCompte = normalizeTypeCompte(
    u?.typeCompte ||
      u?.type_compte ||
      u?.role ||
      u?.activiteSlug ||
      u?.activite
  );
  const aEspacePro = Boolean(
    u?.aBoutique ||
      u?.boutique_id ||
      u?.nomBoutique ||
      u?.nomEtablissement ||
      typeCompte === "detail" ||
      typeCompte === "grossiste" ||
      typeCompte === "prestataire"
  );
  if (aEspacePro) return false;
  return (
    typeCompte === "acheteur" ||
    u?.estAcheteur === true ||
    u?.searchable === false
  );
}

function estOffreGros(a: any): boolean {
  const t = String(
    a?.typeAnnonce ||
      a?.typeOffre ||
      a?.type_annonce ||
      a?.typeCompte ||
      a?.role ||
      ""
  )
    .trim()
    .toLowerCase();
  return t === "gros" || t.includes("grossiste") || t.includes("b2b");
}

function estOffreService(a: any): boolean {
  const cat = String(
    a?.categorieBoutique || a?.categorieId || a?.categorie || ""
  ).toLowerCase();
  const typeC = String(a?.typeCompte || a?.role || "").toLowerCase();
  return (
    cat.includes("service") ||
    cat.includes("prestataire") ||
    typeC.includes("prestataire")
  );
}

function readDesign(): any {
  try {
    if (typeof window === "undefined") return {};
    const rawCfg = localStorage.getItem("wenze_config_publique");
    const rawDesign = localStorage.getItem("wenze_theme_design");
    const rawPub = localStorage.getItem("wenze_design_pub");
    const cfg = rawCfg ? JSON.parse(rawCfg) : {};
    const themeDesign = rawDesign ? JSON.parse(rawDesign) : {};
    const pub = rawPub ? JSON.parse(rawPub) : {};
    const mapped = getConfig(cfg);
    return {
      titre: cfg?.titre || pub?.titre || mapped.title,
      slogan: cfg?.slogan || pub?.slogan || mapped.slogan,
      whatsapp: cfg?.whatsapp || pub?.whatsapp || mapped.whats,
      logo: isSafeImageSrc(
        cfg?.logo || pub?.logo || themeDesign?.logo || mapped.logo
      )
        ? cfg?.logo || pub?.logo || themeDesign?.logo || mapped.logo
        : "",
      couleur:
        themeDesign?.main ||
        pub?.couleur ||
        cfg?.couleur ||
        mapped.main ||
        "#6C3CE0",
      couleurBouton:
        themeDesign?.btn ||
        pub?.couleurBouton ||
        cfg?.couleurBouton ||
        mapped.btn ||
        "#6C3CE0",
      couleurFond:
        themeDesign?.bg ||
        pub?.couleurFond ||
        cfg?.couleurFond ||
        "#FFFBF0",
      rayonCarte: pub?.rayonCarte || themeDesign?.radius || "16px",
      maintenance: Boolean(cfg?.maintenance ?? pub?.maintenance ?? false),
      ...pub,
    };
  } catch {}
  return {};
}

function safeWriteStorage(key: string, value: string): boolean {
  try {
    if (typeof window === "undefined") return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_DESIGN = {
  titre: "Wenze Wenze",
  slogan: "Là où les opportunités deviennent une réalité.",
  whatsapp: "+243810000000",
  logo: "",
  couleur: "#6C3CE0",
  couleurBouton: "#6C3CE0",
  couleurFond: "#FFFBF0",
  rayonCarte: "16px",
  maintenance: false,
};

export default function WenzeBusiness() {
  const router = useRouter();
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncLockRef = useRef(false);

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [utilisateursBruts, setUtilisateursBruts] = useState<any[]>([]);
  const [favoris, setFavoris] = useState<string[]>([]);
  const [selectedCat, setSelectedCat] = useState<string>("all");
  const [selectedZone, setSelectedZone] = useState<string>("all");
  const [filtrePole, setFiltrePole] = useState<
    "TOUS" | "detail" | "grossiste" | "prestataire"
  >("TOUS");
  const [modalCategoriesOuvert, setModalCategoriesOuvert] = useState(false);
  const [notifsPerso, setNotifsPerso] = useState<any[]>([]);
  const [modalNotifsOuvert, setModalNotifsOuvert] = useState(false);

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

  const [selectedImage, setSelectedImage] = useState<any>(null);
  const [activiteToast, setActiviteToast] = useState("");
  const [, setAb] = useState<any>(null);
  const [cartCount, setCartCount] = useState(0);
  const [, setVisiteur] = useState(false);
  const [moi, setMoi] = useState<any>(null);
  const [design, setDesign] = useState<any>(DEFAULT_DESIGN);
  const [, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2850)
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const monTypeCompte = normalizeTypeCompte(
    moi?.typeCompte || moi?.type_compte || moi?.role
  );
  const monRole = moi?.role || (moi?.estVendeur ? "vendeur" : "client");
  const jeSuisDG =
    moi?.roleAdmin === "dg" || moi?.role === "dg" || moi?.role === "DG";
  const jeSuisGrossiste =
    monRole === "grossiste" || monTypeCompte === "grossiste" || jeSuisDG;
  const estAcheteurSimple =
    !jeSuisDG &&
    !jeSuisGrossiste &&
    (monTypeCompte === "acheteur" ||
      String(monRole).toLowerCase() === "client");
  const maCommune = moi?.commune || "Kinshasa";
  const ownerKey = useMemo(() => getOwnerKey(moi), [moi]);

  const unreadNotifsCount = useMemo(
    () => notifsPerso.filter((n: any) => !n?.lu).length,
    [notifsPerso]
  );

  const marquerNotifsLus = useCallback(() => {
    if (typeof window === "undefined") return;
    const updated = notifsPerso.map((n: any) => ({ ...n, lu: true }));
    setNotifsPerso(updated);
    const key = ownerKey
      ? `wenze_notifications_perso_${ownerKey}`
      : "wenze_notifications_perso";
    safeWriteStorage(key, JSON.stringify(updated));
  }, [notifsPerso, ownerKey]);

  const afficherToast = useCallback((messageActivite: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setActiviteToast(messageActivite);
    toastTimerRef.current = setTimeout(() => {
      setActiviteToast("");
    }, 2400);
  }, []);

  const notifierActiviteEtDG = useCallback(
    (
      typeFlux: "navigation" | "paiement" | "boutique" | "moderation",
      messageActivite: string,
      payload: Record<string, any> = {}
    ) => {
      afficherToast(messageActivite);
      try {
        notifierFluxDG(typeFlux, messageActivite, {
          ...payload,
          acteur: ownerKey || "visiteur",
        });
      } catch {}
    },
    [afficherToast, ownerKey]
  );

  const loadAnnonces = useCallback(() => {
    try {
      const usersList = readList("wenze_all_users").slice(0, 100);
      setUtilisateursBruts(usersList);

      const usersMap = new Map<string, any>();
      for (const u of usersList) {
        const wa = cleanWa(u.ownerWhatsapp || u.whatsapp || u.telephone);
        if (wa) usersMap.set(wa, u);
      }
      const cur = readUser();
      setMoi(cur);

      const curKey = getOwnerKey(cur);
      const rawPerso = curKey
        ? readList(`wenze_notifications_perso_${curKey}`)
        : readList("wenze_notifications_perso");
      setNotifsPerso(rawPerso);

      if (cur && !estAcheteurSansBoutique(cur)) {
        const wa = cleanWa(cur.ownerWhatsapp || cur.whatsapp || cur.telephone);
        if (wa) usersMap.set(wa, cur);
      }

      const statuts = new Map<string, { cache: boolean; abv: any }>();
      const statutDe = (wa: string) => {
        let s = statuts.get(wa);
        if (!s) {
          const vendeur = usersMap.get(wa);
          s = { cache: false, abv: null };
          if (vendeur) {
            try {
              s.cache = Boolean(isCompteCache(vendeur));
              s.abv = checkFreemiumWenze(vendeur, 0);
            } catch {}
          }
          statuts.set(wa, s);
        }
        return s;
      };

      const nowMs = Date.now();
      const fixed = readList("wenze_annonces_list")
        .filter((a: any) => {
          if (!a || a.is_visible === false || a.masque === true) return false;
          if (a.is_public === false) return false;
          if (
            a.statut &&
            !estActif(a.statut) &&
            String(a.statut).toUpperCase() !== "ACTIVE"
          ) {
            return false;
          }
          const expMs = a.expiresAt ? new Date(a.expiresAt).getTime() : 0;
          if (expMs > 0 && expMs < nowMs) return false;
          return true;
        })
        .map((a: any) => ({
          a,
          wa: cleanWa(a.ownerWhatsapp || a.whatsapp || a.telephone),
        }))
        .filter((x: any) => {
          const vendeur = usersMap.get(x.wa);
          if (vendeur && estAcheteurSansBoutique(vendeur)) return false;
          return !statutDe(x.wa).cache;
        })
        .slice(0, MAX_ANNONCES_ACTIVES)
        .map((x: any) => {
          const a = x.a;
          const abv = statutDe(x.wa).abv;
          const prix = Number(a.prixUSD || a.prix || 0);
          const remiseNum = Number(a.remise || 0);
          const photoSafe = isSafeImageSrc(a.photo) ? a.photo : "";
          const catBoutique = normalizeCategorieBoutique(
            a.categorieBoutique || a.categorieId || a.categorie || "vente-detail"
          );
          return {
            ...a,
            photo: photoSafe,
            province: a.province || "Kinshasa",
            commune: a.commune || "",
            quartier: a.quartier || "",
            avenue: a.avenue || "",
            is_public: true,
            is_visible: true,
            venteFlash: Boolean(
              a.venteFlash ||
                a.vente_flash ||
                a.flashSale ||
                a.isFlash ||
                remiseNum > 0
            ),
            remise: remiseNum,
            categorieBoutique: catBoutique,
            categorieId: catBoutique,
            prix,
            prixCDF: toCDFString(prix),
            isVideo:
              !!a.isVideo ||
              (typeof a.photo === "string" && a.photo.startsWith("data:video")),
            isBoosted:
              !!a.boostUntil && new Date(a.boostUntil).getTime() > nowMs,
            isPayant: !!abv?.isPaye,
            vendeurBadge: abv?.badge || "🆓",
            vendeurPalier: abv?.palierId || "0% commission",
            _wa: x.wa,
          };
        });
      setAnnonces(fixed);
    } catch {
      setAnnonces([]);
    }
  }, []);

  useEffect(() => {
    const refreshLocalState = () => {
      if (syncLockRef.current) return;
      syncLockRef.current = true;
      try {
        setDesign({ ...DEFAULT_DESIGN, ...readDesign() });
        setTauxActif(Number(getTauxCDFActif() || 2850));
        setFavoris(readList("wenze_favoris_ids"));
        setCartCount(readList("wenze_panier").length);
        setVisiteur(!estConnecte());
        try {
          setAb(verifierAbonnement());
        } catch {}
        loadAnnonces();
      } finally {
        window.setTimeout(() => {
          syncLockRef.current = false;
        }, 50);
      }
    };

    refreshLocalState();

    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) {
          await chargerConfigTarifsDepuisSupabase(supabase);
        }
        refreshLocalState();
      } catch {}
    })();

    window.addEventListener("storage", refreshLocalState);
    window.addEventListener("wenze-update", refreshLocalState);
    window.addEventListener("wenze-design-update", refreshLocalState);
    window.addEventListener("wenze-tarifs-update", refreshLocalState);
    return () => {
      window.removeEventListener("storage", refreshLocalState);
      window.removeEventListener("wenze-update", refreshLocalState);
      window.removeEventListener("wenze-design-update", refreshLocalState);
      window.removeEventListener("wenze-tarifs-update", refreshLocalState);
    };
  }, [loadAnnonces]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 200);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    const pullSupabaseAnnonces = async () => {
      try {
        const { data } = await supabase
          .from(TABLES.annonces)
          .select("*")
          .order("id", { ascending: false })
          .limit(MAX_ANNONCES_ACTIVES);
        if (!active || !Array.isArray(data) || data.length === 0) return;

        const currentLocal = readList("wenze_annonces_list");
        const localById = new Map(
          currentLocal.map((item: any) => [String(item.id), item])
        );

        const merged = data.map((row: any) => {
          const existing = localById.get(String(row.id)) || {};
          return {
            ...existing,
            id: row.id,
            titre: row.titre || existing.titre || "Article WENZE",
            description: row.description ?? existing.description ?? "",
            prix: Number(row.prix ?? existing.prix ?? 0),
            prixUSD: Number(
              row.prix ?? existing.prixUSD ?? existing.prix ?? 0
            ),
            categorieId:
              row.categorie || existing.categorieId || "vente-detail",
            province: row.province || existing.province || "Kinshasa",
            commune: row.commune || existing.commune || "",
            whatsapp: row.whatsapp || existing.whatsapp || "",
            ownerWhatsapp: row.whatsapp || existing.ownerWhatsapp || "",
            boutique_id: row.boutique_id || existing.boutique_id,
            photo: isSafeImageSrc(row.image_url)
              ? row.image_url
              : isSafeImageSrc(existing.photo)
              ? existing.photo
              : "",
            venteFlash: Boolean(row.vente_flash ?? existing.venteFlash),
            statut: row.statut || existing.statut || "ACTIVE",
            is_public: row.statut !== "MASQUEE",
            is_visible: row.statut !== "MASQUEE",
          };
        });

        for (const loc of currentLocal) {
          if (!merged.some((m: any) => String(m.id) === String(loc.id))) {
            merged.push(loc);
          }
        }

        safeWriteStorage(
          "wenze_annonces_list",
          JSON.stringify(merged.slice(0, MAX_ANNONCES_ACTIVES))
        );
        loadAnnonces();
      } catch {}
    };

    void pullSupabaseAnnonces();

    const ch = supabase
      .channel("wenze-accueil-annonces")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: TABLES.annonces },
        () => {
          if (active) void pullSupabaseAnnonces();
        }
      )
      .subscribe();

    return () => {
      active = false;
      try {
        supabase.removeChannel(ch);
      } catch {}
    };
  }, [loadAnnonces]);

  const filtered = useMemo(() => {
    let list = [...annonces];

    if (estAcheteurSimple) {
      list = list.filter((a) => !estOffreGros(a));
    }

    if (selectedZone !== "all") {
      const z = selectedZone.toLowerCase();
      list = list.filter(
        (a) =>
          String(a.province || "").toLowerCase().includes(z) ||
          String(a.commune || "").toLowerCase().includes(z) ||
          String(a.quartier || "").toLowerCase().includes(z)
      );
    }

    if (filtrePole === "detail") {
      list = list.filter((a) => !estOffreGros(a) && !estOffreService(a));
    } else if (filtrePole === "grossiste" && !estAcheteurSimple) {
      list = list.filter(
        (a) => estOffreGros(a) || a.categorieBoutique === "vente-gros"
      );
    } else if (filtrePole === "prestataire") {
      list = list.filter((a) => estOffreService(a));
    }

    if (selectedCat !== "all") {
      list = list.filter((a) => a.categorieBoutique === selectedCat);
    }

    if (debounced) {
      const s = debounced.toLowerCase();
      list = list.filter(
        (a) =>
          String(a.titre || "").toLowerCase().includes(s) ||
          String(a.description || "").toLowerCase().includes(s) ||
          String(a.province || "").toLowerCase().includes(s) ||
          String(a.commune || "").toLowerCase().includes(s)
      );
    }

    const time = (a: any) =>
      new Date(a.created_at || a.createdAt || 0).getTime();

    return list
      .sort((a, b) => {
        if (a.isBoosted !== b.isBoosted) return a.isBoosted ? -1 : 1;
        if (a.isPayant !== b.isPayant) return a.isPayant ? -1 : 1;
        return time(b) - time(a);
      })
      .slice(0, MAX_ANNONCES_ACTIVES);
  }, [
    annonces,
    estAcheteurSimple,
    selectedZone,
    filtrePole,
    debounced,
    selectedCat,
  ]);

  const grilleAnnonces = useMemo(
    () => filtered.slice(0, MAX_GRILLE_MOBILE),
    [filtered]
  );

  const boutiquesPopulaires = useMemo(() => {
    const vus = new Set<string>();
    const res: any[] = [];

    for (const u of utilisateursBruts) {
      if (!u || estAcheteurSansBoutique(u)) continue;
      const typeNorm = normalizeTypeCompte(
        u.typeCompte || u.type_compte || u.role
      );
      if (estAcheteurSimple && typeNorm === "grossiste") continue;
      const key = String(u.ownerWhatsapp || u.whatsapp || u.id || "");
      if (!key || vus.has(key)) continue;
      vus.add(key);
      res.push({
        id: String(u.id || key),
        nom: String(u.nomBoutique || u.nomEtablissement || u.nom || "Boutique"),
        commune: String(u.commune || "Kinshasa"),
        note: "4.8",
        abonnes: "1.2K",
      });
    }

    for (const a of annonces) {
      const nomBtq = String(a.nomBoutique || a.ownerName || "Boutique Wenze");
      const key = a._wa || nomBtq;
      if (!key || vus.has(key)) continue;
      vus.add(key);
      res.push({
        id: `btq_${a.id}`,
        nom: nomBtq,
        commune: String(a.commune || "Kinshasa"),
        note: "4.7",
        abonnes: "850",
      });
    }
    return res.slice(0, 4);
  }, [utilisateursBruts, annonces, estAcheteurSimple]);

  const videosMaquette = useMemo(() => {
    return filtered
      .filter((a: any) => a.isVideo || a.video || a.videoUrl)
      .slice(0, 4);
  }, [filtered]);

  const ventesFlash = useMemo(
    () => filtered.filter((a: any) => a.venteFlash).slice(0, 4),
    [filtered]
  );

  const recommandations = useMemo(() => {
    return [...filtered]
      .sort((a: any, b: any) => {
        const aScore =
          (a.recommandeParDG ? 4 : 0) +
          (String(a.commune || "").toLowerCase() === maCommune.toLowerCase()
            ? 2
            : 0) +
          (a.isPayant ? 1 : 0);
        const bScore =
          (b.recommandeParDG ? 4 : 0) +
          (String(b.commune || "").toLowerCase() === maCommune.toLowerCase()
            ? 2
            : 0) +
          (b.isPayant ? 1 : 0);
        return bScore - aScore;
      })
      .slice(0, 4);
  }, [filtered, maCommune]);

  const optionsModalCategories = useMemo(() => {
    const cats = Array.isArray(CATEGORIES_BOUTIQUES)
      ? CATEGORIES_BOUTIQUES
      : [];
    return [
      {
        id: "all",
        emoji: "🌐",
        titre: "Tout le service",
        description: "Vente en détail, gros et prestataires disponibles",
        count: filtered.length,
      },
      ...cats
        .filter((c) => {
          if (estAcheteurSimple && c.id === "vente-gros") return false;
          return true;
        })
        .map((c) => ({
          id: String(c.id),
          emoji: c.icon || "🛍️",
          titre: c.label || c.titreCourt || c.id,
          description: c.titreCourt || "",
          count: filtered.filter((a) => a.categorieBoutique === c.id).length,
        })),
    ];
  }, [filtered, estAcheteurSimple]);

  const choisirCategorieModal = (catId: string) => {
    setSelectedCat(catId);
    setModalCategoriesOuvert(false);
    afficherToast(`Filtre : ${catId}`);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  };

  const toggleFavori = (id: string) => {
    if (typeof window === "undefined") return;
    const keyStr = String(id);
    const existe = favoris.includes(keyStr);
    const suivant = existe
      ? favoris.filter((f) => f !== keyStr)
      : [keyStr, ...favoris];
    setFavoris(suivant);
    safeWriteStorage("wenze_favoris_ids", JSON.stringify(suivant));

    const prevFavs = readList("wenze_favoris");
    if (existe) {
      safeWriteStorage(
        "wenze_favoris",
        JSON.stringify(
          prevFavs.filter((item: any) => String(item?.id) !== keyStr)
        )
      );
    } else {
      const cible = annonces.find((a: any) => String(a.id) === keyStr);
      if (cible) {
        safeWriteStorage(
          "wenze_favoris",
          JSON.stringify([cible, ...prevFavs].slice(0, 100))
        );
      }
    }
    afficherToast(existe ? "Retiré des favoris" : "Ajouté aux favoris");
  };

  const waClean = (design.whatsapp || "").toString().replace(/[^0-9]/g, "");
  const goBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };
  const goWhatsAppDG = () => {
    if (!waClean) return;
    window.open(
      `https://wa.me/${waClean}?text=${encodeURIComponent(
        "Bonjour WENZE, je veux des infos"
      )}`,
      "_blank",
      "noopener"
    );
  };

  const toggleRecommande = (id: string) => {
    if (!jeSuisDG) return;
    const list = readList("wenze_annonces_list").map((a: any) =>
      String(a.id) === String(id)
        ? { ...a, recommandeParDG: !a.recommandeParDG }
        : a
    );
    if (safeWriteStorage("wenze_annonces_list", JSON.stringify(list))) {
      loadAnnonces();
      notifierActiviteEtDG(
        "moderation",
        `Recommandation modifiée sur annonce #${id}`,
        { annonceId: id }
      );
    }
  };

  const addPanier = (a: any) => {
    if (!exigerCompte(router, "/")) return;
    try {
      const panier = readList("wenze_panier");
      if (panier.some((p: any) => String(p.id) === String(a.id))) {
        afficherToast("Déjà dans le panier");
        return;
      }
      const estGros = estOffreGros(a);
      const minGros = estGros ? Number(a.minimumCommande || 10) : 1;
      if (estGros && !jeSuisGrossiste) {
        afficherToast("Accès gros réservé aux Grossistes/DG");
        return;
      }
      const prixUnitaire = estGros
        ? Number(a.prixGros || a.prix || 0)
        : Number(a.prix || 0);

      panier.push({
        id: a.id,
        titre: a.titre,
        prix: a.prix,
        prixUSD: a.prix,
        prixCDF: a.prixCDF,
        categorieId: a.categorieBoutique || a.categorieId,
        province: a.province || "Kinshasa",
        commune: a.commune || "",
        quartier: a.quartier || "",
        avenue: a.avenue || "",
        ville: a.ville || a.province || "Kinshasa",
        ownerWhatsapp: a._wa,
        whatsapp: a._wa,
        ownerName: a.ownerName || "",
        stock: a.stock || 1,
        qty: minGros,
        quantite: minGros,
        typeAnnonce: a.typeAnnonce,
        prixGros: Number(a.prixGros || 0),
        uniteGros: a.uniteGros || "Carton",
        minimumCommande: minGros,
        prixAffiche: a.prixAffiche,
        photo: isSafeImageSrc(a.photo) && a.photo.length < 30000 ? a.photo : "",
      });
      if (!safeWriteStorage("wenze_panier", JSON.stringify(panier))) {
        afficherToast("Stockage plein : panier non enregistré");
        return;
      }
      setCartCount(panier.length);
      notifierActiviteEtDG(
        "paiement",
        `Ajouté au panier : "${a.titre}" (${usd(prixUnitaire * minGros)} / ${toCDFString(
          prixUnitaire * minGros
        )})`,
        {
          annonceId: a.id,
          boutiqueWa: a._wa,
          montantUSD: prixUnitaire * minGros,
        }
      );
    } catch (e: any) {
      afficherToast(
        e?.name === "QuotaExceededError"
          ? "Stockage plein : supprimez d'anciennes annonces"
          : "Impossible d'ajouter au panier"
      );
    }
  };

  const contacter = (a: any) => {
    if (!exigerCompte(router, "/")) return;
    const lien = waLink(
      a._wa,
      'Bonjour, je suis intéressé par "' +
        a.titre +
        '" à ' +
        fmtUSD(a.prix) +
        "$ / " +
        a.prixCDF +
        " sur " +
        APP_NAME
    );
    if (lien) {
      notifierActiviteEtDG(
        "boutique",
        `Contact vendeur initié sur "${a.titre}"`,
        {
          annonceId: a.id,
          boutiqueWa: a._wa,
        }
      );
      window.open(lien, "_blank", "noopener");
    }
  };

  const keepCurrent = (a: any) => {
    const { photo, images, video, videoUrl, ...leger } = a || {};
    safeWriteStorage(
      "wenze_current_produit",
      JSON.stringify({
        ...leger,
        photo: isSafeImageSrc(photo) && String(photo).length < 60000 ? photo : "",
      })
    );
  };
  const openProduit = (a: any) => {
    keepCurrent(a);
    router.push("/produit/" + a.id);
  };
  const openVideo = (a: any) => {
    keepCurrent(a);
    router.push(
      a?.id ? `/video?id=${encodeURIComponent(String(a.id))}` : "/video"
    );
  };

  const bgCouleur = "var(--wenze-bg, " + (design.couleurFond || "#FFFBF0") + ")";
  const btnCouleur =
    "var(--wenze-btn, " + (design.couleurBouton || "#6C3CE0") + ")";
  const rayonCarte =
    "var(--wenze-radius, " + (design.rayonCarte || "16px") + ")";

  if (design.maintenance && !jeSuisDG) {
    return (
      <div
        className="w-full max-w-[460px] mx-auto min-h-dvh p-6 pt-24 text-center"
        style={{ background: bgCouleur }}
      >
        <p className="text-[50px]">🚧</p>
        <h1 className="font-black text-[22px] mt-2">On revient bientôt</h1>
        <p className="text-[13px] text-gray-500 mt-2">
          {design.titre} est en maintenance.
        </p>
        <button
          type="button"
          onClick={goWhatsAppDG}
          style={{ background: btnCouleur }}
          className="mt-6 text-white px-6 py-3 rounded-full font-black text-[13px]"
        >
          Contacter sur WhatsApp
        </button>
        <div className="mt-6">
          <button
            type="button"
            onClick={goBack}
            className="text-[12px] underline text-gray-500"
          >
            ← Retour
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh pb-24" style={{ background: bgCouleur }}>
      <div className="w-full max-w-[460px] sm:max-w-xl md:max-w-4xl mx-auto px-3.5 sm:px-5 pt-3 space-y-4">
        {/* 1. HEADER : LOGO + CLOCHE NOTIFS PERSO + CONNEXION */}
        <header className="flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 min-w-0">
            {design.logo && isSafeImageSrc(design.logo) ? (
              <img
                src={design.logo}
                alt={design.titre || APP_NAME}
                loading="lazy"
                decoding="async"
                className="w-9 h-9 rounded-xl object-cover border shrink-0"
              />
            ) : (
              <div
                style={{ background: design.couleur || "#6C3CE0" }}
                className="w-9 h-9 rounded-xl text-white flex items-center justify-center font-black text-base shrink-0"
              >
                W
              </div>
            )}
            <span className="font-black text-[15px] tracking-tight text-gray-900 truncate">
              {design.titre || APP_NAME}
            </span>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            {jeSuisDG && (
              <Link
                href="/dg"
                className="px-2.5 py-1.5 rounded-full bg-amber-100 text-amber-900 font-black text-[10px]"
              >
                👑 DG
              </Link>
            )}

            <button
              type="button"
              onClick={() => setModalNotifsOuvert(true)}
              aria-label="Notifications personnelles"
              className="relative w-9 h-9 rounded-full bg-white border border-gray-200 flex items-center justify-center text-[15px]"
            >
              🔔
              {unreadNotifsCount > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                  {unreadNotifsCount > 99 ? "99+" : unreadNotifsCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => router.push("/connexion")}
              style={{ background: btnCouleur }}
              className="text-white px-3.5 py-1.5 rounded-full font-black text-[11px]"
            >
              Connexion
            </button>
          </div>
        </header>

        {activiteToast ? (
          <div className="bg-black text-white p-2.5 rounded-xl text-[11px] font-bold text-center">
            {activiteToast}
          </div>
        ) : null}

        {/* 2. RECHERCHE + LOCALISATION + FILTRE */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-2xl px-3.5 py-2 shadow-2xs">
            <span className="text-sm text-gray-400">🔍</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Que recherchez-vous ?"
              className="flex-1 min-w-0 text-xs font-medium text-gray-900 placeholder:text-gray-400 bg-transparent outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="text-xs font-black text-gray-500 px-1"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedZone}
              onChange={(e) => setSelectedZone(e.target.value)}
              aria-label="Localisation"
              className="border border-gray-200 rounded-xl px-2.5 py-1.5 text-[11px] font-bold bg-white text-gray-900"
            >
              <option value="all">📍 Toutes zones</option>
              {COMMUNES_KINSHASA.map((c) => (
                <option key={c} value={c}>
                  📍 {c}
                </option>
              ))}
              {PROVINCES_RDC.filter((p) => p !== "Kinshasa").map((p) => (
                <option key={p} value={p}>
                  📍 {p}
                </option>
              ))}
            </select>

            <select
              value={selectedCat}
              onChange={(e) => setSelectedCat(e.target.value)}
              aria-label="Filtre catégorie"
              className="flex-1 border border-gray-200 rounded-xl px-2.5 py-1.5 text-[11px] font-bold bg-white text-gray-900"
            >
              <option value="all">Tout filtrer</option>
              {CATEGORIES_BOUTIQUES.filter(
                (c) => !(estAcheteurSimple && c.id === "vente-gros")
              ).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon} {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 3. BANNIÈRE HÉRO */}
        <section
          style={{
            borderRadius: rayonCarte,
            background:
              "linear-gradient(125deg, #3B0764 0%, #6C3CE0 58%, #F97316 100%)",
          }}
          className="p-4 text-white shadow-sm space-y-2"
        >
          <h1 className="font-black text-[20px] leading-tight">
            {design.titre || APP_NAME}
          </h1>
          <p className="text-[12px] text-white/90 leading-snug">
            {design.slogan || "Là où les opportunités deviennent une réalité."}
          </p>
          <Link
            href="/boutiques"
            className="inline-block mt-1 px-3.5 py-1.5 rounded-full bg-amber-400 text-gray-950 font-black text-[11px]"
          >
            Découvrir les boutiques →
          </Link>
        </section>

        {/* 4. BOUTIQUES POPULAIRES */}
        {boutiquesPopulaires.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-black text-[14px] text-gray-900">
                🏪 Boutiques populaires
              </h2>
              <Link
                href="/boutiques"
                className="text-[11px] font-bold text-[#6C3CE0]"
              >
                Voir tout &gt;
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {boutiquesPopulaires.map((btq: any) => (
                <Link
                  key={btq.id}
                  href={`/boutiques?q=${encodeURIComponent(btq.nom)}`}
                  style={{ borderRadius: rayonCarte }}
                  className="bg-white border border-gray-100 p-3 text-center space-y-1.5 shadow-2xs"
                >
                  <div className="w-11 h-11 mx-auto rounded-full bg-gray-900 text-white font-black text-xs flex items-center justify-center">
                    {btq.nom.slice(0, 2).toUpperCase()}
                  </div>
                  <p className="font-black text-[11px] text-gray-900 truncate">
                    {btq.nom}
                  </p>
                  <p className="text-[10px] font-bold text-amber-600">
                    ★ {btq.note} • {btq.abonnes}
                  </p>
                  <span className="inline-block w-full py-1 rounded-full bg-gray-100 text-[10px] font-black text-gray-800">
                    Voir la boutique
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* 5. RECOMMANDÉ POUR VOUS */}
        {recommandations.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-black text-[14px] text-gray-900">
                🛍️ Recommandé pour vous
              </h2>
              <Link
                href="/recommandations"
                className="text-[11px] font-bold text-[#6C3CE0]"
              >
                Voir tout &gt;
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {recommandations.map((rec: any) => {
                const estFav = favoris.includes(String(rec.id));
                return (
                  <div
                    key={rec.id}
                    style={{ borderRadius: rayonCarte }}
                    className="bg-white border border-gray-100 p-2.5 relative shadow-2xs"
                  >
                    <button
                      type="button"
                      onClick={() => toggleFavori(String(rec.id))}
                      aria-label="Favori"
                      className="absolute top-2 right-2 text-xs z-10"
                    >
                      {estFav ? "❤️" : "🤍"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openProduit(rec)}
                      className="w-full text-left"
                    >
                      <div className="h-24 rounded-xl bg-gray-100 overflow-hidden mb-2 flex items-center justify-center">
                        {rec.photo &&
                        !rec.isVideo &&
                        isSafeImageSrc(rec.photo) ? (
                          <img
                            src={rec.photo}
                            alt={rec.titre || "Article"}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-2xl">🛍️</span>
                        )}
                      </div>
                      <p className="font-black text-[11px] text-gray-900 truncate pr-4">
                        {rec.titre}
                      </p>
                      <p className="text-[10px] font-black text-gray-800 mt-0.5">
                        {rec.prixCDF} • {fmtUSD(rec.prix)}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 6. BANNIÈRE BOOST VISIBILITÉ */}
        <section
          style={{
            borderRadius: rayonCarte,
            background: "linear-gradient(135deg, #4C1D95 0%, #6C3CE0 100%)",
          }}
          className="p-4 text-white flex items-center justify-between gap-3 shadow-sm"
        >
          <div className="space-y-1">
            <p className="font-black text-[14px]">
              📣 Boostez votre visibilité !
            </p>
            <p className="text-[11px] text-white/85">
              Mettez vos offres en avant auprès de milliers d&apos;acheteurs.
            </p>
            <Link
              href="/abonnement"
              className="inline-block mt-1 px-3 py-1 rounded-full bg-amber-400 text-gray-950 font-black text-[10px]"
            >
              Voir les formules →
            </Link>
          </div>
          <span className="text-3xl shrink-0">📢</span>
        </section>

        {/* 7. WENZE VIDÉO */}
        {videosMaquette.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-black text-[14px] text-gray-900">
                🎬 Wenze Vidéo
              </h2>
              <Link
                href="/video"
                className="text-[11px] font-bold text-[#6C3CE0]"
              >
                Voir tout &gt;
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {videosMaquette.map((vid: any) => (
                <button
                  key={vid.id}
                  type="button"
                  onClick={() => openVideo(vid)}
                  style={{ borderRadius: rayonCarte }}
                  className="relative h-28 bg-gray-900 text-white overflow-hidden text-left p-2 flex flex-col justify-end"
                >
                  {vid.photo && isSafeImageSrc(vid.photo) ? (
                    <img
                      src={vid.photo}
                      alt={vid.titre || "Vidéo"}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 w-full h-full object-cover opacity-70"
                    />
                  ) : null}
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-8 h-8 rounded-full bg-white/90 text-black flex items-center justify-center text-xs font-black">
                      ▶
                    </span>
                  </span>
                  <p className="relative z-10 text-[10px] font-black line-clamp-2 leading-tight">
                    {vid.titre}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 8. VENTES FLASH + COMPTE À REBOURS + 3 CARTES PÔLES */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-black text-[14px] text-gray-900">
                🔥 Ventes Flash
              </h2>
              <div className="flex items-center gap-1 text-[10px] font-black">
                <span className="px-1.5 py-0.5 rounded bg-gray-900 text-white">
                  {horlogeFlash.h}
                </span>
                <span>:</span>
                <span className="px-1.5 py-0.5 rounded bg-gray-900 text-white">
                  {horlogeFlash.m}
                </span>
                <span>:</span>
                <span className="px-1.5 py-0.5 rounded bg-purple-700 text-white">
                  {horlogeFlash.s}
                </span>
              </div>
            </div>
            <Link
              href="/vente-flash"
              className="text-[11px] font-bold text-[#6C3CE0]"
            >
              Voir tout &gt;
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() =>
                setFiltrePole((p) => (p === "detail" ? "TOUS" : "detail"))
              }
              style={{ borderRadius: rayonCarte }}
              className={`p-2.5 border text-center transition ${
                filtrePole === "detail"
                  ? "ring-2 ring-[#6C3CE0] bg-purple-50"
                  : "bg-white border-gray-100"
              }`}
            >
              <div className="text-lg">❤️</div>
              <div className="font-black text-[11px] leading-tight text-gray-900">
                Vente en détail
              </div>
            </button>

            {!estAcheteurSimple ? (
              <button
                type="button"
                onClick={() =>
                  setFiltrePole((p) =>
                    p === "grossiste" ? "TOUS" : "grossiste"
                  )
                }
                style={{ borderRadius: rayonCarte }}
                className={`p-2.5 border text-center transition ${
                  filtrePole === "grossiste"
                    ? "ring-2 ring-[#6C3CE0] bg-purple-50"
                    : "bg-white border-gray-100"
                }`}
              >
                <div className="text-lg">🏪</div>
                <div className="font-black text-[11px] leading-tight text-gray-900">
                  Vente en gros et autres
                </div>
              </button>
            ) : (
              <Link
                href="/acheteur"
                style={{ borderRadius: rayonCarte }}
                className="p-2.5 border border-gray-100 bg-white text-center flex flex-col justify-center"
              >
                <div className="text-lg">📍</div>
                <div className="font-black text-[11px] leading-tight text-gray-900">
                  Espace Acheteur
                </div>
              </Link>
            )}

            <button
              type="button"
              onClick={() =>
                setFiltrePole((p) =>
                  p === "prestataire" ? "TOUS" : "prestataire"
                )
              }
              style={{ borderRadius: rayonCarte }}
              className={`p-2.5 border text-center transition ${
                filtrePole === "prestataire"
                  ? "ring-2 ring-[#6C3CE0] bg-purple-50"
                  : "bg-white border-gray-100"
              }`}
            >
              <div className="text-lg">🛠️</div>
              <div className="font-black text-[11px] leading-tight text-gray-900">
                Prestataires de services
              </div>
            </button>
          </div>

          {ventesFlash.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {ventesFlash.map((vf: any) => (
                <div
                  key={vf.id}
                  style={{ borderRadius: rayonCarte }}
                  className="bg-white border border-gray-100 p-2.5 relative shadow-2xs"
                >
                  {Number(vf.remise || 0) > 0 && (
                    <span className="absolute top-2 left-2 z-10 bg-[#E11D48] text-white text-[9px] font-black px-1.5 py-0.5 rounded-md">
                      -{Number(vf.remise)}%
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openProduit(vf)}
                    className="w-full text-left"
                  >
                    <div className="h-24 rounded-xl bg-gray-100 overflow-hidden mb-2 flex items-center justify-center">
                      {vf.photo && !vf.isVideo && isSafeImageSrc(vf.photo) ? (
                        <img
                          src={vf.photo}
                          alt={vf.titre || "Vente Flash"}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-2xl">⚡</span>
                      )}
                    </div>
                    <p className="font-black text-[11px] text-gray-900 truncate">
                      {vf.titre}
                    </p>
                    <p className="text-[10px] font-black text-[#6C3CE0] mt-0.5">
                      {vf.prixCDF} • {fmtUSD(vf.prix)}
                    </p>
                  </button>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="text-[10px] font-bold text-amber-600">
                      ★ 4.8
                    </span>
                    <button
                      type="button"
                      onClick={() => addPanier(vf)}
                      aria-label="Ajouter au panier"
                      style={{ background: btnCouleur }}
                      className="w-6 h-6 rounded-full text-white text-[11px] flex items-center justify-center"
                    >
                      🛒
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 9. GRILLE D'ANNONCES */}
        <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {grilleAnnonces.length === 0 ? (
            <div className="col-span-2 sm:col-span-3 text-center py-10 bg-white border rounded-2xl p-4">
              <p className="text-[28px]">🛍️</p>
              <p className="font-black text-[13px] mt-2">
                Aucune annonce disponible
              </p>
            </div>
          ) : (
            grilleAnnonces.map((a: any) => (
              <AnnonceCard
                key={a.id}
                annonce={a}
                jeSuisDG={jeSuisDG}
                jeSuisGrossiste={jeSuisGrossiste}
                onOpen={() => openProduit(a)}
                onImage={() => setSelectedImage(a)}
                onAddPanier={() => addPanier(a)}
                onContacter={() => contacter(a)}
                onToggleRecommande={() => toggleRecommande(a.id)}
              />
            ))
          )}
        </section>
      </div>

      {/* MODALE NOTIFICATIONS PERSONNELLES */}
      {modalNotifsOuvert && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3"
          onClick={() => setModalNotifsOuvert(false)}
        >
          <div
            className="w-full max-w-[460px] rounded-2xl bg-white p-4 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b pb-2">
              <p className="font-black text-[14px] text-gray-900">
                🔔 Notifications personnelles ({notifsPerso.length})
              </p>
              <div className="flex items-center gap-2">
                {notifsPerso.length > 0 && (
                  <button
                    type="button"
                    onClick={marquerNotifsLus}
                    className="text-[10px] font-bold underline"
                  >
                    Tout lu
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setModalNotifsOuvert(false)}
                  className="w-8 h-8 rounded-full bg-gray-100 font-black text-[13px] flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="grid gap-2 max-h-[60vh] overflow-y-auto">
              {notifsPerso.length === 0 ? (
                <p className="text-[11px] text-gray-500 text-center py-6">
                  Aucune notification liée à votre compte (abonnements,
                  plateforme, tombola).
                </p>
              ) : (
                notifsPerso.map((n: any, i: number) => (
                  <div
                    key={n.id || i}
                    className={`rounded-xl border p-3 text-[11px] ${
                      n.lu
                        ? "bg-gray-50 border-gray-200"
                        : "bg-[#FFFBF0] border-black"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-gray-900">
                        {n.titre || "Activité compte"}
                      </span>
                      <span className="text-[9px] text-gray-500">
                        {n.date || ""}
                      </span>
                    </div>
                    <p className="text-gray-700 mt-1">{n.message}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODALE CATÉGORIES */}
      {modalCategoriesOuvert && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3"
          onClick={() => setModalCategoriesOuvert(false)}
        >
          <div
            className="w-full max-w-[460px] rounded-2xl bg-white p-4 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="font-black text-[14px] text-gray-900">
                Catégories WENZE
              </p>
              <button
                type="button"
                onClick={() => setModalCategoriesOuvert(false)}
                className="w-8 h-8 rounded-full bg-gray-100 font-black text-[13px] flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="grid gap-2 max-h-[65vh] overflow-y-auto">
              {optionsModalCategories.map((opt) => (
                <button
                  key={opt.id + opt.titre}
                  type="button"
                  onClick={() => choisirCategorieModal(opt.id)}
                  className="flex items-center justify-between rounded-xl border border-gray-200 p-3 text-left hover:border-black"
                >
                  <div>
                    <p className="font-black text-[13px] text-gray-900">
                      {opt.emoji} {opt.titre}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      {opt.description}
                    </p>
                  </div>
                  <span className="font-black text-[12px] text-gray-900">
                    ({opt.count}) →
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {selectedImage ? (
        <ImageViewer
          annonce={selectedImage}
          onClose={() => setSelectedImage(null)}
          onOpenProduit={() => {
            const cur = selectedImage;
            setSelectedImage(null);
            openProduit(cur);
          }}
          onAddPanier={() => addPanier(selectedImage)}
          onContacter={() => contacter(selectedImage)}
        />
      ) : null}

      <BottomNav
        active="accueil"
        cartCount={cartCount}
        onOpenCategories={() => setModalCategoriesOuvert(true)}
      />
    </div>
  );
}
