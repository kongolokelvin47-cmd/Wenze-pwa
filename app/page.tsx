"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CATEGORIES_WENZE,
  normalizeCategorie,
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
export function BottomNav({ cartCount, onOpenCategories }: any) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const [design, setDesign] = useState<any>(() => readDesign());

  useEffect(() => {
    const sync = () => setDesign(readDesign());
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("wenze-update", sync);
    window.addEventListener("wenze-design-update", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("wenze-update", sync);
      window.removeEventListener("wenze-design-update", sync);
    };
  }, []);

  const couleurActif = `var(--wenze-btn, ${design.couleurBouton || "#6C3CE0"})`;

  const renderItem = (
    path: string,
    emoji: string,
    label: string,
    badge?: number,
    onClickOverride?: () => void
  ) => {
    const isActive =
      !onClickOverride &&
      (path === "/" ? pathname === "/" : pathname.startsWith(path));

    return (
      <button
        key={label}
        type="button"
        onClick={() =>
          onClickOverride ? onClickOverride() : router.push(path)
        }
        style={{ color: isActive ? couleurActif : "#6B7280" }}
        className="flex-1 flex flex-col items-center justify-center py-2.5 relative transition"
      >
        <span className="text-[20px] leading-none relative">
          {emoji}
          {badge && badge > 0 ? (
            <span className="absolute -top-1.5 -right-3 bg-[#E11D48] text-white text-[9px] font-black min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center">
              {badge}
            </span>
          ) : null}
        </span>
        <span
          className={`text-[10px] mt-1 ${
            isActive ? "font-black" : "font-semibold"
          }`}
        >
          {label}
        </span>
      </button>
    );
  };

  const handleCategoriesClick = () => {
    if (onOpenCategories) {
      onOpenCategories();
    } else {
      router.push("/categories");
    }
  };

  return (
    <nav
      aria-label="Navigation principale"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[460px] sm:max-w-xl md:max-w-3xl bg-white border-t border-gray-200 shadow-[0_-2px_12px_rgba(0,0,0,0.06)] flex items-center z-40"
    >
      {renderItem("/", "🏠", "Accueil")}
      {renderItem(
        "/categories",
        "🗂️",
        "Catégories",
        undefined,
        handleCategoriesClick
      )}
      {renderItem("/video", "🎬", "Vidéo")}
      {renderItem("/panier", "🛒", "Panier", cartCount)}
      {renderItem("/profil", "👤", "Compte")}
    </nav>
  );
    }
       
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
  const cat = String(a?.categorieId || a?.categorie || "").toLowerCase();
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
      logo:
        cfg?.logo || pub?.logo || themeDesign?.logo || mapped.logo || "",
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

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [utilisateursBruts, setUtilisateursBruts] = useState<any[]>([]);
  const [favoris, setFavoris] = useState<string[]>([]);
  const [selectedCat, setSelectedCat] = useState<string>("all");
  const [filtrePole, setFiltrePole] = useState<
    "TOUS" | "detail" | "grossiste" | "prestataire"
  >("TOUS");
  const [modalCategoriesOuvert, setModalCategoriesOuvert] = useState(false);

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

  // Notification simple : uniquement l'activité effectuée + flux DG
  const notifierActiviteEtDG = useCallback(
    (
      typeFlux: "navigation" | "paiement" | "boutique" | "moderation",
      messageActivite: string,
      payload: Record<string, any> = {}
    ) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setActiviteToast(messageActivite);
      toastTimerRef.current = setTimeout(() => {
        setActiviteToast("");
      }, 2800);
      notifierFluxDG(typeFlux, messageActivite, {
        ...payload,
        acteur: ownerKey || "visiteur",
      });
    },
    [ownerKey]
  );

  useEffect(() => {
    const loadDesign = () => {
      setDesign({ ...DEFAULT_DESIGN, ...readDesign() });
      setTauxActif(Number(getTauxCDFActif() || 2850));
      setFavoris(readList("wenze_favoris_ids"));
      setUtilisateursBruts(readList("wenze_all_users"));
    };
    loadDesign();
    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) {
          await chargerConfigTarifsDepuisSupabase(supabase);
        }
        loadDesign();
      } catch {}
    })();
    window.addEventListener("storage", loadDesign);
    window.addEventListener("wenze-update", loadDesign);
    window.addEventListener("wenze-design-update", loadDesign);
    window.addEventListener("wenze-tarifs-update", loadDesign);
    return () => {
      window.removeEventListener("storage", loadDesign);
      window.removeEventListener("wenze-update", loadDesign);
      window.removeEventListener("wenze-design-update", loadDesign);
      window.removeEventListener("wenze-tarifs-update", loadDesign);
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadAnnonces = useCallback(() => {
    try {
      const usersList = readList("wenze_all_users");
      setUtilisateursBruts(usersList);

      const usersMap = new Map<string, any>();
      for (const u of usersList) {
        const wa = cleanWa(u.ownerWhatsapp || u.whatsapp || u.telephone);
        if (wa) usersMap.set(wa, u);
      }
      const cur = readUser();
      setMoi(cur);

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
          return {
            ...a,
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
            categorieId: normalizeCategorie(
              a.categorieId || a.categorie || "commerces-services"
            ),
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
              row.categorie || existing.categorieId || "commerces-services",
            province: row.province || existing.province || "Kinshasa",
            commune: row.commune || existing.commune || "",
            whatsapp: row.whatsapp || existing.whatsapp || "",
            ownerWhatsapp: row.whatsapp || existing.ownerWhatsapp || "",
            boutique_id: row.boutique_id || existing.boutique_id,
            photo: row.image_url || existing.photo || "",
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
          void pullSupabaseAnnonces();
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(ch);
    };
  }, [loadAnnonces]);

  useEffect(() => {
    const refreshAb = () => {
      try {
        setAb(verifierAbonnement());
      } catch {}
    };
    const refreshCart = () => setCartCount(readList("wenze_panier").length);
    const refreshVisiteur = () => setVisiteur(!estConnecte());
    const onChange = () => {
      loadAnnonces();
      refreshAb();
      refreshCart();
      refreshVisiteur();
    };
    onChange();

    window.addEventListener("storage", onChange);
    window.addEventListener("wenze-update", onChange);
    window.addEventListener("wenze-tarifs-update", onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener("wenze-update", onChange);
      window.removeEventListener("wenze-tarifs-update", onChange);
    };
  }, [loadAnnonces]);

  const filtered = useMemo(() => {
    let list = [...annonces];

    if (estAcheteurSimple) {
      list = list.filter((a) => !estOffreGros(a));
    }

    if (filtrePole === "detail") {
      list = list.filter((a) => !estOffreGros(a) && !estOffreService(a));
    } else if (filtrePole === "grossiste" && !estAcheteurSimple) {
      list = list.filter(
        (a) => estOffreGros(a) || a.categorieId === "gros-autres"
      );
    } else if (filtrePole === "prestataire") {
      list = list.filter((a) => estOffreService(a));
    }

    if (selectedCat !== "all") {
      list = list.filter((a) => a.categorieId === selectedCat);
    }

    if (debounced) {
      const s = debounced.toLowerCase();
      list = list.filter(
        (a) =>
          (a.titre || "").toLowerCase().includes(s) ||
          (a.description || "").toLowerCase().includes(s) ||
          (a.province || "").toLowerCase().includes(s) ||
          (a.commune || "").toLowerCase().includes(s)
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
  }, [annonces, estAcheteurSimple, filtrePole, debounced, selectedCat]);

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
    () => filtered.filter((a: any) => a.venteFlash).slice(0, 8),
    [filtered]
  );

  const recommandations = useMemo(() => {
    return [...filtered]
      .sort((a: any, b: any) => {
        const aScore =
          (a.recommandeParDG ? 4 : 0) +
          ((a.commune || "").toLowerCase() === maCommune.toLowerCase()
            ? 2
            : 0) +
          (a.isPayant ? 1 : 0);
        const bScore =
          (b.recommandeParDG ? 4 : 0) +
          ((b.commune || "").toLowerCase() === maCommune.toLowerCase()
            ? 2
            : 0) +
          (b.isPayant ? 1 : 0);
        return bScore - aScore;
      })
      .slice(0, 4);
  }, [filtered, maCommune]);

  const optionsModalCategories = useMemo(
    () => [
      {
        id: "all",
        emoji: "🌐",
        titre: "Tout le service",
        description: "Vente en détail et prestataires de service disponibles",
        count: filtered.length,
      },
      ...CATEGORIES_WENZE.filter((c: any) => {
        if (c.id === "client") return false;
        if (estAcheteurSimple && c.id === "gros-autres") return false;
        return true;
      }).map((c: any) => ({
        id: c.id as string,
        emoji: c.icon || "🛍️",
        titre: c.titre || c.titreCourt || c.id,
        description: c.description || c.titreCourt || "",
        count: filtered.filter((a) => a.categorieId === c.id).length,
      })),
    ],
    [filtered, estAcheteurSimple]
  );

  const choisirCategorieModal = (catId: string) => {
    setSelectedCat(catId);
    setModalCategoriesOuvert(false);
    notifierActiviteEtDG("navigation", `Filtre catégorie : ${catId}`, {
      categorieId: catId,
    });
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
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
    notifierActiviteEtDG(
      "navigation",
      existe ? `Retiré des favoris (#${keyStr})` : `Ajouté aux favoris (#${keyStr})`,
      { annonceId: keyStr }
    );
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
    notifierActiviteEtDG("boutique", "Contact WhatsApp support/DG ouvert");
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
        notifierActiviteEtDG("paiement", "Déjà dans le panier", {
          annonceId: a.id,
        });
        return;
      }
      const estGros = estOffreGros(a);
      const minGros = estGros ? Number(a.minimumCommande || 10) : 1;
      if (estGros && !jeSuisGrossiste) {
        notifierActiviteEtDG("paiement", "Accès gros réservé aux Grossistes/DG", {
          annonceId: a.id,
        });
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
        categorieId: a.categorieId,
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
        photo:
          typeof a.photo === "string" && a.photo.length < 30000 ? a.photo : "",
      });
      if (!safeWriteStorage("wenze_panier", JSON.stringify(panier))) {
        notifierActiviteEtDG("paiement", "Stockage plein : panier non enregistré");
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
      notifierActiviteEtDG(
        "paiement",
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
    safeWriteStorage("wenze_current_produit", JSON.stringify(a));
  };
  const openProduit = (a: any) => {
    keepCurrent(a);
    notifierActiviteEtDG("navigation", `Ouverture produit "${a.titre}"`, {
      annonceId: a.id,
    });
    router.push("/produit/" + a.id);
  };
  const openVideo = (a: any) => {
    keepCurrent(a);
    notifierActiviteEtDG("navigation", `Ouverture vidéo "${a.titre}"`, {
      annonceId: a.id,
    });
    router.push(a?.id ? `/video?id=${encodeURIComponent(String(a.id))}` : "/video");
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
        {/* 1. HEADER : LOGO WENZE WENZE + COMPTE */}
        <header className="flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 min-w-0">
            {design.logo ? (
              <img
                src={design.logo}
                alt={design.titre || APP_NAME}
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
              onClick={() =>
                router.push(
                  moi
                    ? estAcheteurSimple
                      ? "/acheteur"
                      : "/profil"
                    : "/connexion"
                )
              }
              style={{ background: btnCouleur }}
              className="text-white px-3.5 py-1.5 rounded-full font-black text-[11px]"
            >
              {moi ? "Compte" : "Connexion"}
            </button>
          </div>
        </header>

        {activiteToast ? (
          <div className="bg-black text-white p-2.5 rounded-xl text-[11px] font-bold text-center">
            {activiteToast}
          </div>
        ) : null}

        {/* 2. BARRE DE RECHERCHE */}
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
            {design.slogan ||
              "Là où les opportunités deviennent une réalité."}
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
                href="/categories"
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
                        {rec.photo && !rec.isVideo ? (
                          <img
                            src={rec.photo}
                            alt={rec.titre || "Article"}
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
                  {vid.photo && !String(vid.photo).startsWith("data:video") ? (
                    <img
                      src={vid.photo}
                      alt={vid.titre || "Vidéo"}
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
              {ventesFlash.slice(0, 4).map((vf: any) => (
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
                      {vf.photo && !vf.isVideo ? (
                        <img
                          src={vf.photo}
                          alt={vf.titre || "Vente Flash"}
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
          {filtered.length === 0 ? (
            <div className="col-span-2 sm:col-span-3 text-center py-10 bg-white border rounded-2xl p-4">
              <p className="text-[28px]">🛍️</p>
              <p className="font-black text-[13px] mt-2">
                Aucune annonce disponible
              </p>
            </div>
          ) : (
            filtered.map((a: any) => (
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
