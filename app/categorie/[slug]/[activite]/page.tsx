"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { useState, useEffect, useMemo, useCallback } from "react";
import {
  getCategorieById,
  getActiviteById,
  normalizeCategorie,
  normalizeActivite,
} from "@/lib/categories";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  TAUX_CDF,
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  toCDFString,
  usd,
  isCompteCache,
  checkFreemiumWenze,
} from "@/lib/paiement";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const MAX_FREE_IMAGES = Math.min(3, Number(FREEMIUM?.maxImages || 3));
const FREE_DAYS = Number(FREEMIUM?.dureeJours || 30);

function isAnnonceVisibleActivite(a: any): boolean {
  if (
    !a ||
    a.is_visible === false ||
    a.statut === "masque" ||
    a.statut === "expire"
  ) {
    return false;
  }
  if (a.isFreemium || a.plan === "GRATUIT" || a.palier === "GRATUIT") {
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

function formatZoneActivite(a: any): string {
  const parts = [
    a?.commune || "",
    a?.quartier ? `Q/ ${a.quartier}` : "",
    a?.province && a.province !== a.commune ? a.province : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" • ") : "RDC";
}

function tracerAnnonceClicActivite(
  roleActuel: string,
  acteurWa: string,
  titreAnnonce: string,
  activiteTitre: string
) {
  try {
    if (typeof window === "undefined") return;
    const jrnRaw = localStorage.getItem("wenze_journal");
    const jrnParsed = jrnRaw ? JSON.parse(jrnRaw) : [];
    const jrnArr = Array.isArray(jrnParsed) ? jrnParsed : [];
    jrnArr.push({
      id: "jrn_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      action: "ANNONCE_ACTIVITE_OUVERTE",
      acteurWhatsapp: acteurWa,
      detail: `${activiteTitre} • ${titreAnnonce}`,
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem("wenze_journal", JSON.stringify(jrnArr.slice(-500)));

    const actRaw = localStorage.getItem("wenze_journal_activite");
    const actParsed = actRaw ? JSON.parse(actRaw) : [];
    const prevAct = Array.isArray(actParsed) ? actParsed : [];
    const msg = `Annonce ouverte (${activiteTitre}) : "${titreAnnonce}"`;
    const last = prevAct[0];
    if (
      !last ||
      last.message !== msg ||
      Date.now() - Number(last.ts || 0) >= 4000
    ) {
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        role: roleActuel || "client",
        type: "categorie",
        message: msg,
      };
      localStorage.setItem(
        "wenze_journal_activite",
        JSON.stringify([entry, ...prevAct].slice(0, 60))
      );
      window.dispatchEvent(new Event("wenze-update"));
    }
  } catch {}
}

export default function ActivitePage() {
  const params = useParams();
  const rawCatId = String((params?.slug as string) || "").toLowerCase();
  const rawActSlug = String((params?.activite as string) || "").toLowerCase();

  const catId = normalizeCategorie(rawCatId);
  const actSlug =
    (normalizeActivite as any)?.(rawActSlug) ||
    rawActSlug.replace(/[^a-z0-9-]/g, "-");

  const cat: any =
    getCategorieById(catId) ||
    getCategorieById(rawCatId) || {
      id: catId,
      titre: catId || "Catégorie",
      icone: "📦",
      groupe: "commerces-services",
    };

  const act: any = cat
    ? getActiviteById(cat.id, actSlug) ||
      getActiviteById(cat.id, rawActSlug) || {
        id: actSlug,
        titre: actSlug || "Activité",
        icone: "🔧",
      }
    : null;

  const [allAnnonces, setAllAnnonces] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [user, setUser] = useState<any>(null);
  const [cfgPublique, setCfgPublique] = useState<Record<string, any>>({});

  const chargerAnnoncesActivite = useCallback(() => {
    try {
      if (typeof window === "undefined") return;
      const session: any = lireSession();
      let currentUser = session;
      if (!currentUser) {
        try {
          const rawU = localStorage.getItem("wenze_user");
          currentUser = rawU ? JSON.parse(rawU) : null;
        } catch {
          currentUser = null;
        }
      }
      setUser(currentUser);
      setCfgPublique(lireConfigPublique());

      const rawList = localStorage.getItem("wenze_annonces_list") || "[]";
      const parsedList = JSON.parse(rawList);
      const list = Array.isArray(parsedList) ? parsedList : [];

      const allUsersRaw = localStorage.getItem("wenze_all_users") || "[]";
      const allUsersParsed = JSON.parse(allUsersRaw);
      const allUsers = Array.isArray(allUsersParsed) ? allUsersParsed : [];
      const userMap = new Map<string, any>();
      for (const u of allUsers) {
        const wa = cle9(u?.ownerWhatsapp || u?.whatsapp || u?.telephone || "");
        if (wa) userMap.set(wa, u);
      }

      const filtered = list
        .filter((a: any) => isAnnonceVisibleActivite(a))
        .filter((a: any) => {
          const aCat = normalizeCategorie(
            a?.categorieId || a?.categorie || ""
          );
          const aAct = String(
            a?.activiteId || a?.activite || a?.subCategory || ""
          ).toLowerCase();

          if (aCat !== catId && normalizeCategorie(aCat) !== catId) {
            return false;
          }

          if (actSlug && aAct) {
            if (
              aAct !== actSlug &&
              normalizeCategorie(aAct) !== actSlug &&
              !aAct.includes(actSlug) &&
              !actSlug.includes(aAct)
            ) {
              return false;
            }
          }
          return true;
        })
        .filter((a: any) => {
          const wa = cle9(a?.ownerWhatsapp || a?.whatsapp || a?.userId || "");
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
        })
        .map((a: any) => {
          const wa = cle9(a?.ownerWhatsapp || a?.whatsapp || a?.userId || "");
          const u = userMap.get(wa) || {
            ownerWhatsapp: wa,
            createdAt: a?.createdAt,
            id: wa,
          };
          let isPaye = false;
          let palierId = "FREEMIUM";
          let joursRestants = 0;

          try {
            if (typeof checkFreemiumWenze === "function") {
              const ab = checkFreemiumWenze(u, 0);
              isPaye = Boolean(ab?.isPaye);
              palierId = ab?.palierId || (isPaye ? "ACTIF" : "FREEMIUM");
              joursRestants = ab?.joursRestants || 0;
            }
          } catch {}

          const imgs: string[] = Array.isArray(a?.images)
            ? a.images
            : a?.photo
            ? [a.photo]
            : [];
          const safeImages = isPaye
            ? imgs
            : imgs.slice(0, MAX_FREE_IMAGES);

          return {
            ...a,
            _safeImages: safeImages,
            _isPaye: isPaye,
            _palierId: palierId,
            _joursRestants: joursRestants,
          };
        })
        .sort((a: any, b: any) => {
          if (a._isPaye && !b._isPaye) return -1;
          if (!a._isPaye && b._isPaye) return 1;
          return (
            new Date(b?.createdAt || 0).getTime() -
            new Date(a?.createdAt || 0).getTime()
          );
        })
        .slice(0, PLAFOND_ACTIVES);

      setAllAnnonces(filtered);
    } catch {
      setAllAnnonces([]);
    }
  }, [catId, actSlug, rawCatId, rawActSlug]);

  useEffect(() => {
    chargerAnnoncesActivite();
    if (typeof window === "undefined") return;
    const onSync = () => chargerAnnoncesActivite();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    window.addEventListener("wenze_abonnements_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze_annonces_updated", onSync);
      window.removeEventListener("wenze_abonnements_updated", onSync);
    };
  }, [chargerAnnoncesActivite]);

  const monRole = String(user?.role || "client").toLowerCase();
  const jeSuisDG =
    user?.roleAdmin === "dg" ||
    monRole === "dg" ||
    Boolean(user?.dgSessionActive);
  const waActuel = cle9(user?.ownerWhatsapp || user?.whatsapp || "");

  const filteredSearch = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allAnnonces;
    return allAnnonces.filter((a: any) => {
      const titre = String(a?.titre || a?.title || "").toLowerCase();
      const desc = String(a?.description || "").toLowerCase();
      const commune = String(a?.commune || "").toLowerCase();
      const province = String(a?.province || "").toLowerCase();
      const quartier = String(a?.quartier || "").toLowerCase();
      return (
        titre.includes(q) ||
        desc.includes(q) ||
        commune.includes(q) ||
        province.includes(q) ||
        quartier.includes(q)
      );
    });
  }, [allAnnonces, search]);

  return (
    <div className="min-h-screen bg-[#FFFBF0] pb-24 max-w-[430px] mx-auto">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b p-4">
        <div className="flex items-center gap-2.5">
          <Link
            href={`/categorie/${encodeURIComponent(catId)}`}
            className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center font-black shrink-0"
          >
            ←
          </Link>
          <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-xl shrink-0">
            {act?.icone || act?.icon || cat?.icone || cat?.icon || "🔧"}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-[15px] truncate">
              {cfgPublique?.titreActivite ||
                `${act?.titre || actSlug} • ${cat?.titre || catId}`}
            </h1>
            <p className="text-[10px] text-gray-500 truncate">
              {allAnnonces.length}/{PLAFOND_ACTIVES} actives • RDC • 0 %
              commission • Taux {TAUX_CDF} CDF/$
            </p>
          </div>
          <span className="text-[10px] bg-black text-white px-2.5 py-1 rounded-full font-black shrink-0">
            {filteredSearch.length}
          </span>
        </div>

        <div className="flex gap-2 mt-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Rechercher dans ${act?.titre || actSlug} (RDC)...`}
            className="flex-1 border rounded-xl px-4 py-2 text-sm bg-gray-50 focus:ring-2 focus:ring-black outline-none"
          />
          <Link
            href="/publier"
            className="bg-black text-white px-4 py-2 rounded-xl text-xs font-black flex items-center shrink-0"
          >
            + Publier
          </Link>
        </div>

        <div className="mt-2.5 text-[10px] text-white bg-black p-2.5 rounded-xl leading-relaxed">
          <b>0 % commission</b> • Freemium :{" "}
          <b>
            {MAX_FREE_IMAGES} images max / {FREE_DAYS} jours
          </b>{" "}
          puis <b>is_visible = false</b> • Tarif minimum : <b>{usd(1)}</b> (
          {toCDFString(1)})
        </div>

        <div className="flex gap-1.5 mt-2 overflow-x-auto text-[10px] pb-0.5">
          <Link href="/" className="bg-gray-100 px-2.5 py-1 rounded-full">
            Accueil
          </Link>
          <span className="py-1">›</span>
          <Link
            href="/categorie"
            className="bg-gray-100 px-2.5 py-1 rounded-full"
          >
            Catégories
          </Link>
          <span className="py-1">›</span>
          <Link
            href={`/categorie/${encodeURIComponent(catId)}`}
            className="bg-gray-100 px-2.5 py-1 rounded-full"
          >
            {cat?.titre || catId}
          </Link>
          <span className="py-1">›</span>
          <span className="bg-black text-white px-2.5 py-1 rounded-full font-bold">
            {act?.titre || actSlug}
          </span>
        </div>
      </header>

      <div className="p-3 grid grid-cols-2 gap-3">
        {filteredSearch.map((a: any) => {
          const estGros = a?.typeAnnonce === "gros";
          const peutVoirGros =
            estGros && (monRole === "grossiste" || jeSuisDG);
          const montantUSD = peutVoirGros
            ? Number(
                a?.prixGrosUSD ?? a?.prixGros ?? a?.prixUSD ?? a?.prix ?? 0
              )
            : Number(a?.prixUSD ?? a?.prix ?? 0);

          const waShort = cle9(
            a?.ownerWhatsapp || a?.whatsapp || a?.userId || ""
          ).slice(-9);
          const titreAffiche = a?.titre || a?.title || "Annonce";

          return (
            <Link
              key={a.id || a.annonceId}
              href={`/produit/${encodeURIComponent(a.id || a.annonceId)}`}
              onClick={() =>
                tracerAnnonceClicActivite(
                  monRole,
                  waActuel,
                  titreAffiche,
                  act?.titre || actSlug
                )
              }
              className="bg-white rounded-2xl border overflow-hidden hover:shadow-md transition flex flex-col"
            >
              <div className="aspect-square bg-gray-100 relative">
                {a._safeImages?.[0] ? (
                  <img
                    src={a._safeImages[0]}
                    alt={titreAffiche}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400 text-xs">
                    Aucune photo
                  </div>
                )}
                <div className="absolute top-1.5 left-1.5 flex gap-1">
                  <span className="text-[9px] bg-black/75 text-white px-2 py-0.5 rounded-full font-bold">
                    {a._isPaye ? a._palierId : "FREEMIUM"}
                  </span>
                  {a._isPaye && a._joursRestants > 0 ? (
                    <span className="text-[9px] bg-emerald-600 text-white px-1.5 py-0.5 rounded-full font-bold">
                      {a._joursRestants}j
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="font-bold text-xs line-clamp-2">
                    {titreAffiche}
                  </div>
                  <div className="text-xs text-orange-600 font-black mt-1">
                    {montantUSD > 0 ? usd(montantUSD) : "Sur demande"}
                  </div>
                  {montantUSD > 0 ? (
                    <div className="text-[10px] text-gray-500">
                      {toCDFString(montantUSD)}
                    </div>
                  ) : null}
                </div>
                <div className="text-[10px] text-gray-500 mt-1.5 truncate">
                  {formatZoneActivite(a)}
                  {waShort ? ` • 0${waShort}` : ""}
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {filteredSearch.length === 0 ? (
        <div className="text-center py-10 p-4 bg-white mx-3 mt-3 rounded-2xl border border-dashed">
          <div className="text-4xl mb-2">🔍</div>
          <div className="text-sm font-black">
            Aucune annonce dans {act?.titre || actSlug}
          </div>
          <div className="text-[11px] text-gray-500 mt-1 leading-relaxed">
            0 % commission • Freemium {MAX_FREE_IMAGES} images / {FREE_DAYS}{" "}
            jours puis is_visible = false • Max {PLAFOND_ACTIVES} actives.
          </div>
          <Link
            href="/publier"
            className="inline-block mt-4 bg-black text-white px-6 py-2.5 rounded-xl text-xs font-black"
          >
            Publier une annonce
          </Link>
        </div>
      ) : null}
    </div>
  );
}
