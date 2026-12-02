"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { lireSession, cle9 } from "@/lib/connexion";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";
import {
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  usd,
  isCompteCache,
  checkFreemiumWenze,
} from "@/lib/paiement";
import {
  supabase,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const MAX_FREE_IMAGES = Math.min(3, Number(FREEMIUM?.maxImages || 3));
const FREE_DAYS = Number(FREEMIUM?.dureeJours || 30);

function getTimeLeft(expireAt: string, currentMs: number) {
  const diff = new Date(expireAt).getTime() - currentMs;
  if (isNaN(diff) || diff <= 0) {
    return { expired: true, text: "Terminé", h: 0, m: 0, s: 0, diff: 0 };
  }
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return { expired: false, text: `${h}h ${m}m ${s}s`, h, m, s, diff };
}

function isAnnonceActuelleVisible(a: any): boolean {
  if (
    !a ||
    a.is_visible === false ||
    a.is_public === false ||
    a.masque === true ||
    a.statut === "masque" ||
    a.statut === "expire"
  ) {
    return false;
  }
  if (
    a.isFreemium ||
    a.freemium ||
    a.plan === "GRATUIT" ||
    a.palier === "GRATUIT"
  ) {
    const baseTime = new Date(
      a.createdAt || a.created_at || a.updatedAt || 0
    ).getTime();
    if (baseTime > 0) {
      const ageJours = (Date.now() - baseTime) / (1000 * 60 * 60 * 24);
      const maxJours = Number(a.dureeJours || FREE_DAYS || 30);
      if (ageJours > maxJours) return false;
    }
  }
  return true;
}

function lireConfigPublique(): Record<string, any> {
  try {
    if (typeof window === "undefined") return {};
    const raw = localStorage.getItem("wenze_config_publique");
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function readDesignPerso(): any {
  try {
    if (typeof window === "undefined") return {};
    const rawCfg = localStorage.getItem("wenze_config_publique");
    const rawTheme = localStorage.getItem("wenze_theme_design");
    const rawPub = localStorage.getItem("wenze_design_pub");
    const cfg = rawCfg ? JSON.parse(rawCfg) : {};
    const theme = rawTheme ? JSON.parse(rawTheme) : {};
    const pub = rawPub ? JSON.parse(rawPub) : {};
    return {
      couleurFond:
        theme?.bg || pub?.couleurFond || cfg?.couleurFond || "#FFFBF0",
      couleurBouton:
        theme?.btn || pub?.couleurBouton || cfg?.couleurBouton || "#000000",
      rayonCarte: pub?.rayonCarte || theme?.radius || "16px",
    };
  } catch {
    return {};
  }
}

function getOwnerKeyFromUser(userObj: any): string {
  if (!userObj) return "";
  const wa = String(
    userObj.ownerWhatsapp ||
      userObj.whatsapp ||
      userObj.phone_e164 ||
      userObj.telephone ||
      ""
  )
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
  const id = String(userObj.id || userObj.uid || userObj.email || "")
    .trim()
    .toLowerCase();
  return wa || id || "";
}

function pousserEvenementFlash(
  userObj: any,
  categorie: "publication" | "moderation",
  resume: string,
  meta: Record<string, any> = {},
  cibleOwnerWa?: string
) {
  try {
    if (typeof window === "undefined") return;
    notifierFluxDG(categorie, resume, meta);

    const targets = new Set<string>();
    const acteurOwner = getOwnerKeyFromUser(userObj);
    if (acteurOwner) targets.add(acteurOwner);
    const cibleClean = cle9(cibleOwnerWa || "");
    if (cibleClean) targets.add(cibleClean);

    for (const owner of targets) {
      const key = `wenze_notifications_perso_${owner}`;
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      const prev = Array.isArray(parsed) ? parsed : [];
      const entry = {
        id: `notif_flash_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 7)}`,
        ownerKey: owner,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        titre: "Ventes Flash WENZE",
        type: categorie,
        message: resume,
        lu: false,
      };
      localStorage.setItem(key, JSON.stringify([entry, ...prev].slice(0, 60)));

      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre: "Ventes Flash WENZE",
            message: resume,
            lu: false,
          })
          .then(() => {});
      }
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
  } catch {}
}

export default function FlashVentePage() {
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [user, setUser] = useState<any>(null);
  const [cfgPublique, setCfgPublique] = useState<Record<string, any>>({});
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2300)
  );

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const chargerVentesFlash = useCallback(() => {
    try {
      if (typeof window === "undefined") return;
      const session: any = lireSession();
      const typeCompteSession: TypeCompteWenze = normalizeTypeCompte(
        session?.typeCompte ||
          session?.type_compte ||
          session?.role ||
          (session?.estGrossiste
            ? "grossiste"
            : session?.estPrestataire
            ? "prestataire"
            : session?.estVendeur
            ? "detail"
            : "acheteur")
      );
      setUser(session ? { ...session, typeCompte: typeCompteSession } : null);
      setCfgPublique(lireConfigPublique());
      setDesign(readDesignPerso());
      setTauxActif(Number(getTauxCDFActif() || 2300));

      const rawList = localStorage.getItem("wenze_annonces_list") || "[]";
      const parsedList = JSON.parse(rawList);
      const list = (Array.isArray(parsedList) ? parsedList : [])
        .filter((a: any) => isAnnonceActuelleVisible(a))
        .slice(0, PLAFOND_ACTIVES);

      const allUsersRaw = localStorage.getItem("wenze_all_users");
      const allUsers = allUsersRaw ? JSON.parse(allUsersRaw) : [];
      const userMap = new Map<string, any>();
      if (Array.isArray(allUsers)) {
        for (const u of allUsers) {
          const wa = cle9(
            u?.ownerWhatsapp || u?.whatsapp || u?.telephone || ""
          );
          if (wa) userMap.set(wa, u);
        }
      }

      const nowMs = Date.now();
      let flash = list.filter((a: any) => {
        const createdMs = new Date(
          a?.createdAt || a?.created_at || 0
        ).getTime();
        const isRecent = createdMs > 0 && nowMs - createdMs < 48 * 3600000;
        return Boolean(
          a?.venteFlash ||
            a?.flashSale ||
            a?.isFlash ||
            a?.flash ||
            a?.promotion ||
            Number(a?.remise || 0) > 0 ||
            isRecent
        );
      });

      if (flash.length === 0) {
        flash = list.slice(0, Math.min(20, PLAFOND_ACTIVES));
      }

      flash = flash.filter((a: any) => {
        const wa = cle9(
          a?.ownerWhatsapp || a?.whatsapp || a?.userId || ""
        );
        const u = userMap.get(wa) || {
          ownerWhatsapp: wa,
          whatsapp: wa,
          createdAt: a?.createdAt,
          id: wa,
        };
        try {
          if (typeof isCompteCache === "function" && isCompteCache(u)) {
            return false;
          }
        } catch {}
        return true;
      });

      flash = flash.map((a: any) => {
        const wa = cle9(
          a?.ownerWhatsapp || a?.whatsapp || a?.userId || ""
        );
        const u = userMap.get(wa) || {
          ownerWhatsapp: wa,
          whatsapp: wa,
          createdAt: a?.createdAt,
          id: wa,
        };
        let isPaye = false;
        let palierId = "FREEMIUM";
        let expireAt = new Date(
          new Date(a?.createdAt || nowMs).getTime() + 24 * 3600000
        ).toISOString();

        try {
          if (typeof checkFreemiumWenze === "function") {
            const ab = checkFreemiumWenze(u, 0);
            isPaye = Boolean(ab?.isPaye);
            palierId = ab?.palierId || (isPaye ? "ACTIF" : "FREEMIUM");
            expireAt = isPaye
              ? ab?.expireAt || expireAt
              : new Date(
                  new Date(a?.createdAt || nowMs).getTime() + 24 * 3600000
                ).toISOString();
          }
        } catch {}

        const rawImages: string[] = Array.isArray(a?.images)
          ? a.images
          : a?.photo
          ? [a.photo]
          : [];
        const safeImages = isPaye
          ? rawImages
          : rawImages.slice(0, MAX_FREE_IMAGES);

        return {
          ...a,
          _safeImages: safeImages,
          _isPaye: isPaye,
          _palierId: palierId,
          _expireAt: expireAt,
        };
      });

      flash.sort((a: any, b: any) => {
        if (Boolean(a.venteFlash) !== Boolean(b.venteFlash)) {
          return a.venteFlash ? -1 : 1;
        }
        if (a._isPaye && !b._isPaye) return -1;
        if (!a._isPaye && b._isPaye) return 1;
        return (
          new Date(b?.createdAt || 0).getTime() -
          new Date(a?.createdAt || 0).getTime()
        );
      });

      setAnnonces(flash.slice(0, PLAFOND_ACTIVES));
    } catch {
      setAnnonces([]);
    }
  }, []);

  useEffect(() => {
    chargerVentesFlash();

    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) await chargerConfigTarifsDepuisSupabase(supabase);
        chargerVentesFlash();
      } catch {}
    })();

    window.addEventListener("storage", chargerVentesFlash);
    window.addEventListener("wenze-update", chargerVentesFlash);
    window.addEventListener("wenze-design-update", chargerVentesFlash);
    window.addEventListener("wenze-tarifs-update", chargerVentesFlash);
    return () => {
      window.removeEventListener("storage", chargerVentesFlash);
      window.removeEventListener("wenze-update", chargerVentesFlash);
      window.removeEventListener("wenze-design-update", chargerVentesFlash);
      window.removeEventListener("wenze-tarifs-update", chargerVentesFlash);
    };
  }, [chargerVentesFlash]);

  const monTypeCompte: TypeCompteWenze = normalizeTypeCompte(
    user?.typeCompte || user?.type_compte || user?.role || "acheteur"
  );
  const monRole = String(user?.role || "").toLowerCase();
  const jeSuisDG =
    user?.roleAdmin === "dg" ||
    monRole === "dg" ||
    Boolean(user?.dgSessionActive);
  const peutPublierOffre =
    monTypeCompte === "detail" ||
    monTypeCompte === "grossiste" ||
    jeSuisDG;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return annonces.filter((a: any) => {
      const tl = getTimeLeft(a._expireAt, now);
      if (tl.expired && !a._isPaye) return false;
      if (!q) return true;
      const titre = String(a?.titre || a?.title || "").toLowerCase();
      const desc = String(a?.description || "").toLowerCase();
      const province = String(a?.province || "").toLowerCase();
      const commune = String(a?.commune || "").toLowerCase();
      return (
        titre.includes(q) ||
        desc.includes(q) ||
        province.includes(q) ||
        commune.includes(q)
      );
    });
  }, [annonces, search, now]);

  const telechargerFlash = () => {
    try {
      const payload = {
        section: "Ventes Flash WENZE RDC",
        date: new Date().toISOString(),
        tauxCDF: tauxActif,
        total: filtered.length,
        offres: filtered.map((a) => ({
          id: a.id,
          titre: a.titre || a.title,
          prixUSD: Number(a.prixUSD ?? a.prix ?? 0),
          prixCDF: toCDFString(Number(a.prixUSD ?? a.prix ?? 0)),
          province: a.province || "Kinshasa",
          commune: a.commune || "",
        })),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `wenze-ventes-flash-${Date.now()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      pousserEvenementFlash(
        user,
        "publication",
        `Téléchargement sélection Ventes Flash (${filtered.length} offres)`
      );
    } catch {}
  };

  const masquerParDG = (
    e: React.MouseEvent,
    id: string,
    titre: string,
    ownerWa?: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (!jeSuisDG) return;
    try {
      const rawList = localStorage.getItem("wenze_annonces_list") || "[]";
      const parsed = JSON.parse(rawList);
      if (!Array.isArray(parsed)) return;
      const next = parsed.map((item: any) =>
        String(item.id) === String(id)
          ? { ...item, is_visible: false, masque: true, statut: "masque" }
          : item
      );
      localStorage.setItem("wenze_annonces_list", JSON.stringify(next));

      if (supabase?.from) {
        void supabase
          .from("annonces")
          .update({ is_visible: false, statut: "masque" })
          .eq("id", String(id))
          .then(() => {});
      }

      pousserEvenementFlash(
        user,
        "moderation",
        `Offre Vente Flash masquée par DG : "${titre}" (#${id})`,
        { annonceId: id },
        ownerWa
      );
      window.dispatchEvent(new Event("wenze-update"));
      chargerVentesFlash();
    } catch {}
  };

  const bgCouleur = design.couleurFond || "#FFFBF0";
  const couleurBtn = design.couleurBouton || "#000000";
  const rayonCarte = design.rayonCarte || "16px";

  return (
    <div style={{ background: bgCouleur }} className="min-h-screen pb-24">
      <header className="sticky top-0 z-20 bg-black text-white p-3.5 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center font-black shrink-0"
          >
            ←
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-[16px] truncate">
              {cfgPublique?.titreFlashVente ||
                "⚡ Ventes Flash • Kinshasa & 26 provinces"}
            </h1>
            <p className="text-[10px] text-white/75 truncate">
              0 % commission • Taux {tauxActif} CDF/$ • Max {PLAFOND_ACTIVES}{" "}
              annonces actives
            </p>
          </div>
          <button
            type="button"
            onClick={telechargerFlash}
            className="text-[10px] bg-white/15 text-white px-2.5 py-1 rounded-full font-black shrink-0"
          >
            ⬇️ Télécharger
          </button>
          <span className="text-[10px] bg-white text-black px-2.5 py-1 rounded-full font-black shrink-0">
            {filtered.length} flash
          </span>
        </div>

        <div className="mt-3 flex gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une vente flash, province, commune..."
            className="flex-1 bg-white/10 border border-white/20 rounded-xl px-4 py-2 text-[13px] text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          {peutPublierOffre ? (
            <Link
              href="/publier"
              className="bg-white text-black px-4 py-2 rounded-xl text-[11px] font-black flex items-center shrink-0"
            >
              + Publier
            </Link>
          ) : null}
        </div>

        <div className="mt-2.5 text-[10px] text-white/80 bg-white/10 px-3 py-2 rounded-xl leading-relaxed">
          <b>0 % commission</b> • Freemium :{" "}
          <b>
            {MAX_FREE_IMAGES} images max / {FREE_DAYS} jours
          </b>{" "}
          puis <b>is_visible = false</b> • Tarif minimum : <b>{usd(1)}</b> (
          {toCDFString(1)})
        </div>
      </header>

      <div className="p-3 grid grid-cols-2 gap-3">
        {filtered.map((a: any) => {
          const tl = getTimeLeft(a._expireAt, now);
          const estGros = a?.typeAnnonce === "gros";
          const peutVoirGros =
            estGros && (monTypeCompte === "grossiste" || jeSuisDG);

          const prixUnitaire = peutVoirGros
            ? Number(
                a?.prixGrosUSD ?? a?.prixGros ?? a?.prixUSD ?? a?.prix ?? 0
              )
            : Number(a?.prixUSD ?? a?.prix ?? 0);

          const prixAncienNum = Number(a?.prixAncien || 0);
          const totalCycleMs = 24 * 3600000;
          const progressPct = tl.expired
            ? 0
            : Math.max(
                6,
                Math.min(
                  100,
                  Math.round(
                    ((totalCycleMs - Math.min(totalCycleMs, tl.diff)) /
                      totalCycleMs) *
                      100
                  )
                )
              );

          const waClean = cle9(
            a?.ownerWhatsapp || a?.whatsapp || a?.userId || ""
          );
          const waShort = waClean.slice(-9);

          return (
            <Link
              key={a.id || a.annonceId}
              href={`/produit/${encodeURIComponent(a.id || a.annonceId)}`}
              style={{ borderRadius: rayonCarte }}
              className="bg-white border border-black/10 overflow-hidden hover:shadow-md transition relative flex flex-col"
            >
              <div className="aspect-square bg-gray-100 relative">
                {a._safeImages?.[0] ? (
                  <img
                    src={a._safeImages[0]}
                    alt={a.titre || a.title || "Article flash"}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400 text-xs font-bold">
                    ⚡ FLASH
                  </div>
                )}

                <div className="absolute top-1.5 left-1.5 bg-red-600 text-white text-[9px] font-black px-2 py-1 rounded-full">
                  ⚡ {tl.text}
                </div>

                <div className="absolute top-1.5 right-1.5 text-[9px] bg-black/75 text-white px-2 py-0.5 rounded-full font-bold">
                  {a._isPaye ? a._palierId : "FREEMIUM"}
                </div>

                {jeSuisDG ? (
                  <button
                    type="button"
                    onClick={(e) =>
                      masquerParDG(
                        e,
                        String(a.id || a.annonceId),
                        String(a.titre || a.title || "Offre"),
                        waClean
                      )
                    }
                    className="absolute bottom-1.5 right-1.5 bg-black text-white text-[9px] font-black px-2 py-0.5 rounded-full"
                  >
                    Masquer (DG)
                  </button>
                ) : prixAncienNum > prixUnitaire ||
                  Number(a?.remise || 0) > 0 ? (
                  <div className="absolute bottom-1.5 left-1.5 bg-amber-300 text-black text-[9px] font-black px-2 py-0.5 rounded-full">
                    {Number(a?.remise || 0) > 0 ? `-${a.remise}%` : "PROMO"}
                  </div>
                ) : null}
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="font-bold text-[12px] line-clamp-2 leading-snug">
                    {a.titre || a.title || "Offre Flash"}
                  </div>
                  <div className="mt-1.5">
                    <div className="text-[12px] font-black text-red-600">
                      {usd(prixUnitaire)}
                    </div>
                    <div className="text-[10px] text-gray-600 font-semibold">
                      {toCDFString(prixUnitaire)}
                    </div>
                    {prixAncienNum > prixUnitaire ? (
                      <div className="text-[10px] line-through text-gray-400">
                        {usd(prixAncienNum)}
                      </div>
                    ) : null}
                  </div>
                  <div className="text-[10px] text-gray-500 mt-1 truncate">
                    {a.province || "Kinshasa"}
                    {a.commune ? ` • ${a.commune}` : ""}
                    {waShort ? ` • 0${waShort}` : ""}
                  </div>
                </div>

                <div className="mt-2.5 w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="h-full bg-red-600 transition-all duration-500"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-16 px-4">
          <div className="text-5xl mb-3">⚡</div>
          <div className="font-black text-[15px]">
            Aucune vente flash active pour le moment
          </div>
          <div className="text-[11px] text-gray-600 mt-2 max-w-[340px] mx-auto leading-relaxed">
            Les offres freemium expirées après {FREE_DAYS} jours (
            <b>is_visible = false</b>) sont masquées. Tarif minimum :{" "}
            <b>{usd(1)}</b> ({toCDFString(1)}) • 0 % commission.
          </div>
          {peutPublierOffre ? (
            <Link
              href="/publier"
              style={{ background: couleurBtn }}
              className="inline-block mt-4 text-white px-6 py-3 rounded-xl text-xs font-black"
            >
              Publier une offre flash
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
