"use client";

import React, { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { getTauxCDFActif, toCDFString, usd } from "@/lib/paiement";
import { normalizeTypeCompte } from "@/lib/categories";

export const APP_NAME = "WENZE WENZE";
export const fmtUSD = (n: any) =>
  `${Number(n || 0).toLocaleString("fr-FR")} $`;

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

function isSafeMedia(src: any): boolean {
  if (typeof src !== "string" || !src) return false;
  if (src.startsWith("data:video")) return false;
  if (src.startsWith("data:") && src.length > 250000) return false;
  return true;
}

function readDesign(): any {
  try {
    if (typeof window === "undefined") return {};
    const rawCfg = localStorage.getItem("wenze_config_publique");
    const rawTheme = localStorage.getItem("wenze_theme_design");
    const rawPub = localStorage.getItem("wenze_design_pub");
    const cfg = rawCfg ? JSON.parse(rawCfg) : {};
    const theme = rawTheme ? JSON.parse(rawTheme) : {};
    const pub = rawPub ? JSON.parse(rawPub) : {};
    const logo = cfg?.logo || pub?.logo || theme?.logo || "";

    return {
      logo: isSafeMedia(logo) ? logo : "",
      couleur: theme?.main || pub?.couleur || cfg?.couleur || "#6C3CE0",
      couleurBouton:
        theme?.btn || pub?.couleurBouton || cfg?.couleurBouton || "#6C3CE0",
      couleurFond:
        theme?.bg || pub?.couleurFond || cfg?.couleurFond || "#FFFBF0",
      rayonCarte: pub?.rayonCarte || theme?.radius || "16px",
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
    window.addEventListener("wenze-design-update", syncDesign);
    window.addEventListener("wenze-tarifs-update", syncDesign);
    return () => {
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
            loading="lazy"
            decoding="async"
            className="w-8 h-8 rounded-full object-cover border shrink-0"
          />
        ) : null}
        <div className="flex-1 min-w-0 flex items-center bg-white border rounded-full px-3 py-2 shadow-2xs">
          <span className="text-[14px]">🔍</span>
          <input
            type="search"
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

  const handleMedia = props.onMedia || props.onImage;
  const handleOpen = props.onOpen;
  const handleCart = props.onCart || props.onAddPanier;
  const handleContact = props.onContact || props.onContacter;
  const handleToggleRecommande = props.onToggleRecommande;

  const moi = props.moi !== undefined ? props.moi : readCurrentUser();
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

  const rayon = `var(--wenze-radius, ${props.rayonCarte || "16px"})`;
  const couleurBtn = `var(--wenze-btn, ${props.couleurBouton || "#6C3CE0"})`;
  const hasPhoto = isSafeMedia(item.photo);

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
        className="relative w-full h-[145px] sm:h-[170px] bg-gray-100 overflow-hidden"
      >
        {hasPhoto ? (
          item.isVideo ? (
            <video
              src={item.photo}
              className="w-full h-full object-cover"
              muted
              playsInline
              preload="none"
            />
          ) : (
            <img
              src={item.photo}
              alt={item.titre || "Annonce"}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          )
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[36px]">
            {props.icon || "🏬"}
          </div>
        )}
        {item.isVideo && (
          <span className="absolute inset-0 flex items-center justify-center text-[28px] bg-black/20">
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
        className="text-left p-2.5 flex-1 min-w-0"
      >
        <p className="font-black text-[12px] leading-tight line-clamp-2 break-words">
          {item.titre}
        </p>
        <p className="text-[10px] text-gray-500 mt-1 line-clamp-1">
          {item.description || lieuAffiche}
        </p>
        <p
          className="font-black text-[12px] mt-1.5 leading-snug"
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
          className="flex-1 text-white py-2 rounded-full font-black text-[11px] transition"
        >
          🛒 Ajouter
        </button>
        <button
          type="button"
          onClick={() => handleContact && handleContact(item)}
          className="flex-1 bg-[#25D366] text-white py-2 rounded-full font-black text-[11px] transition"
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

  const raw = a || annonce;
  const data =
    raw || (typeof src === "string" ? { photo: src, titre: "Image" } : src);
  if (!data) return null;

  const moi = props.moi !== undefined ? props.moi : readCurrentUser();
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
  const couleurBtn = `var(--wenze-btn, ${props.couleurBouton || "#6C3CE0"})`;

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
        <div className="w-10" />
      </div>

      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden max-w-4xl w-full mx-auto">
        {data.isVideo && typeof photo === "string" && photo.startsWith("data:video") ? (
          <video
            src={photo}
            controls
            playsInline
            preload="metadata"
            className="max-w-full max-h-full rounded-2xl"
          />
        ) : isSafeMedia(photo) ? (
          <img
            src={photo}
            alt={data.titre || "Aperçu"}
            decoding="async"
            className="max-w-full max-h-full object-contain rounded-2xl"
          />
        ) : (
          <div className="text-white text-center space-y-2">
            <p className="text-4xl">🛍️</p>
            <p className="text-xs font-bold">{data.titre || APP_NAME}</p>
          </div>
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
export function BottomNav({ cartCount, onOpenCategories, couleurBouton }: any) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const couleurActif = `var(--wenze-btn, ${couleurBouton || "#6C3CE0"})`;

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
