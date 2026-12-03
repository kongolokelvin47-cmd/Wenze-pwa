"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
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

const cleanWa = (n: any): string =>
  (n || "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");

function distanceKm(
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

function calculerScoreLogistique(item: any, user: any): number {
  if (!user) return 3;
  const uQuartier = String(user?.quartier || "").trim().toLowerCase();
  const uCommune = String(user?.commune || "").trim().toLowerCase();
  const uProvince = String(user?.province || "").trim().toLowerCase();

  const iQuartier = String(item?.quartier || "").trim().toLowerCase();
  const iCommune = String(item?.commune || "").trim().toLowerCase();
  const iProvince = String(item?.province || "").trim().toLowerCase();

  // 1. Quartier -> 2. Commune & Province -> 3. Pays / International
  if (uQuartier && iQuartier && iQuartier.includes(uQuartier)) return 1;
  if (
    (uCommune && iCommune && iCommune.includes(uCommune)) ||
    (uProvince && iProvince && iProvince.includes(uProvince))
  ) {
    return 2;
  }
  return 3;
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
      apropos: cfg?.apropos || pub?.apropos || mapped.about,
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
      styleCadre: pub?.styleCadre || "standard",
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

function pousserNotificationPerso(
  userObj: any,
  type: "navigation" | "panier" | "annonce" | "contact" | "compte",
  message: string,
  titre?: string
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(userObj);
    if (!owner) return;

    const notifKey = `wenze_notifications_perso_${owner}`;
    const prev = readList(notifKey);
    const last = prev[0];
    if (
      last &&
      last.message === message &&
      Date.now() - Number(last.ts || 0) < 4000
    ) {
      return;
    }

    const entry = {
      id: `notif_${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ownerKey: owner,
      ts: Date.now(),
      date: new Date().toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
      type,
      titre: titre || "Notification personnelle WENZE",
      message,
      lu: false,
    };

    const next = [entry, ...prev].slice(0, 60);
    safeWriteStorage(notifKey, JSON.stringify(next));

    if (supabase?.from) {
      void supabase
        .from("notifications_perso")
        .insert({
          owner_key: owner,
          titre: entry.titre,
          message,
          lu: false,
        })
        .then(() => {});
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

const DEFAULT_DESIGN = {
  titre: "Bienvenue chez WENZE",
  slogan: "Là où les opportunités deviennent une réalité.",
  apropos:
    "WENZE - Ensemble on va plus loin. Boutiques vérifiées à Kinshasa et dans les 26 provinces de la RDC • 0 % commission.",
  whatsapp: "+243810000000",
  logo: "",
  couleur: "#6C3CE0",
  couleurBouton: "#6C3CE0",
  couleurFond: "#FFFBF0",
  rayonCarte: "16px",
  styleCadre: "standard",
  showAmbassadeur: true,
  maintenance: false,
  showTombola: true,
};

function FlashVideo({ annonces, onOpen, couleurAccent }: any) {
  const videos = useMemo(() => {
    const list = (annonces || []).filter(
      (a: any) =>
        a.is_visible !== false &&
        a.is_public !== false &&
        (a.isVideo ||
          a.video ||
          a.videoUrl ||
          (typeof a.photo === "string" && a.photo.startsWith("data:video")))
    );
    return list
      .sort((a: any, b: any) => {
        if (a.isBoosted !== b.isBoosted) return a.isBoosted ? -1 : 1;
        return (
          new Date(b.created_at || b.createdAt || 0).getTime() -
          new Date(a.created_at || a.createdAt || 0).getTime()
        );
      })
      .slice(0, 8);
  }, [annonces]);

  if (videos.length === 0) return null;

  return (
    <div className="bg-black text-white rounded-2xl p-4">
      <div className="flex justify-between items-center">
        <p className="font-black text-[14px]">⚡ FLASH VIDEO</p>
        <Link
          href="/video"
          className="text-[11px] bg-white text-black px-3 py-1 rounded-full font-black"
        >
          Tout voir →
        </Link>
      </div>
      <p className="text-[11px] text-white/70 mt-1">
        Pubs vidéo à jour — clique pour regarder en plein écran
      </p>
      <div className="flex gap-2 mt-3 overflow-x-auto pb-1">
        {videos.map((v: any) => (
          <button
            type="button"
            key={v.id}
            onClick={() => onOpen(v)}
            className="min-w-[125px] w-[125px] text-left bg-white/10 rounded-2xl overflow-hidden shrink-0"
          >
            <div className="h-[92px] bg-white/20 flex items-center justify-center relative">
              {v.photo && !String(v.photo).startsWith("data:video") ? (
                <img
                  src={v.photo}
                  className="w-full h-full object-cover"
                  alt={v.titre || "Vidéo"}
                />
              ) : (
                <span className="text-[28px]">🎬</span>
              )}
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="w-9 h-9 bg-white text-black rounded-full flex items-center justify-center text-[14px]">
                  ▶️
                </span>
              </span>
              {v.isBoosted && (
                <span
                  style={{ background: couleurAccent || "#FF6B00" }}
                  className="absolute top-1 left-1 text-[9px] font-black px-1.5 py-0.5 rounded-full"
                >
                  BOOST
                </span>
              )}
              {v.vendeurBadge && (
                <span className="absolute bottom-1 right-1 bg-black/70 text-[8px] px-1 rounded-full">
                  {v.vendeurBadge}
                </span>
              )}
            </div>
            <p className="font-black text-[11px] p-2 leading-tight truncate">
              {v.titre}
            </p>
            <p className="text-[10px] text-white/70 px-2 pb-2 -mt-1 truncate">
              {v.commune || v.province} • {fmtUSD(v.prix)} / {v.prixCDF}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function WenzeBusiness() {
  const router = useRouter();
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
  const [menuRaccourcisOuvert, setMenuRaccourcisOuvert] = useState(false);
  const [tri, setTri] = useState<
    "logistique" | "recent" | "moins_cher" | "plus_cher" | "proximite"
  >("logistique");
  const [videoSeulement, setVideoSeulement] = useState(false);
  const [filtreOuvert, setFiltreOuvert] = useState(false);

  // Compte à rebours Ventes Flash (maquette)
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

  // Couverture géographique RDC : 26 provinces, 24 communes Kinshasa, quartier, avenue + GPS
  const [selectedProvince, setSelectedProvince] = useState<string>("toutes");
  const [selectedCommune, setSelectedCommune] = useState<string>("toutes");
  const [filtreQuartier, setFiltreQuartier] = useState<string>("");
  const [filtreAvenue, setFiltreAvenue] = useState<string>("");
  const [geoCoords, setGeoCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  // Notifications strictement personnelles
  const [notifsPerso, setNotifsPerso] = useState<any[]>([]);
  const [notifsOuvert, setNotifsOuvert] = useState(false);
  const [notePerso, setNotePerso] = useState("");

  // Installation / téléchargement PWA : affiché uniquement tant que l'app n'est pas téléchargée
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [estDejaInstalle, setEstDejaInstalle] = useState<boolean>(true);

  const [selectedImage, setSelectedImage] = useState<any>(null);
  const [toast, setToast] = useState("");
  const [, setAb] = useState<any>(null);
  const [notifCount, setNotifCount] = useState(0);
  const [cartCount, setCartCount] = useState(0);
  const [, setVisiteur] = useState(false);
  const [moi, setMoi] = useState<any>(null);
  const [design, setDesign] = useState<any>(DEFAULT_DESIGN);
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2850)
  );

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
    if (typeof window === "undefined") return;
    const verifierInstallation = () => {
      const standaloneDisplay =
        window.matchMedia?.("(display-mode: standalone)").matches ||
        window.matchMedia?.("(display-mode: fullscreen)").matches;
      const iosStandalone = Boolean((window.navigator as any)?.standalone);
      const marqueLocale =
        localStorage.getItem("wenze_app_telechargee") === "1";
      setEstDejaInstalle(
        Boolean(standaloneDisplay || iosStandalone || marqueLocale)
      );
    };

    verifierInstallation();

    const onBeforeInstall = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setEstDejaInstalle(false);
    };

    const onAppInstalled = () => {
      safeWriteStorage("wenze_app_telechargee", "1");
      setDeferredPrompt(null);
      setEstDejaInstalle(true);
      notifierFluxDG("compte", "Application WENZE installée sur l'appareil", {
        ownerKey,
      });
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, [ownerKey]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const parts: string[] = [];
    if (selectedProvince !== "toutes")
      parts.push(`Province: ${selectedProvince}`);
    if (selectedCommune !== "toutes")
      parts.push(`Commune: ${selectedCommune}`);
    if (filtreQuartier.trim()) parts.push(`Quartier: ${filtreQuartier.trim()}`);
    if (filtreAvenue.trim()) parts.push(`Avenue: ${filtreAvenue.trim()}`);
    if (parts.length === 0) return;

    const timer = setTimeout(() => {
      pousserNotificationPerso(
        readUser(),
        "navigation",
        `Filtre zone appliqué (${parts.join(" • ")})`,
        "Filtre géographique"
      );
    }, 600);

    return () => clearTimeout(timer);
  }, [selectedProvince, selectedCommune, filtreQuartier, filtreAvenue]);

  const showToast = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2800);
  };

  const chargerNotifsPerso = useCallback((userObj: any) => {
    const currentOwner = getOwnerKey(userObj);
    if (!currentOwner) {
      setNotifsPerso([]);
      return;
    }
    const items = readList(`wenze_notifications_perso_${currentOwner}`).filter(
      (entry: any) => !entry.ownerKey || entry.ownerKey === currentOwner
    );
    setNotifsPerso(items);
  }, []);

  const ajouterNotePerso = () => {
    if (!exigerCompte(router, "/")) return;
    const texte = notePerso.trim();
    if (!texte) return;
    pousserNotificationPerso(readUser(), "annonce", texte, "Note personnelle");
    setNotePerso("");
    chargerNotifsPerso(readUser());
    showToast("Notification personnelle enregistrée");
  };

  const supprimerNotifPerso = (id: string) => {
    const u = readUser();
    const currentOwner = getOwnerKey(u);
    if (!currentOwner) return;
    const next = notifsPerso.filter((item: any) => item.id !== id);
    safeWriteStorage(
      `wenze_notifications_perso_${currentOwner}`,
      JSON.stringify(next)
    );
    setNotifsPerso(next);
    showToast("Notification supprimée");
  };

  const telechargerApplication = async () => {
    try {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        setDeferredPrompt(null);
        if (choice?.outcome === "accepted") {
          safeWriteStorage("wenze_app_telechargee", "1");
          setEstDejaInstalle(true);
        }
        notifierFluxDG("compte", "Installation PWA WENZE déclenchée", {
          outcome: choice?.outcome || "unknown",
          ownerKey,
        });
        showToast("Téléchargement de l'application WENZE lancé");
        return;
      }

      const res = await fetch("/manifest.json");
      const manifestData = res.ok
        ? await res.json()
        : { name: APP_NAME, short_name: APP_NAME, start_url: "/" };
      const blob = new Blob([JSON.stringify(manifestData, null, 2)], {
        type: "application/manifest+json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "wenze-wenze-manifest.json";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      safeWriteStorage("wenze_app_telechargee", "1");
      setEstDejaInstalle(true);
      pousserNotificationPerso(
        readUser(),
        "navigation",
        "Application WENZE téléchargée",
        "Application WENZE"
      );
      notifierFluxDG("compte", "Application WENZE téléchargée", { ownerKey });
      showToast("Application WENZE téléchargée");
    } catch {
      showToast("Téléchargement indisponible sur ce navigateur");
    }
  };

  const activerGeolocalisation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      showToast("Géolocalisation non disponible sur cet appareil");
      return;
    }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setTri("proximite");
        setGeoLoading(false);
        pousserNotificationPerso(
          readUser(),
          "navigation",
          "Géolocalisation GPS activée et tri par proximité appliqué",
          "Position GPS"
        );
        showToast("📍 Position GPS activée — tri par proximité");
      },
      () => {
        setGeoLoading(false);
        showToast("Autorisez la position GPS dans votre navigateur");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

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
      chargerNotifsPerso(cur);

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
                Number(a.remise || 0) > 0
            ),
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
  }, [chargerNotifsPerso]);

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

    let cancelled = false;
    let stopNotifs: (() => void) | null = null;

    import("@/lib/notifications")
      .then((m: any) => {
        if (cancelled) return;
        const user = readUser() || {};
        const wa = cleanWa(user.ownerWhatsapp || user.whatsapp || user.id);
        const updateBadge = () => {
          try {
            const extraNotifs = readList("wenze_notifications_list").filter(
              (n: any) => !n.read
            ).length;
            const baseCount = m.getUnreadCount
              ? m.getUnreadCount(user.id || wa)
              : 0;
            setNotifCount(Math.max(baseCount, extraNotifs));
          } catch {}
        };
        try {
          if (m.checkAndNotifyExpirations) m.checkAndNotifyExpirations();
        } catch {}
        updateBadge();
        window.addEventListener("wenze-notif", updateBadge);
        const i1 = setInterval(() => {
          try {
            if (m.checkAndNotifyExpirations) m.checkAndNotifyExpirations();
          } catch {}
          updateBadge();
          loadAnnonces();
        }, 60 * 60 * 1000);
        const i2 = setInterval(updateBadge, 3000);
        stopNotifs = () => {
          window.removeEventListener("wenze-notif", updateBadge);
          clearInterval(i1);
          clearInterval(i2);
        };
      })
      .catch(() => {});

    window.addEventListener("storage", onChange);
    window.addEventListener("wenze-update", onChange);
    window.addEventListener("wenze-tarifs-update", onChange);
    return () => {
      cancelled = true;
      if (stopNotifs) stopNotifs();
      window.removeEventListener("storage", onChange);
      window.removeEventListener("wenze-update", onChange);
      window.removeEventListener("wenze-tarifs-update", onChange);
    };
  }, [loadAnnonces]);

  const filtered = useMemo(() => {
    let list = [...annonces];

    // Filtrer les offres gros pour les acheteurs simples
    if (estAcheteurSimple || filtrePole === "detail" || filtrePole === "prestataire") {
      if (estAcheteurSimple) {
        list = list.filter((a) => !estOffreGros(a));
      }
    }

    if (filtrePole === "detail") {
      list = list.filter((a) => !estOffreGros(a) && a.categorieId !== "prestataires");
    } else if (filtrePole === "grossiste" && !estAcheteurSimple) {
      list = list.filter(
        (a) => estOffreGros(a) || a.categorieId === "gros-autres"
      );
    } else if (filtrePole === "prestataire") {
      list = list.filter(
        (a) =>
          String(a.categorieId || "").includes("service") ||
          String(a.categorie || "").toLowerCase().includes("service") ||
          String(a.typeCompte || "").toLowerCase().includes("prestataire")
      );
    }

    if (selectedCat !== "all") {
      list = list.filter((a) => a.categorieId === selectedCat);
    }
    if (selectedProvince !== "toutes") {
      list = list.filter(
        (a) =>
          (a.province || "Kinshasa").toLowerCase() ===
          selectedProvince.toLowerCase()
      );
    }
    if (selectedCommune !== "toutes") {
      list = list.filter(
        (a) =>
          (a.commune || "").toLowerCase() === selectedCommune.toLowerCase()
      );
    }
    if (filtreQuartier.trim()) {
      const q = filtreQuartier.trim().toLowerCase();
      list = list.filter((a) => (a.quartier || "").toLowerCase().includes(q));
    }
    if (filtreAvenue.trim()) {
      const av = filtreAvenue.trim().toLowerCase();
      list = list.filter((a) => (a.avenue || "").toLowerCase().includes(av));
    }
    if (videoSeulement) {
      list = list.filter((a) => a.isVideo);
    }
    if (debounced) {
      const s = debounced.toLowerCase();
      list = list.filter(
        (a) =>
          (a.titre || "").toLowerCase().includes(s) ||
          (a.description || "").toLowerCase().includes(s) ||
          (a.province || "").toLowerCase().includes(s) ||
          (a.commune || "").toLowerCase().includes(s) ||
          (a.quartier || "").toLowerCase().includes(s) ||
          (a.avenue || "").toLowerCase().includes(s)
      );
    }

    const withDist = list.map((a) => {
      if (
        geoCoords &&
        typeof a.lat === "number" &&
        typeof a.lng === "number"
      ) {
        return {
          ...a,
          _distanceKm: distanceKm(geoCoords.lat, geoCoords.lng, a.lat, a.lng),
        };
      }
      return { ...a, _distanceKm: null };
    });

    const time = (a: any) =>
      new Date(a.created_at || a.createdAt || 0).getTime();

    return withDist
      .sort((a, b) => {
        if (tri === "proximite") {
          const da =
            typeof a._distanceKm === "number"
              ? a._distanceKm
              : Number.POSITIVE_INFINITY;
          const db =
            typeof b._distanceKm === "number"
              ? b._distanceKm
              : Number.POSITIVE_INFINITY;
          if (da !== db) return da - db;
        }
        if (tri === "moins_cher") {
          return Number(a.prix || 0) - Number(b.prix || 0);
        }
        if (tri === "plus_cher") {
          return Number(b.prix || 0) - Number(a.prix || 0);
        }
        if (tri === "recent") {
          return time(b) - time(a);
        }

        // Priorité logistique : 1. Quartier -> 2. Commune & Province -> 3. Pays / International
        const scoreA = calculerScoreLogistique(a, moi);
        const scoreB = calculerScoreLogistique(b, moi);
        if (scoreA !== scoreB) return scoreA - scoreB;

        if (a.isBoosted !== b.isBoosted) return a.isBoosted ? -1 : 1;
        if (a.isPayant !== b.isPayant) return a.isPayant ? -1 : 1;
        return time(b) - time(a);
      })
      .slice(0, MAX_ANNONCES_ACTIVES);
  }, [
    annonces,
    estAcheteurSimple,
    filtrePole,
    debounced,
    selectedCat,
    selectedProvince,
    selectedCommune,
    filtreQuartier,
    filtreAvenue,
    geoCoords,
    moi,
    tri,
    videoSeulement,
  ]);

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
        province: String(u.province || "Kinshasa"),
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
        province: String(a.province || "Kinshasa"),
        note: "4.7",
        abonnes: "850",
      });
    }
    return res.slice(0, 6);
  }, [utilisateursBruts, annonces, estAcheteurSimple]);

  const ventesFlash = useMemo(
    () => filtered.filter((a: any) => a.venteFlash).slice(0, 8),
    [filtered]
  );

  const recommandations = useMemo(() => {
    const zoneCible =
      selectedCommune !== "toutes" ? selectedCommune : maCommune;
    return [...filtered]
      .sort((a: any, b: any) => {
        const aScore =
          (a.recommandeParDG ? 4 : 0) +
          ((a.commune || "").toLowerCase() === zoneCible.toLowerCase()
            ? 2
            : 0) +
          (a.isPayant ? 1 : 0);
        const bScore =
          (b.recommandeParDG ? 4 : 0) +
          ((b.commune || "").toLowerCase() === zoneCible.toLowerCase()
            ? 2
            : 0) +
          (b.isPayant ? 1 : 0);
        return bScore - aScore;
      })
      .slice(0, 6);
  }, [filtered, selectedCommune, maCommune]);

  const tabs = useMemo(
    () =>
      CATEGORIES_WENZE.filter((c: any) => {
        if (c.id === "client") return false;
        if (estAcheteurSimple && c.id === "gros-autres") return false;
        return true;
      }).map((c: any) => ({
        id: c.id as string,
        label: ((c.icon || "") + " " + (c.titreCourt || c.titre || c.id)).trim(),
        count: filtered.filter((a) => a.categorieId === c.id).length,
      })),
    [filtered, estAcheteurSimple]
  );

  const optionsModalCategories = useMemo(() => {
    const findTabId = (keywords: string[], fallback: string) => {
      const found = tabs.find((t: any) => {
        const low = `${t.id} ${t.label}`.toLowerCase();
        return keywords.some((k) => low.includes(k));
      });
      return found ? found.id : fallback;
    };

    const detailId = findTabId(
      ["detail", "détail", "boutique", "commerce"],
      "commerces-services"
    );
    const grosId = findTabId(["grossiste", "gros", "autre"], "gros-autres");

    const base = [
      {
        id: "all",
        emoji: "🌐",
        titre: "Tout le service",
        description: "Vente en détail et prestataires de service disponibles",
        count: filtered.length,
      },
      {
        id: detailId,
        emoji: "🛍️",
        titre: "Vente en détail & Prestataires",
        description: "Boutiques détail et prestataires de service",
        count: filtered.filter((a) => a.categorieId === detailId).length,
      },
    ];

    if (!estAcheteurSimple) {
      base.push({
        id: grosId,
        emoji: "🏭",
        titre: "Grossiste et autres",
        description: "Achat en gros, production et autres activités",
        count: filtered.filter((a) => a.categorieId === grosId).length,
      });
    }

    return base;
  }, [tabs, filtered, estAcheteurSimple]);

  // Toutes les routes sont reliées à des pages existantes pour éviter tout 404
  const raccourcisFonctionnalites = useMemo(() => {
    const items = [
      { label: "🏠 Accueil & Vitrine", href: "/", besoinCompte: false },
      { label: "🗂️ Catégories", href: "/categories", besoinCompte: false },
      { label: "🏬 Boutiques & Prestataires", href: "/boutiques", besoinCompte: false },
      { label: "🎬 Wenze Video", href: "/video", besoinCompte: false },
      { label: "➕ Publier une annonce", href: "/publier", besoinCompte: true },
      { label: `🛒 Mon Panier (${cartCount})`, href: "/panier", besoinCompte: true },
      { label: `🔔 Notifications (${notifCount})`, href: "/notifications", besoinCompte: true },
      { label: "💎 Abonnements & Boost", href: "/abonnement", besoinCompte: true },
      {
        label: "👤 Mon Espace",
        href: moi ? "/profil" : "/connexion",
        besoinCompte: false,
      },
    ];
    if (jeSuisDG) {
      items.push({ label: "👑 Bureau DG Privé", href: "/dg", besoinCompte: false });
    }
    return items;
  }, [cartCount, notifCount, moi, jeSuisDG]);

  const naviguerRaccourci = (href: string, besoinCompte: boolean) => {
    setMenuRaccourcisOuvert(false);
    if (besoinCompte && !exigerCompte(router, href)) return;
    router.push(href);
  };

  const choisirCategorieModal = (catId: string) => {
    setSelectedCat(catId);
    setModalCategoriesOuvert(false);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const toggleFavori = (id: string) => {
    if (typeof window === "undefined") return;
    const keyStr = String(id);
    const suivant = favoris.includes(keyStr)
      ? favoris.filter((f) => f !== keyStr)
      : [keyStr, ...favoris];
    setFavoris(suivant);
    safeWriteStorage("wenze_favoris_ids", JSON.stringify(suivant));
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
      pousserNotificationPerso(
        readUser(),
        "annonce",
        `Recommandation basculée pour l'annonce #${id}`,
        "Recommandation DG"
      );
      notifierFluxDG("moderation", `Recommandation modifiée sur annonce #${id}`, {
        annonceId: id,
        acteur: ownerKey,
      });
      loadAnnonces();
      showToast("Recommandation mise à jour ★");
    }
  };

  const addPanier = (a: any) => {
    if (!exigerCompte(router, "/")) return;
    try {
      const panier = readList("wenze_panier");
      if (panier.some((p: any) => String(p.id) === String(a.id))) {
        showToast("Déjà dans le panier 🛒");
        return;
      }
      const estGros = estOffreGros(a);
      const minGros = estGros ? Number(a.minimumCommande || 10) : 1;
      if (estGros && !jeSuisGrossiste) {
        showToast("🔒 Prix gros réservé aux Grossistes et au DG");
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
        showToast("Stockage plein : supprimez d'anciennes annonces");
        return;
      }
      setCartCount(panier.length);
      pousserNotificationPerso(
        readUser(),
        "panier",
        `Ajout au panier : "${a.titre}" (${usd(prixUnitaire)} / ${toCDFString(
          prixUnitaire
        )})`,
        "Panier WENZE"
      );
      notifierFluxDG(
        "paiement",
        `Panier / transaction préparée : "${a.titre}" (${usd(
          prixUnitaire * minGros
        )} / ${toCDFString(prixUnitaire * minGros)})`,
        {
          annonceId: a.id,
          boutiqueWa: a._wa,
          acheteurKey: ownerKey,
          montantUSD: prixUnitaire * minGros,
        }
      );
      if (estGros) {
        showToast(
          `Ajouté : ${usd(prixUnitaire)} / ${toCDFString(prixUnitaire)} (${
            a.uniteGros || "carton"
          } x${minGros}) • 0 % comm`
        );
      } else {
        showToast(
          "Ajouté : " + usd(a.prix) + " / " + a.prixCDF + " • 0 % comm 🛒"
        );
      }
    } catch (e: any) {
      showToast(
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
      pousserNotificationPerso(
        readUser(),
        "contact",
        `Contact WhatsApp initié pour "${a.titre}"`,
        "Contact vendeur"
      );
      notifierFluxDG("boutique", `Contact acheteur-vendeur sur "${a.titre}"`, {
        annonceId: a.id,
        boutiqueWa: a._wa,
        acheteurKey: ownerKey,
      });
      window.open(lien, "_blank", "noopener");
    }
  };

  const keepCurrent = (a: any) => {
    safeWriteStorage("wenze_current_produit", JSON.stringify(a));
  };
  const openProduit = (a: any) => {
    keepCurrent(a);
    pousserNotificationPerso(
      readUser(),
      "navigation",
      `Ouverture de la fiche produit "${a.titre}"`,
      "Consultation article"
    );
    router.push("/produit/" + a.id);
  };
  const openVideoPage = (a: any) => {
    keepCurrent(a);
    pousserNotificationPerso(
      readUser(),
      "navigation",
      `Ouverture vidéo "${a.titre}"`,
      "Wenze Video"
    );
    router.push("/video?id=" + a.id);
  };

  const prixMoyen = filtered.length
    ? Math.round(
        filtered.reduce((s, a) => s + Number(a.prix || 0), 0) / filtered.length
      )
    : 0;
  const payantCount = filtered.filter((a) => a.isPayant).length;

  const resetLocalisation = () => {
    setSelectedProvince("toutes");
    setSelectedCommune("toutes");
    setFiltreQuartier("");
    setFiltreAvenue("");
    setGeoCoords(null);
    if (tri === "proximite") setTri("logistique");
  };

  const bgCouleur = "var(--wenze-bg, " + (design.couleurFond || "#FFFBF0") + ")";
  const btnCouleur =
    "var(--wenze-btn, " + (design.couleurBouton || "#6C3CE0") + ")";
  const rayonCarte =
    "var(--wenze-radius, " + (design.rayonCarte || "16px") + ")";

  if (design.maintenance && !jeSuisDG) {
    return (
      <div
        className="w-full max-w-[460px] sm:max-w-xl md:max-w-3xl mx-auto min-h-dvh p-6 pt-24 text-center"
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
    <div
      className="min-h-dvh pb-24 md:pb-12"
      style={{ background: bgCouleur }}
    >
      <div className="w-full max-w-[460px] sm:max-w-xl md:max-w-4xl lg:max-w-6xl mx-auto px-3 sm:px-5 pt-3 space-y-3.5">
        {/* ===== EN-TÊTE : 3 POINTS / MENU + LOGO WENZE + PROFIL / INSTALL ===== */}
        <header className="space-y-3 relative">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={goBack}
                aria-label="Retour"
                className="w-8 h-8 bg-white border rounded-full font-black text-[14px] flex items-center justify-center shrink-0"
              >
                ←
              </button>

              <button
                type="button"
                onClick={() => setMenuRaccourcisOuvert((v) => !v)}
                aria-label="Menu des 3 points"
                title="Menu WENZE"
                className="w-8 h-8 bg-white border border-gray-300 text-black rounded-full font-black text-[15px] flex items-center justify-center shrink-0"
              >
                ⋮
              </button>

              <Link href="/" className="flex items-center gap-1.5 min-w-0 ml-0.5">
                {design.logo ? (
                  <img
                    src={design.logo}
                    alt={design.titre || APP_NAME}
                    className="w-8 h-8 rounded-full object-cover border shrink-0"
                  />
                ) : (
                  <div
                    style={{ background: design.couleur || "#6C3CE0" }}
                    className="w-8 h-8 rounded-full text-white flex items-center justify-center font-black shrink-0"
                  >
                    W
                  </div>
                )}
                <span className="font-black text-[14px] tracking-tight text-black truncate">
                  {APP_NAME}
                  <span style={{ color: design.couleur || "#6C3CE0" }}>.</span>
                </span>
              </Link>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                className="text-white px-3 py-2 rounded-full font-black text-[11px]"
              >
                {moi ? "Profil" : "Connexion"}
              </button>

              {!estDejaInstalle && (
                <button
                  type="button"
                  onClick={telechargerApplication}
                  aria-label="Télécharger l'application"
                  title="Télécharger l'application"
                  className="bg-white border border-gray-300 text-black px-2.5 py-2 rounded-full font-black text-[11px]"
                >
                  ⬇️
                </button>
              )}
            </div>
          </div>

          {menuRaccourcisOuvert && (
            <div
              style={{ borderRadius: rayonCarte }}
              className="bg-white border border-gray-200 p-3 shadow-lg space-y-1.5 z-40"
            >
              <div className="flex items-center justify-between pb-1 border-b border-gray-100">
                <p className="font-black text-[12px] text-gray-900">
                  ⚡ Menu WENZE • {tauxActif.toLocaleString("fr-FR")} CDF/$ • 0 % comm
                </p>
                <button
                  type="button"
                  onClick={() => setMenuRaccourcisOuvert(false)}
                  className="text-[11px] font-black text-gray-500"
                >
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
                {raccourcisFonctionnalites.map((item) => (
                  <button
                    key={item.href + item.label}
                    type="button"
                    onClick={() =>
                      naviguerRaccourci(item.href, item.besoinCompte)
                    }
                    className="text-left rounded-xl border border-gray-100 hover:border-black px-2.5 py-2 text-[11px] font-bold text-gray-900 truncate"
                    style={{ background: bgCouleur }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Bannière design style maquette + données Wenze Wenze */}
          <div
            style={{
              borderRadius: rayonCarte,
              background:
                "linear-gradient(125deg, #3B0764 0%, #6C3CE0 58%, #F97316 100%)",
            }}
            className="p-4 sm:p-5 text-white shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <span className="inline-block text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-white/15">
                  Kinshasa &amp; 26 provinces RDC • 0 % commission
                </span>
                <h1 className="font-black text-[20px] sm:text-[24px] leading-[1.15]">
                  {design.titre || "Bienvenue chez WENZE"}
                </h1>
                <p className="text-[12px] sm:text-[13px] text-white/90">
                  {design.slogan ||
                    "Là où les opportunités deviennent une réalité."}
                </p>
              </div>
              {jeSuisDG && (
                <button
                  type="button"
                  onClick={() => router.push("/dg")}
                  className="shrink-0 bg-white text-[#3B0764] px-3 py-1.5 rounded-full text-[10px] font-black"
                >
                  👑 DG Privé
                </button>
              )}
            </div>
            <p className="text-[11px] text-white/80 mt-2 leading-relaxed">
              {design.apropos}
            </p>
          </div>
        </header>

        {toast ? (
          <div className="bg-black text-white p-3 rounded-xl text-[12px] font-bold text-center">
            {toast}
          </div>
        ) : null}

        {/* ===== RECHERCHE + GÉOLOCALISATION + FILTRE ===== */}
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Produit, service, quartier, commune, province..."
            className="flex-1 min-w-0 rounded-full border border-gray-300 bg-white px-4 py-2 text-xs text-gray-900 placeholder:text-gray-400 focus:border-black focus:outline-none"
          />
          <button
            type="button"
            onClick={activerGeolocalisation}
            disabled={geoLoading}
            title="Activer ma position GPS"
            className={`shrink-0 rounded-full border px-3 py-2 text-xs font-black ${
              geoCoords
                ? "border-black bg-black text-white"
                : "border-gray-300 bg-white text-gray-900"
            }`}
          >
            {geoLoading ? "GPS..." : "📍"}
          </button>
          <button
            type="button"
            onClick={() => setFiltreOuvert((v) => !v)}
            style={{ background: btnCouleur }}
            className="shrink-0 rounded-full px-3.5 py-2 text-xs font-black text-white"
          >
            Filtre
          </button>
        </div>

        {/* ===== LES 3 PÔLES (MAQUETTE : VENTE EN DÉTAIL / GROS / PRESTATAIRES) ===== */}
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
                : "bg-white"
            }`}
          >
            <div className="text-lg">❤️</div>
            <div className="font-black text-[11px] leading-tight">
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
                  : "bg-white"
              }`}
            >
              <div className="text-lg">🏪</div>
              <div className="font-black text-[11px] leading-tight">
                Vente en gros et autres
              </div>
            </button>
          ) : (
            <Link
              href="/acheteur"
              style={{ borderRadius: rayonCarte }}
              className="p-2.5 border bg-white text-center flex flex-col justify-center"
            >
              <div className="text-lg">📍</div>
              <div className="font-black text-[11px] leading-tight">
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
                : "bg-white"
            }`}
          >
            <div className="text-lg">🛠️</div>
            <div className="font-black text-[11px] leading-tight">
              Prestataires de services
            </div>
          </button>
        </div>

        {/* Couverture géographique RDC : 26 provinces / 24 communes Kinshasa */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[10px] font-bold">
          <select
            aria-label="Province de la RDC"
            value={selectedProvince}
            onChange={(e) => {
              const prov = e.target.value;
              setSelectedProvince(prov);
              if (prov !== "Kinshasa" && prov !== "toutes") {
                setSelectedCommune("toutes");
              }
            }}
            className="rounded-full border border-gray-300 bg-white px-2.5 py-1 text-[10px] font-black text-gray-900"
          >
            <option value="toutes">🇨🇩 26 Provinces (Toutes)</option>
            {PROVINCES_RDC.map((prov) => (
              <option key={prov} value={prov}>
                {prov}
              </option>
            ))}
          </select>

          {(selectedProvince === "toutes" ||
            selectedProvince === "Kinshasa") && (
            <select
              aria-label="Commune de Kinshasa"
              value={selectedCommune}
              onChange={(e) => setSelectedCommune(e.target.value)}
              className="rounded-full border border-gray-300 bg-white px-2.5 py-1 text-[10px] font-black text-gray-900"
            >
              <option value="toutes">🏙️ 24 Communes Kinshasa</option>
              {COMMUNES_KINSHASA.map((com) => (
                <option key={com} value={com}>
                  {com}
                </option>
              ))}
            </select>
          )}

          {(selectedProvince !== "toutes" ||
            selectedCommune !== "toutes" ||
            filtreQuartier ||
            filtreAvenue ||
            geoCoords ||
            filtrePole !== "TOUS") && (
            <button
              type="button"
              onClick={() => {
                resetLocalisation();
                setFiltrePole("TOUS");
              }}
              className="shrink-0 rounded-full bg-gray-200 px-2.5 py-1 text-[10px] font-black text-gray-800"
            >
              ✕ Réinitialiser
            </button>
          )}
        </div>

        {/* Panneau Filtre avancé */}
        {filtreOuvert && (
          <div className="rounded-2xl border border-gray-200 bg-white p-3 space-y-2.5">
            <p className="text-[11px] font-black">
              Trier par (1. Quartier → 2. Commune &amp; Province → 3. Pays)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["logistique", "📍 Zone (Quartier/Commune)"],
                  ["recent", "Plus récents"],
                  ["moins_cher", "Moins cher"],
                  ["plus_cher", "Plus cher"],
                  ["proximite", "📡 GPS Proximité"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    if (val === "proximite" && !geoCoords) {
                      activerGeolocalisation();
                      return;
                    }
                    setTri(val);
                  }}
                  className={`rounded-full border px-3 py-1 text-[11px] font-bold ${
                    tri === val
                      ? "border-black bg-black text-white"
                      : "border-gray-300 bg-white text-gray-800"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <input
                type="text"
                value={filtreQuartier}
                onChange={(e) => setFiltreQuartier(e.target.value)}
                placeholder="Quartier (ex: Matonge)"
                className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-[11px] text-gray-900 placeholder:text-gray-400 focus:border-black focus:outline-none"
              />
              <input
                type="text"
                value={filtreAvenue}
                onChange={(e) => setFiltreAvenue(e.target.value)}
                placeholder="Avenue (ex: Victoire)"
                className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-[11px] text-gray-900 placeholder:text-gray-400 focus:border-black focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 pt-1 text-[11px] font-bold">
              <input
                type="checkbox"
                checked={videoSeulement}
                onChange={(e) => setVideoSeulement(e.target.checked)}
                className="h-4 w-4 accent-black"
              />
              Avec vidéo seulement
            </label>
          </div>
        )}

        {/* Onglets catégories alignés sur les 4 comptes */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCat("all")}
            className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-black ${
              selectedCat === "all"
                ? "bg-black text-white"
                : "bg-white border text-gray-800"
            }`}
          >
            Tout ({filtered.length})
          </button>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedCat(t.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-black ${
                selectedCat === t.id
                  ? "bg-black text-white"
                  : "bg-white border text-gray-800"
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>

        {/* 4 boutons rapides (Panier, Notifs, Publier, Notifs Perso) */}
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => router.push("/panier")}
            className="bg-white border rounded-2xl py-3 text-center"
          >
            <p className="text-[18px]">🛒</p>
            <p className="text-[9px] font-black">Panier ({cartCount})</p>
          </button>
          <button
            type="button"
            onClick={() => router.push("/notifications")}
            className="bg-white border rounded-2xl py-3 text-center relative"
          >
            <p className="text-[18px]">🔔</p>
            <p className="text-[9px] font-black">Notifs ({notifCount})</p>
            {notifCount > 0 && (
              <span className="absolute top-1 right-2 w-4 h-4 bg-red-500 text-white text-[9px] rounded-full flex items-center justify-center font-black">
                {notifCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!exigerCompte(router, "/")) return;
              router.push("/publier");
            }}
            className="bg-white border rounded-2xl py-3 text-center"
          >
            <p className="text-[18px]">➕</p>
            <p className="text-[9px] font-black">Publier</p>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!exigerCompte(router, "/")) return;
              setNotifsOuvert((v) => !v);
            }}
            className="bg-white border rounded-2xl py-3 text-center"
          >
            <p className="text-[18px]">📩</p>
            <p className="text-[9px] font-black">
              Perso ({moi ? notifsPerso.length : 0})
            </p>
          </button>
        </div>

        {/* ===== NOTIFICATIONS STRICTEMENT PERSONNELLES ===== */}
        {notifsOuvert && moi && (
          <div className="bg-white border border-gray-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-black text-[13px] text-gray-900">
                  📩 Mes notifications personnelles
                </p>
                <p className="text-[10px] text-gray-500">
                  Privé à votre compte — visible uniquement par vous.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifsOuvert(false)}
                className="text-[11px] font-black text-gray-500"
              >
                Fermer
              </button>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={notePerso}
                onChange={(e) => setNotePerso(e.target.value)}
                placeholder="Ajouter un rappel personnel..."
                className="flex-1 rounded-xl border border-gray-300 px-3 py-1.5 text-[11px]"
              />
              <button
                type="button"
                onClick={ajouterNotePerso}
                className="rounded-xl bg-black text-white px-3 py-1.5 text-[11px] font-black"
              >
                Ajouter
              </button>
            </div>

            {notifsPerso.length === 0 ? (
              <p className="text-[11px] text-gray-500 py-2">
                Aucune notification personnelle pour le moment.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {notifsPerso.map((item: any) => (
                  <div
                    key={item.id}
                    style={{ background: bgCouleur }}
                    className="flex items-center justify-between gap-2 rounded-xl border border-amber-100 px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 truncate">
                        {item.message}
                      </p>
                      <p className="text-[9px] text-gray-500">{item.date}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => supprimerNotifPerso(item.id)}
                      className="text-[10px] font-black text-red-600 shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ===== VENTE FLASH AVEC COMPTE À REBOURS ===== */}
        {ventesFlash.length > 0 && (
          <div
            style={{ borderRadius: rayonCarte }}
            className="bg-orange-50 border border-orange-200 p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-black text-[13px] text-gray-900">
                  🔥 VENTE FLASH ({ventesFlash.length})
                </p>
                <div className="flex items-center gap-1 text-[10px] font-black">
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
                href="/vente-flash"
                className="text-[10px] font-black bg-black text-white px-2.5 py-1 rounded-full shrink-0"
              >
                Voir tout →
              </Link>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {ventesFlash.map((vf: any) => (
                <button
                  key={vf.id}
                  type="button"
                  onClick={() => openProduit(vf)}
                  className="min-w-[135px] w-[135px] shrink-0 bg-white border border-orange-200 rounded-xl p-2 text-left"
                >
                  <p className="font-black text-[11px] text-gray-900 truncate">
                    {vf.titre}
                  </p>
                  <p className="text-[10px] font-bold text-[#FF6B00] mt-0.5">
                    {fmtUSD(vf.prix)}$ / {vf.prixCDF}
                  </p>
                  <p className="text-[9px] text-gray-500 truncate">
                    {vf.commune || vf.province}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ===== BOUTIQUES POPULAIRES ===== */}
        {boutiquesPopulaires.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-black text-[13px] text-gray-900">
                🏪 Boutiques populaires
              </p>
              <Link
                href="/boutiques"
                className="text-[11px] font-bold text-[#6C3CE0]"
              >
                Voir tout →
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {boutiquesPopulaires.map((btq: any) => (
                <Link
                  key={btq.id}
                  href={`/boutiques?q=${encodeURIComponent(btq.nom)}`}
                  style={{ borderRadius: rayonCarte }}
                  className="bg-white border p-3 text-center space-y-1.5 hover:border-black transition"
                >
                  <div className="w-10 h-10 mx-auto rounded-full bg-gray-900 text-white font-black text-xs flex items-center justify-center">
                    {btq.nom.slice(0, 2).toUpperCase()}
                  </div>
                  <p className="font-black text-[11px] truncate">{btq.nom}</p>
                  <p className="text-[9px] text-gray-500 truncate">
                    {btq.commune} • {btq.province}
                  </p>
                  <p className="text-[10px] font-bold text-amber-600">
                    ★ {btq.note} • {btq.abonnes}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* ===== RECOMMANDATIONS POUR VOUS ===== */}
        {recommandations.length > 0 && (
          <div
            style={{ borderRadius: rayonCarte }}
            className="bg-yellow-50 border border-yellow-300 p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between">
              <p className="font-black text-[13px] text-gray-900">
                ⭐ Recommandations à{" "}
                {selectedCommune !== "toutes" ? selectedCommune : maCommune}
              </p>
              <span className="text-[10px] font-bold text-gray-600">
                0 % commission
              </span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {recommandations.map((rec: any) => {
                const estFav = favoris.includes(String(rec.id));
                return (
                  <div
                    key={rec.id}
                    className="min-w-[145px] w-[145px] shrink-0 bg-white border border-yellow-200 rounded-xl p-2 text-left relative"
                  >
                    <button
                      type="button"
                      onClick={() => toggleFavori(String(rec.id))}
                      aria-label="Favori"
                      className="absolute top-1.5 right-1.5 text-xs"
                    >
                      {estFav ? "❤️" : "🤍"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openProduit(rec)}
                      className="w-full text-left pr-4"
                    >
                      <p className="font-black text-[11px] text-gray-900 truncate">
                        {rec.recommandeParDG ? "★ " : ""}
                        {rec.titre}
                      </p>
                      <p className="text-[10px] font-bold text-gray-800 mt-0.5">
                        {fmtUSD(rec.prix)}$ / {rec.prixCDF}
                      </p>
                      <p className="text-[9px] text-gray-500 truncate">
                        {rec.province || "Kinshasa"}
                        {rec.commune ? ` • ${rec.commune}` : ""}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex justify-between items-center gap-2">
          <p className="font-black text-[11px]">
            {filtered.length}/{MAX_ANNONCES_ACTIVES} annonce(s) publique(s)
            {payantCount > 0 ? " • ✅ " + payantCount + " payants" : ""} •{" "}
            {prixMoyen}$ / {toCDFString(prixMoyen)} moy • 0 % comm
          </p>
          <Link
            href="/categories"
            className="text-[10px] text-black font-bold border px-3 py-1 rounded-full bg-white shrink-0"
          >
            Catalogue →
          </Link>
        </div>

        <FlashVideo
          annonces={filtered}
          onOpen={(a: any) => openVideoPage(a)}
          couleurAccent={design.couleur}
        />

        {/* ===== BANNIÈRE BOOST VISIBILITÉ (MAQUETTE) ===== */}
        <div
          style={{
            borderRadius: rayonCarte,
            background: "linear-gradient(135deg, #4C1D95 0%, #6C3CE0 100%)",
          }}
          className="p-4 text-white flex items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-black text-[14px]">
              📣 Boostez votre visibilité !
            </p>
            <p className="text-[11px] text-white/85">
              Mettez vos offres en avant à Kinshasa et dans les 26 provinces.
            </p>
            <Link
              href="/abonnement"
              className="inline-block mt-1 px-3 py-1 rounded-full bg-white text-[#4C1D95] font-black text-[10px]"
            >
              Voir les formules →
            </Link>
          </div>
          <span className="text-3xl shrink-0">📢</span>
        </div>

        {/* ===== GRILLE D'ANNONCES ===== */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {filtered.length === 0 ? (
            <div className="col-span-2 sm:col-span-3 lg:col-span-4 text-center py-12 bg-white border rounded-2xl p-4">
              <p className="text-[32px]">🛍️</p>
              <p className="font-black text-[13px] mt-2">
                Aucune annonce visible pour cette zone
              </p>
              <p className="text-[11px] text-gray-500 mt-1">
                Modifiez vos filtres (quartier, commune, province, avenue) ou
                publiez votre première annonce.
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
        </div>
      </div>

      {/* ===== MODALE CATÉGORIES ===== */}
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

            <div className="grid gap-2">
              {optionsModalCategories.map((opt) => (
                <button
                  key={opt.titre}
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
