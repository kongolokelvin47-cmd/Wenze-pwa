"use client";

import React, { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { getTauxCDFActif, toCDFString, usd } from "@/lib/paiement";
import { normalizeTypeCompte } from "@/lib/categories";

export const APP_NAME = "WENZE WENZE";
export const fmtUSD = (n: any) =>
  `${Number(n || 0).toLocaleString("fr-FR")} $`;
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
export function waLink(wa: any, msg: string = "") {
  let digits = String(wa || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("243")) {
    const local = digits.slice(3).replace(/^0+/, "");
    return local
      ? `https://wa.me/243${local}?text=${encodeURIComponent(msg)}`
      : "";
  }
  digits = digits.replace(/^0+/, "");
  if (!digits) return "";
  const full =
    digits.length === 9 && /^[89]/.test(digits) ? `243${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(msg)}`;
}

function readDesign(): any {
  try {
    if (typeof window === "undefined") return {};
    const root = document.documentElement;
    const cssBg = getComputedStyle(root)
      .getPropertyValue("--wenze-bg")
      .trim();
    const cssBtn = getComputedStyle(root)
      .getPropertyValue("--wenze-btn")
      .trim();
    const cssRadius = getComputedStyle(root)
      .getPropertyValue("--wenze-radius")
      .trim();

    const rawCfg = localStorage.getItem("wenze_config_publique");
    const rawTheme = localStorage.getItem("wenze_theme_design");
    const rawPub = localStorage.getItem("wenze_design_pub");
    const cfg = rawCfg ? JSON.parse(rawCfg) : {};
    const theme = rawTheme ? JSON.parse(rawTheme) : {};
    const pub = rawPub ? JSON.parse(rawPub) : {};

    return {
      logo: cfg?.logo || pub?.logo || theme?.logo || "",
      couleur: theme?.main || pub?.couleur || cfg?.couleur || "#6C3CE0",
      couleurBouton:
        cssBtn ||
        theme?.btn ||
        pub?.couleurBouton ||
        cfg?.couleurBouton ||
        "#6C3CE0",
      couleurFond:
        cssBg ||
        theme?.bg ||
        pub?.couleurFond ||
        cfg?.couleurFond ||
        "#FFFBF0",
      rayonCarte: cssRadius || pub?.rayonCarte || theme?.radius || "16px",
      ...pub,
    };
  } catch {}
  return {};
}

function readCurrentUser(): any {
  try {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem("wenze_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// ================= HEADER =================
export function HomeHeader({
  ab,
  payantCount,
  boostedCount,
  search,
  onSearch,
  selectedCat,
  onSelectCat,
  totalCount,
  onToggleFiltre,
  filtreOuvert,
}: any) {
  const [design, setDesign] = useState<any>(() => readDesign());
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2850)
  );

  useEffect(() => {
    const syncDesign = () => {
      setDesign(readDesign());
      setTauxActif(Number(getTauxCDFActif() || 2850));
    };
    syncDesign();
    window.addEventListener("storage", syncDesign);
    window.addEventListener("wenze-update", syncDesign);
    window.addEventListener("wenze-design-update", syncDesign);
    window.addEventListener("wenze-tarifs-update", syncDesign);
    return () => {
      window.removeEventListener("storage", syncDesign);
      window.removeEventListener("wenze-update", syncDesign);
      window.removeEventListener("wenze-design-update", syncDesign);
      window.removeEventListener("wenze-tarifs-update", syncDesign);
    };
  }, []);

  const couleurAccent = design.couleur || "#6C3CE0";
  const couleurBtn = `var(--wenze-btn, ${design.couleurBouton || "#6C3CE0"})`;
  const couleurFond = `var(--wenze-bg, ${design.couleurFond || "#FFFBF0"})`;

  return (
    <div
      style={{ background: couleurFond }}
      className="sticky top-0 z-30 backdrop-blur pb-2 pt-2 border-b border-black/5"
    >
      <div className="px-3 sm:px-5 flex gap-2 items-center max-w-6xl mx-auto">
        {design.logo ? (
          <img
            src={design.logo}
            alt={APP_NAME}
            className="w-8 h-8 rounded-full object-cover border shrink-0"
          />
        ) : null}
        <div className="flex-1 min-w-0 flex items-center bg-white border rounded-full px-3 py-2 shadow-2xs">
          <span className="text-[14px]">🔍</span>
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Que recherchez-vous ?"
            className="flex-1 min-w-0 outline-none text-[12px] font-bold px-2 bg-transparent"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearch("")}
              className="text-[13px] font-black px-1"
            >
              ✕
            </button>
          )}
        </div>
        {onToggleFiltre && (
          <button
            type="button"
            aria-expanded={Boolean(filtreOuvert)}
            onClick={onToggleFiltre}
            style={{ background: couleurBtn }}
            className="shrink-0 text-white px-3.5 py-2 rounded-full font-black text-[11px] shadow-2xs"
          >
            Filtre
          </button>
        )}
      </div>

      <div className="px-3 sm:px-5 mt-2 flex gap-2 items-center flex-wrap max-w-6xl mx-auto">
        <span className="text-[10px] font-black bg-white border px-2.5 py-1 rounded-full">
          {totalCount} annonces
        </span>
        <span className="text-[10px] font-black bg-white border px-2.5 py-1 rounded-full">
          {usd(1)} = {toCDFString(1)} ({tauxActif.toLocaleString("fr-FR")} FC)
        </span>
        <span className="text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-full">
          0 % commission
        </span>
        {payantCount > 0 && (
          <span className="text-[10px] font-black bg-green-100 px-2.5 py-1 rounded-full">
            ✅ {payantCount} vérifiés
          </span>
        )}
        {boostedCount > 0 && (
          <span className="text-[10px] font-black bg-yellow-100 px-2.5 py-1 rounded-full">
            🔥 {boostedCount} boostés
          </span>
        )}
        {ab?.palierId && (
          <span
            className="text-[10px] font-black px-2.5 py-1 rounded-full"
            style={{ background: couleurAccent, color: "#fff" }}
          >
            {ab.palierId}
          </span>
        )}
        {selectedCat && selectedCat !== "all" && onSelectCat && (
          <button
            type="button"
            onClick={() => onSelectCat("all")}
            className="text-[10px] font-black bg-black text-white px-2.5 py-1 rounded-full"
          >
            ✕ {selectedCat}
          </button>
        )}
      </div>
    </div>
  );
}

// ================= CARTE ANNONCE =================
export function AnnonceCard(props: any) {
  const item = props.a || props.annonce;
  if (!item) return null;

  const [design, setDesign] = useState<any>(() => readDesign());
  const [moi, setMoi] = useState<any>(() => readCurrentUser());

  useEffect(() => {
    const sync = () => {
      setDesign(readDesign());
      setMoi(readCurrentUser());
    };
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

  const handleMedia = props.onMedia || props.onImage;
  const handleOpen = props.onOpen;
  const handleCart = props.onCart || props.onAddPanier;
  const handleContact = props.onContact || props.onContacter;
  const handleToggleRecommande = props.onToggleRecommande;

  const monType = normalizeTypeCompte(
    moi?.typeCompte || moi?.type_compte || moi?.role
  );
  const monRole = String(moi?.role || "client").toLowerCase();
  const jeSuisDG =
    Boolean(props.jeSuisDG) ||
    moi?.roleAdmin === "dg" ||
    monRole === "dg" ||
    Boolean(moi?.dgSessionActive);
  const jeSuisGrossiste =
    Boolean(props.jeSuisGrossiste) ||
    monRole === "grossiste" ||
    monType === "grossiste" ||
    jeSuisDG;
  const estAcheteurSimple = !jeSuisDG && !jeSuisGrossiste;

  const estGros =
    item.typeAnnonce === "gros" ||
    String(item.typeOffre || "").toLowerCase() === "gros";
  const afficherTarifGros = estGros && !estAcheteurSimple;

  const estFlash = Boolean(
    item.venteFlash ||
      item.flashSale ||
      item.isFlash ||
      Number(item.remise || 0) > 0
  );
  const grosUsd = Number(item.prixGros || item.prix || 0);
  const detailUsd = Number(item.prix || 0);
  const prixAffiche = afficherTarifGros
    ? `${toCDFString(grosUsd)} • ${usd(grosUsd)} / ${
        item.uniteGros || "Carton"
      }`
    : `${item.prixCDF || toCDFString(detailUsd)} • ${usd(detailUsd)}`;

  const lieuAffiche = item.quartier
    ? `${item.commune || "Kinshasa"} • Q/ ${item.quartier}`
    : item.commune || item.province || "Kinshasa";
  const distLabel =
    typeof item._distanceKm === "number"
      ? ` • ${item._distanceKm.toFixed(1)} km`
      : "";

  const rayon = `var(--wenze-radius, ${design.rayonCarte || "16px"})`;
  const couleurBtn = `var(--wenze-btn, ${design.couleurBouton || "#6C3CE0"})`;

  return (
    <div
      style={{ borderRadius: rayon }}
      className="bg-white border overflow-hidden flex flex-col shadow-sm relative min-w-0"
    >
      {jeSuisDG && handleToggleRecommande && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleToggleRecommande(item.id);
          }}
          title="Recommander / retirer"
          className={`absolute top-2 left-2 z-10 w-7 h-7 rounded-full text-[12px] font-black flex items-center justify-center border ${
            item.recommandeParDG
              ? "bg-yellow-400 text-black border-black"
              : "bg-white/90 text-gray-500 border-gray-300"
          }`}
        >
          ★
        </button>
      )}

      <button
        type="button"
        onClick={() => handleMedia && handleMedia(item)}
        className="relative w-full h-[150px] sm:h-[175px] bg-gray-100 overflow-hidden"
      >
        {item.photo ? (
          item.isVideo ? (
            <video
              src={item.photo}
              className="w-full h-full object-cover"
              muted
              playsInline
              preload="metadata"
            />
          ) : (
            <img
              src={item.photo}
              alt={item.titre || "Annonce"}
              className="w-full h-full object-cover"
            />
          )
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[40px]">
            {props.icon || "🏬"}
          </div>
        )}
        {item.isVideo && (
          <span className="absolute inset-0 flex items-center justify-center text-[32px] bg-black/20">
            ▶️
          </span>
        )}
        {item.isBoosted ? (
          <span className="absolute top-2 right-2 bg-yellow-400 text-black text-[9px] font-black px-2 py-0.5 rounded-full">
            🔥 BOOSTÉ
          </span>
        ) : estFlash ? (
          <span className="absolute top-2 right-2 bg-[#E11D48] text-white text-[9px] font-black px-2 py-0.5 rounded-full">
            {Number(item.remise || 0) > 0
              ? `-${Number(item.remise)}%`
              : "⚡ FLASH"}
          </span>
        ) : null}
        {afficherTarifGros && (
          <span className="absolute bottom-2 left-2 bg-orange-600 text-white text-[9px] font-black px-2 py-0.5 rounded-full">
            🏭 GROS
          </span>
        )}
        {item.recommandeParDG && (
          <span className="absolute bottom-2 right-2 bg-yellow-400 text-black text-[9px] font-black px-2 py-0.5 rounded-full">
            ⭐
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => handleOpen && handleOpen(item)}
        className="text-left p-3 flex-1 min-w-0"
      >
        <p className="font-black text-[12px] leading-tight line-clamp-2 break-words">
          {item.titre}
        </p>
        <p className="text-[10px] text-gray-500 mt-1 line-clamp-1">
          {item.description || lieuAffiche}
        </p>
        <p
          className="font-black text-[12px] mt-2 leading-snug"
          style={{ color: afficherTarifGros ? "#EA580C" : "#111827" }}
        >
          {prixAffiche}
        </p>
        <p className="text-[10px] text-gray-500 mt-0.5 line-clamp-1">
          {item.vendeurBadge || "🆓"} {item.vendeurPalier || "Standard"} •{" "}
          {lieuAffiche}
          {distLabel}
          {afficherTarifGros && item.minimumCommande
            ? ` • Min: ${item.minimumCommande}`
            : ""}
        </p>
      </button>

      <div className="p-2 pt-0 flex gap-1.5">
        <button
          type="button"
          onClick={() => handleCart && handleCart(item)}
          style={{ background: couleurBtn }}
          className="flex-1 text-white py-2.5 rounded-full font-black text-[11px] transition"
        >
          🛒 Ajouter
        </button>
        <button
          type="button"
          onClick={() => handleContact && handleContact(item)}
          className="flex-1 bg-[#25D366] text-white py-2.5 rounded-full font-black text-[11px] transition"
        >
          💬 WhatsApp
        </button>
      </div>
    </div>
  );
}

// ================= IMAGE VIEWER =================
export function ImageViewer(props: any) {
  const { a, annonce, src, onClose } = props;
  const handleOpen = props.onOpen || props.onOpenProduit;
  const handleCart = props.onCart || props.onAddPanier;
  const handleContact = props.onContact || props.onContacter;

  const [design, setDesign] = useState<any>(() => readDesign());
  const [moi, setMoi] = useState<any>(() => readCurrentUser());

  useEffect(() => {
    const sync = () => {
      setDesign(readDesign());
      setMoi(readCurrentUser());
    };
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

  const raw = a || annonce;
  const data =
    raw || (typeof src === "string" ? { photo: src, titre: "Image" } : src);
  if (!data) return null;

  const monType = normalizeTypeCompte(
    moi?.typeCompte || moi?.type_compte || moi?.role
  );
  const monRole = String(moi?.role || "client").toLowerCase();
  const peutVoirGros =
    moi?.roleAdmin === "dg" ||
    monRole === "dg" ||
    Boolean(moi?.dgSessionActive) ||
    monRole === "grossiste" ||
    monType === "grossiste";

  const photo = data.photo || data.src || src;
  const estGros = data.typeAnnonce === "gros";
  const afficherTarifGros = estGros && peutVoirGros;
  const prixUsd = afficherTarifGros
    ? Number(data.prixGros || data.prix || 0)
    : Number(data.prix || 0);
  const prixCdf = data.prixCDF || toCDFString(prixUsd);
  const couleurBtn = `var(--wenze-btn, ${design.couleurBouton || "#6C3CE0"})`;

  const telechargerVisuel = () => {
    try {
      if (photo) {
        const link = document.createElement("a");
        link.href = photo;
        link.download = `${(data.titre || "wenze-article")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")}.${data.isVideo ? "mp4" : "jpg"}`;
        link.target = "_blank";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }
      const fiche = `${APP_NAME} - ${data.titre || "Article"}\nPrix : ${usd(
        prixUsd
      )} / ${prixCdf}\nZone : ${data.province || "Kinshasa"} ${
        data.commune || ""
      }\n${data.description || ""}`;
      const blob = new Blob([fiche], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `wenze-${Date.now()}.txt`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
      <div className="flex justify-between items-center p-4 max-w-4xl w-full mx-auto">
        <button
          type="button"
          onClick={onClose}
          className="w-10 h-10 bg-white rounded-full font-black text-[18px]"
        >
          ✕
        </button>
        <p className="text-white font-black text-[12px] flex-1 text-center px-2 truncate">
          {data.titre || APP_NAME}
        </p>
        <button
          type="button"
          onClick={telechargerVisuel}
          title="Télécharger"
          aria-label="Télécharger"
          className="px-3 h-10 bg-white rounded-full font-black text-[11px] flex items-center justify-center"
        >
          ⬇️ Télécharger
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden max-w-4xl w-full mx-auto">
        {data.isVideo ? (
          <video
            src={photo}
            controls
            playsInline
            className="max-w-full max-h-full rounded-2xl"
          />
        ) : (
          <img
            src={photo}
            alt={data.titre || "Aperçu"}
            className="max-w-full max-h-full object-contain rounded-2xl"
          />
        )}
      </div>

      <div className="p-4 bg-white rounded-t-[24px] space-y-2 max-w-3xl w-full mx-auto">
        <p className="font-black text-[15px]">{data.titre}</p>
        {data.description && (
          <p className="text-[12px] text-gray-600">{data.description}</p>
        )}
        <p className="font-black text-[15px]">
          {prixCdf} • {usd(prixUsd)}
          {afficherTarifGros ? ` / ${data.uniteGros || "Carton"}` : ""}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleCart && handleCart(data)}
            style={{ background: couleurBtn }}
            className="flex-1 text-white py-3.5 rounded-full font-black text-[12px]"
          >
            🛒 Ajouter au panier
          </button>
          <button
            type="button"
            onClick={() => handleContact && handleContact(data)}
            className="flex-1 bg-[#25D366] text-white py-3.5 rounded-full font-black text-[12px]"
          >
            💬 Contacter
          </button>
        </div>
        {handleOpen && (
          <button
            type="button"
            onClick={() => handleOpen(data)}
            style={{ background: "var(--wenze-bg, #FFFBF0)" }}
            className="w-full border-2 border-black py-3 rounded-full font-black text-[12px]"
          >
            Voir la page produit →
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="w-full text-center text-[11px] text-gray-500 underline py-1"
        >
          Fermer
        </button>
      </div>
    </div>
  );
}

// ================= BOTTOM NAV =================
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

  const couleurBtn = `var(--wenze-btn, ${design.couleurBouton || "#6C3CE0"})`;
  const couleurFond = `var(--wenze-bg, ${design.couleurFond || "#FFFBF0"})`;

  const btn = (
    path: string,
    emoji: string,
    label: string,
    badge?: number,
    center?: boolean,
    onClickOverride?: () => void
  ) => {
    const isActive =
      !onClickOverride &&
      (path === "/" ? pathname === "/" : pathname.startsWith(path));
    return (
      <button
        type="button"
        onClick={() =>
          onClickOverride ? onClickOverride() : router.push(path)
        }
        className={`flex-1 flex flex-col items-center py-2 relative ${
          isActive ? "text-black" : "text-gray-400"
        } ${center ? "-mt-5" : ""}`}
      >
        {center ? (
          <span
            style={{ background: couleurBtn, borderColor: couleurFond }}
            className="w-12 h-12 text-white rounded-full flex items-center justify-center text-[20px] shadow-lg border-4"
          >
            {emoji}
          </span>
        ) : (
          <span className="text-[20px] relative">
            {emoji}
            {badge && badge > 0 ? (
              <span className="absolute -top-1 -right-3 bg-red-500 text-white text-[9px] font-black w-4 h-4 rounded-full flex items-center justify-center">
                {badge}
              </span>
            ) : null}
          </span>
        )}
        <span className="text-[9px] font-black mt-0.5">{label}</span>
        {isActive && !center && (
          <span
            style={{ background: couleurBtn }}
            className="w-6 h-1 rounded-full mt-1"
          />
        )}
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
    <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[460px] sm:max-w-xl md:max-w-3xl bg-white border-t shadow-[0_-4px_20px_rgba(0,0,0,0.08)] flex px-2 z-40 rounded-t-2xl">
      {btn("/", "🏠", "Accueil")}
      {btn(
        "/categories",
        "🗂️",
        "Catégories",
        undefined,
        false,
        handleCategoriesClick
      )}
      {btn("/video", "🎬", "Vidéo", undefined, true)}
      {btn("/boutiques", "🏪", "Boutiques")}
      {btn("/panier", "🛒", "Panier", cartCount)}
      {btn("/profil", "👤", "Compte")}
    </div>
  );
}
