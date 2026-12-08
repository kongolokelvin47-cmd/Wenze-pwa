"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { getCurrentUser, cle9 } from "@/lib/connexion";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";
import {
  TAUX_CDF,
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  toCDF,
  usd,
  isCompteCache,
  checkFreemiumWenze,
} from "@/lib/paiement";
import { getCategorieById, normalizeCategorie } from "@/lib/categories";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const MAX_FREE_IMAGES = Math.min(3, Number(FREEMIUM?.maxImages || 3));
const FREE_DAYS = Number(FREEMIUM?.dureeJours || 30);

type PanierItem = {
  id: string;
  titre: string;
  prix: number;
  prixUSD?: number;
  price?: number;
  typeAnnonce?: string;
  prixGros?: number;
  prixGrosUSD?: number;
  uniteGros?: string;
  minimumCommande?: number;
  photo?: string;
  images?: string[];
  vendeur: string;
  nomBoutique?: string;
  whatsapp: string;
  ownerWhatsapp?: string;
  categorieId?: string;
  province?: string;
  commune?: string;
  quartier?: string;
  quantite: number;
  _vendeurCache?: boolean;
  _palierId?: string;
};

function safeNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function safeUsd(v: number): string {
  try {
    return usd(safeNum(v, 0));
  } catch {
    return `${safeNum(v, 0).toFixed(2)} $`;
  }
}

function safeCdfStr(v: number): string {
  try {
    return toCDFString(safeNum(v, 0));
  } catch {
    return `${Math.round(safeNum(v, 0) * 2300)} FC`;
  }
}

function safeCdf(v: number): number {
  try {
    return safeNum(toCDF(safeNum(v, 0)), 0);
  } catch {
    return Math.round(safeNum(v, 0) * 2300);
  }
}

function safeParseList(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getOwnerKey(u: any): string {
  if (!u || typeof u !== "object") return "";
  const wa = String(
    u.ownerWhatsapp || u.whatsapp || u.phone_e164 || u.telephone || ""
  )
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
  const id = String(u.id || u.uid || u.email || "").trim();
  return wa || id || "";
}

function notifierPanier(
  action: "COMMANDE_WA" | "SUPPRIME" | "VIDE",
  userObj: any,
  detail: string,
  meta?: Record<string, any>
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(userObj);
    const titre =
      action === "COMMANDE_WA"
        ? "Commande envoyée sur WhatsApp"
        : action === "SUPPRIME"
        ? "Article retiré du panier"
        : "Panier vidé";
    const message =
      action === "COMMANDE_WA"
        ? `Commande WhatsApp panier : ${detail}`
        : action === "SUPPRIME"
        ? `Article retiré du panier (${detail})`
        : `Panier vidé (${detail})`;

    if (owner) {
      const notifKey = `wenze_notifications_perso_${owner}`;
      const prev = safeParseList(notifKey);
      const entry = {
        id: `notif_pan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ownerKey: owner,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        titre,
        message,
        lien: "/panier",
        lu: false,
      };
      window.localStorage.setItem(
        notifKey,
        JSON.stringify([entry, ...prev].slice(0, 60))
      );
      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre,
            message,
            lien: "/panier",
            lu: false,
          })
          .then(() => {});
      }
      window.dispatchEvent(new Event("wenze-notifications-update"));
    }

    if (action === "COMMANDE_WA") {
      notifierFluxDG("paiement", message, {
        acteurWhatsapp: cle9(owner),
        role: String(userObj?.typeCompte || userObj?.role || "acheteur"),
        ...(meta || {}),
      });
    }
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

function formatZoneArticle(it: PanierItem): string {
  return [
    it.commune || "Kinshasa",
    it.quartier ? `Q/ ${it.quartier}` : "",
    it.province && it.province !== "Kinshasa" ? it.province : "",
  ]
    .filter(Boolean)
    .join(" • ");
}

export default function Panier() {
  const [items, setItems] = useState<PanierItem[]>([]);
  const [moi, setMoi] = useState<any>(null);
  const [tauxActif, setTauxActif] = useState<number>(2300);

  const roleNormalise = String(
    moi?.typeCompte || moi?.role || "acheteur"
  ).toLowerCase();
  const jeSuisDG =
    moi?.roleAdmin === "dg" ||
    roleNormalise === "dg" ||
    Boolean(moi?.dgSessionActive);
  const jeSuisGrossiste = roleNormalise === "grossiste" || jeSuisDG;

  const prixUnitairePour = useCallback(
    (it: PanierItem): number => {
      if (it.typeAnnonce === "gros" && jeSuisGrossiste) {
        const pg = safeNum(it.prixGrosUSD ?? it.prixGros, 0);
        if (pg > 0) return pg;
      }
      return safeNum(it.prixUSD ?? it.prix ?? it.price, 0);
    },
    [jeSuisGrossiste]
  );

  const prixAffichePour = useCallback(
    (it: PanierItem): string => {
      const mUSD = prixUnitairePour(it);
      if (mUSD <= 0) return "Prix sur demande";
      const baseStr = `${safeUsd(mUSD)} / ${safeCdfStr(mUSD)}`;
      if (it.typeAnnonce === "gros" && jeSuisGrossiste) {
        return `${baseStr} / ${it.uniteGros || "carton"}`;
      }
      return baseStr;
    },
    [prixUnitairePour, jeSuisGrossiste]
  );

  const load = useCallback(() => {
    try {
      if (typeof window === "undefined") return;

      try {
        const tauxCourant = safeNum(getTauxCDFActif?.() ?? TAUX_CDF, 2300);
        if (tauxCourant > 0) setTauxActif(tauxCourant);
      } catch {}

      try {
        setMoi(getCurrentUser?.() ?? null);
      } catch {
        setMoi(null);
      }

      const savedList = safeParseList("wenze_panier")
        .filter((x) => x && typeof x === "object")
        .slice(0, PLAFOND_ACTIVES);

      const allUsers = safeParseList("wenze_all_users");
      const userMap = new Map<string, any>();
      for (const u of allUsers) {
        const wa = cle9(u?.ownerWhatsapp || u?.whatsapp || u?.telephone || "");
        if (wa) userMap.set(wa, u);
      }

      const normalized: PanierItem[] = savedList.map((it: any, index: number) => {
        const prixDetailUSD = safeNum(it?.prixUSD ?? it?.prix ?? it?.price, 0);
        const prixGrosVal = safeNum(it?.prixGrosUSD ?? it?.prixGros, 0);
        const imgs: string[] = Array.isArray(it?.images)
          ? it.images.filter(Boolean).slice(0, MAX_FREE_IMAGES)
          : it?.photo
          ? [String(it.photo)]
          : [];

        const wa = cle9(it?.ownerWhatsapp || it?.whatsapp || it?.userId || "");
        const uVendeur = userMap.get(wa) || {
          ownerWhatsapp: wa,
          createdAt: "",
          id: wa,
        };

        let vendeurCache = false;
        let palierId = "FREEMIUM";
        try {
          vendeurCache = Boolean(isCompteCache && isCompteCache(uVendeur));
          const ab = checkFreemiumWenze && checkFreemiumWenze(uVendeur, 0);
          palierId = ab?.palierId || (ab?.isPaye ? "ACTIF" : "FREEMIUM");
        } catch {}

        let catId = "commerces-services";
        try {
          catId = normalizeCategorie(it?.categorieId || "commerces-services");
        } catch {}

        return {
          id: String(it?.id || it?.annonceId || `item_${index}`),
          titre: String(it?.titre || it?.title || it?.name || "Article"),
          prix: prixDetailUSD,
          prixUSD: prixDetailUSD,
          price: it?.price,
          typeAnnonce: it?.typeAnnonce,
          prixGros: prixGrosVal,
          prixGrosUSD: prixGrosVal,
          uniteGros: String(it?.uniteGros || "carton"),
          minimumCommande: Math.max(1, safeNum(it?.minimumCommande, 10)),
          photo: imgs[0] || (it?.photo ? String(it.photo) : undefined),
          images: imgs,
          vendeur: String(
            it?.vendeur || it?.nomBoutique || it?.user || "Boutique RDC"
          ),
          nomBoutique: it?.nomBoutique || it?.vendeur,
          whatsapp: String(it?.whatsapp || it?.ownerWhatsapp || ""),
          ownerWhatsapp: String(it?.ownerWhatsapp || it?.whatsapp || ""),
          categorieId: catId,
          province: String(it?.province || uVendeur?.province || "Kinshasa"),
          commune: String(it?.commune || uVendeur?.commune || "Kinshasa"),
          quartier: String(it?.quartier || uVendeur?.quartier || ""),
          quantite: Math.max(1, safeNum(it?.quantite ?? it?.qty, 1)),
          _vendeurCache: vendeurCache,
          _palierId: palierId,
        };
      });

      setItems(normalized);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    load();
    let cancelled = false;

    void (async () => {
      try {
        await hydraterDepuisSupabase?.();
        if (!cancelled && supabase) {
          await chargerConfigTarifsDepuisSupabase?.(supabase);
        }
        if (!cancelled) load();
      } catch {}
    })();

    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key.includes("panier") ||
        e.key.includes("wenze_user") ||
        e.key.includes("wenze_all_users") ||
        e.key.includes("wenze_taux_cdf")
      ) {
        load();
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("wenze-update", load);
    window.addEventListener("wenze-tarifs-update", load);
    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("wenze-update", load);
      window.removeEventListener("wenze-tarifs-update", load);
    };
  }, [load]);

  const grouped = useMemo(() => {
    const map = new Map<string, PanierItem[]>();
    for (const it of items) {
      const wa = cle9(it.ownerWhatsapp || it.whatsapp || "") || it.vendeur;
      if (!map.has(wa)) map.set(wa, []);
      map.get(wa)!.push(it);
    }
    return Array.from(map.entries()).map(([wa, list]) => ({
      wa,
      vendeur: list[0].vendeur || list[0].nomBoutique || "Boutique",
      items: list,
      totalUSD: list.reduce((s, i) => s + prixUnitairePour(i) * i.quantite, 0),
      isCache: Boolean(list[0]._vendeurCache),
      palier: list[0]._palierId || "FREEMIUM",
    }));
  }, [items, prixUnitairePour]);

  const totalGlobalUSD = useMemo(
    () => items.reduce((s, i) => s + prixUnitairePour(i) * i.quantite, 0),
    [items, prixUnitairePour]
  );

  const updateQty = (id: string, delta: number) => {
    try {
      if (typeof window === "undefined") return;
      const saved = safeParseList("wenze_panier");
      const idx = saved.findIndex(
        (it: any) => String(it?.id || it?.annonceId || "") === String(id)
      );
      if (idx < 0) return;
      const isGros = saved[idx]?.typeAnnonce === "gros";
      const min = isGros
        ? Math.max(1, safeNum(saved[idx]?.minimumCommande, 10))
        : 1;
      const nextQ = safeNum(saved[idx]?.quantite ?? saved[idx]?.qty, 1) + delta;
      if (nextQ <= 0 && !isGros) {
        saved.splice(idx, 1);
      } else {
        const clamped = Math.max(min, nextQ);
        saved[idx].quantite = clamped;
        saved[idx].qty = clamped;
      }
      window.localStorage.setItem("wenze_panier", JSON.stringify(saved));
      window.dispatchEvent(new Event("wenze-update"));
      load();
    } catch {}
  };

  const removeItem = (id: string) => {
    try {
      if (typeof window === "undefined") return;
      const saved = safeParseList("wenze_panier");
      const next = saved.filter(
        (it: any) => String(it?.id || it?.annonceId || "") !== String(id)
      );
      window.localStorage.setItem("wenze_panier", JSON.stringify(next));
      notifierPanier("SUPPRIME", moi, String(id));
      load();
    } catch {}
  };

  const clearPanier = () => {
    try {
      if (typeof window === "undefined") return;
      if (!window.confirm(`Vider le panier (${items.length} article(s)) ?`)) {
        return;
      }
      window.localStorage.setItem("wenze_panier", "[]");
      notifierPanier("VIDE", moi, `${items.length} article(s)`);
      setItems([]);
    } catch {}
  };

  const grosRestreint = items.filter(
    (it) => it.typeAnnonce === "gros" && !jeSuisGrossiste
  );

  if (items.length === 0) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-24">
        <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
          <Link
            href="/"
            className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center font-black"
          >
            ←
          </Link>
          <div className="min-w-0">
            <h1 className="font-black text-[16px] truncate">
              Panier Wenze Wenze
            </h1>
            <p className="text-[10px] text-gray-500">
              0 article • 0 % commission • Taux {tauxActif} CDF/$
            </p>
          </div>
        </header>

        <div className="p-4">
          <div className="bg-white border-2 border-dashed rounded-2xl p-8 text-center mt-6">
            <p className="text-4xl">🛒</p>
            <p className="font-black mt-2">Votre panier est vide</p>
            <p className="text-[11px] text-gray-500 mt-1">
              0 % commission • {safeUsd(1)} = {safeCdfStr(1)}
            </p>
            <Link
              href="/"
              className="mt-4 inline-block bg-black text-white px-6 py-3 rounded-full font-black text-[12px]"
            >
              Découvrir en RDC
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-28">
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
        <Link
          href="/"
          className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center font-black"
        >
          ←
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-black text-[16px] truncate">
            Panier • {items.length} article(s)
          </h1>
          <p className="text-[10px] text-gray-500 truncate">
            {grouped.length} boutique(s) • 0 % commission • Taux {tauxActif} CDF/$
          </p>
        </div>
        <button
          type="button"
          onClick={clearPanier}
          className="text-[11px] bg-gray-100 px-3 py-1.5 rounded-full font-bold shrink-0"
        >
          Vider
        </button>
      </header>

      <div className="p-3 space-y-4">
        {grosRestreint.length > 0 && (
          <div className="bg-orange-50 border border-orange-300 rounded-2xl p-3">
            <p className="font-black text-[12px]">
              ℹ️ {grosRestreint.length} article(s) gros chiffré(s) au tarif détail
            </p>
            <p className="text-[11px] text-gray-600 mt-1">
              Les tarifs gros sont réservés aux comptes Grossiste et DG.
            </p>
          </div>
        )}

        {grouped.map((g) => {
          const wa = cle9(g.wa);
          const lignes = g.items
            .map((i) => {
              const subUSD = prixUnitairePour(i) * i.quantite;
              return `• ${i.titre} x${i.quantite} (${formatZoneArticle(i)}) — ${safeUsd(
                subUSD
              )} / ${safeCdfStr(subUSD)}`;
            })
            .join("\n");

          const text = encodeURIComponent(
            `Bonjour ${g.vendeur}, commande Wenze Wenze (0 % commission) :\n${lignes}\nTotal boutique : ${safeUsd(
              g.totalUSD
            )} / ${safeCdfStr(g.totalUSD)}`
          );

          let catObj: any = null;
          try {
            catObj = getCategorieById(
              normalizeCategorie(g.items[0].categorieId || "commerces-services")
            );
          } catch {}

          return (
            <div
              key={g.wa}
              className={`bg-white rounded-2xl border overflow-hidden ${
                g.isCache ? "opacity-75 border-dashed" : "shadow-sm"
              }`}
            >
              <div className="p-3 flex items-center gap-3 bg-gray-50 border-b">
                <div className="w-10 h-10 bg-white rounded-full border flex items-center justify-center text-lg shrink-0">
                  {catObj?.icon || "🏪"}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-black text-[13px] flex items-center gap-1.5 truncate">
                    <span className="truncate">{g.vendeur}</span>
                    <span className="text-[9px] bg-gray-200 px-1.5 py-0.5 rounded-full shrink-0">
                      {g.palier}
                      {g.isCache ? " • is_visible = false" : ""}
                    </span>
                  </p>
                  <p className="text-[10px] text-gray-500">
                    {g.items.length} article(s) • {safeUsd(g.totalUSD)} /{" "}
                    {safeCdfStr(g.totalUSD)}
                  </p>
                </div>
                <span className="text-[10px] text-gray-400 shrink-0">
                  {wa ? `0${wa.slice(-9)}` : ""}
                </span>
              </div>

              <div className="divide-y divide-gray-100">
                {g.items.map((it) => {
                  let cat: any = null;
                  try {
                    cat = getCategorieById(
                      normalizeCategorie(it.categorieId || "commerces-services")
                    );
                  } catch {}
                  const estGros = it.typeAnnonce === "gros";
                  const min = estGros
                    ? Math.max(1, safeNum(it.minimumCommande, 10))
                    : 1;
                  const lineTotalUSD = prixUnitairePour(it) * it.quantite;

                  return (
                    <div key={it.id} className="p-3 flex gap-3">
                      <Link
                        href={`/produit/${encodeURIComponent(it.id)}`}
                        className="w-[64px] h-[64px] bg-gray-50 rounded-xl overflow-hidden flex items-center justify-center shrink-0"
                      >
                        {it.photo || it.images?.[0] ? (
                          <img
                            src={it.photo || it.images?.[0]}
                            alt={it.titre}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-xl">{cat?.icon || "📦"}</span>
                        )}
                      </Link>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-[12px] truncate">
                          {it.titre}
                        </p>
                        <p className="text-[10px] text-gray-400 truncate mt-0.5">
                          📍 {formatZoneArticle(it)}
                        </p>
                        {estGros && (
                          <span className="text-[9px] bg-orange-500 text-white px-2 py-0.5 rounded-full font-black inline-block mt-0.5">
                            GROS {jeSuisGrossiste ? "(TARIF GROS)" : "(DÉTAIL)"}
                          </span>
                        )}
                        <p className="text-[11px] font-black text-orange-600 mt-0.5">
                          {prixAffichePour(it)}
                        </p>
                        {it.quantite > 1 && (
                          <p className="text-[10px] font-bold text-gray-800">
                            Sous-total ({it.quantite}) : {safeUsd(lineTotalUSD)} /{" "}
                            {safeCdfStr(lineTotalUSD)} ({safeCdf(lineTotalUSD)} FC)
                          </p>
                        )}
                        {estGros && (
                          <p className="text-[10px] text-gray-500">
                            Minimum : {min} {it.uniteGros || "cartons"}
                          </p>
                        )}

                        <div className="flex items-center gap-2 mt-1.5">
                          <div className="flex items-center gap-1 bg-gray-100 rounded-full px-2 py-1">
                            <button
                              type="button"
                              onClick={() => updateQty(it.id, -1)}
                              disabled={estGros && it.quantite <= min}
                              className="w-5 h-5 bg-white rounded-full flex items-center justify-center text-[12px] font-bold disabled:opacity-30"
                            >
                              -
                            </button>
                            <span className="text-[11px] font-bold px-2">
                              {it.quantite}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQty(it.id, 1)}
                              className="w-5 h-5 bg-black text-white rounded-full flex items-center justify-center text-[12px] font-bold"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(it.id)}
                            className="text-[10px] bg-red-50 text-red-600 px-2 py-1 rounded-full font-bold"
                          >
                            Suppr
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3 flex gap-2">
                {wa && (
                  <a
                    href={`https://wa.me/${wa}?text=${text}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      notifierPanier(
                        "COMMANDE_WA",
                        moi,
                        `${g.vendeur} (${safeUsd(g.totalUSD)})`,
                        {
                          vendeur: g.vendeur,
                          whatsappVendeur: wa,
                          montantUSD: g.totalUSD,
                          montantCDF: safeCdfStr(g.totalUSD),
                          nbArticles: g.items.length,
                        }
                      )
                    }
                    className="flex-1 bg-[#25D366] text-white text-[12px] font-black py-3 rounded-full flex justify-center items-center gap-2"
                  >
                    💬 Commander • {safeUsd(g.totalUSD)}
                  </a>
                )}
                <Link
                  href={`/boutiques/${encodeURIComponent(wa || g.wa)}`}
                  className="px-4 bg-gray-100 rounded-full flex items-center justify-center text-[11px] font-bold"
                >
                  Boutique
                </Link>
              </div>
            </div>
          );
        })}

        <div className="bg-white border rounded-2xl p-4">
          <div className="flex justify-between text-[13px] items-baseline gap-2">
            <span className="font-bold">Total global</span>
            <span className="font-black text-right">
              {safeUsd(totalGlobalUSD)} / {safeCdfStr(totalGlobalUSD)}
            </span>
          </div>
          <p className="text-[10px] text-gray-500 mt-1">
            0 % commission • Taux {tauxActif} CDF/$ • Max {PLAFOND_ACTIVES} actives •
            Freemium {MAX_FREE_IMAGES} img / {FREE_DAYS}j
          </p>
        </div>

        <Link
          href="/"
          className="block text-center text-[11px] bg-white border rounded-full py-3 font-bold"
        >
          ← Continuer vos achats
        </Link>
      </div>

      <div className="fixed bottom-0 max-w-[430px] w-full bg-white/95 backdrop-blur border-t px-4 py-3 z-30 flex justify-between items-center gap-2">
        <span className="font-black text-[13px] truncate">
          Total : {safeUsd(totalGlobalUSD)} / {safeCdfStr(totalGlobalUSD)}
        </span>
        <span className="text-[10px] text-gray-500 shrink-0">
          {items.length} art. • 0 % comm
        </span>
      </div>
    </div>
  );
}
