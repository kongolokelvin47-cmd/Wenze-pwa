"use client";

import { useEffect, useState, useCallback } from "react";
import { lireSession } from "@/lib/connexion";
import { getTauxCDFActif, toCDF } from "@/lib/paiement";
import {
  supabase,
  TABLES,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";

interface VendeurStats {
  ventesToday: number;
  commandes: number;
  produits: number;
}

function cleanWa(n: unknown): string {
  return (n ?? "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");
}

function lireSessionLocale(): any {
  try {
    if (typeof window === "undefined") return null;
    const s: any = lireSession();
    if (s && typeof s === "object") return s;
    const raw = window.localStorage.getItem("wenze_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getOwnerKey(user: any): string {
  if (!user) return "";
  const wa = cleanWa(user.ownerWhatsapp || user.whatsapp || user.phone_e164);
  const id = String(user.id || user.uid || user.email || "").trim();
  return wa || id || "";
}

function tracerActiviteVendeur(user: any, message: string) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(user);
    if (!owner) return;

    const key = `wenze_journal_personnel_${owner}`;
    const raw = window.localStorage.getItem(key);
    const prev = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(prev) ? prev : [];
    const last = list[0];

    if (
      last &&
      last.message === message &&
      Date.now() - Number(last.ts || 0) < 4000
    ) {
      return;
    }

    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ownerKey: owner,
      ts: Date.now(),
      date: new Date().toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
      role: String(user?.role || "vendeur").toLowerCase(),
      type: "navigation",
      message,
    };

    window.localStorage.setItem(key, JSON.stringify([entry, ...list].slice(0, 60)));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

function extraireMontantFc(item: any, tauxActif: number): number {
  const brut = Number(item?.total ?? item?.montantCDF ?? 0);
  if (Number.isFinite(brut) && brut > 0) return brut;
  const usdVal = Number(item?.totalUSD ?? item?.montantUSD ?? item?.prix ?? 0);
  return Number.isFinite(usdVal) && usdVal > 0 ? toCDF(usdVal, tauxActif) : 0;
}

export default function VendeurDashboard() {
  const [stats, setStats] = useState<VendeurStats>({
    ventesToday: 0,
    commandes: 0,
    produits: 0,
  });
  const [stockFaible, setStockFaible] = useState<any[]>([]);
  const [grossistes, setGrossistes] = useState<any[]>([]);
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const [vendeurId, setVendeurId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");

  const load = useCallback(async () => {
    setError("");
    const currentTaux = getTauxCDFActif();
    setTauxActif(currentTaux);

    const localUser = lireSessionLocale();
    let authUser: any = null;

    try {
      const { data } = await supabase.auth.getUser();
      authUser = data?.user || null;
    } catch {}

    const activeId = String(
      authUser?.id || localUser?.id || localUser?.uid || ""
    ).trim();
    const activeWa = cleanWa(
      localUser?.ownerWhatsapp || localUser?.whatsapp || localUser?.telephone || ""
    );

    if (!activeId && !activeWa) {
      setLoading(false);
      return;
    }

    setVendeurId(activeId || activeWa);

    try {
      await hydraterDepuisSupabase();

      const now = new Date();
      const todayIso = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      ).toISOString();

      let ventesData: any[] = [];
      let faibleData: any[] = [];
      let grosData: any[] = [];
      let totalProduitsCount = 0;
      let domaineVendeur = String(localUser?.domaine || localUser?.categorieId || "").trim();

      if (activeId && supabase?.from) {
        const [resVentes, resFaible, resMe, resCount] = await Promise.all([
          supabase
            .from("commandes")
            .select("total, totalUSD, created_at")
            .eq("vendeur_id", activeId)
            .gte("created_at", todayIso),
          supabase
            .from(TABLES.annonces)
            .select("id, nom, titre, stock, prix, prixUSD")
            .eq("vendeur_id", activeId)
            .lt("stock", 5)
            .order("stock", { ascending: true })
            .limit(10),
          supabase
            .from("profiles")
            .select("domaine")
            .eq("id", activeId)
            .maybeSingle(),
          supabase
            .from(TABLES.annonces)
            .select("id", { count: "exact" })
            .eq("vendeur_id", activeId),
        ]);

        ventesData = resVentes.data || [];
        faibleData = resFaible.data || [];
        if (resMe.data?.domaine) {
          domaineVendeur = String(resMe.data.domaine).trim();
        }
        totalProduitsCount = resCount.count ?? resCount.data?.length ?? 0;

        let grosQuery = supabase
          .from("profiles")
          .select("id, nom, boutique_nom, domaine, telephone")
          .eq("user_type", "grossiste")
          .limit(6);

        if (domaineVendeur) {
          grosQuery = grosQuery.ilike("domaine", `%${domaineVendeur}%`);
        }

        const resGros = await grosQuery;
        grosData = resGros.data || [];
      }

      if (
        faibleData.length === 0 &&
        totalProduitsCount === 0 &&
        typeof window !== "undefined"
      ) {
        const rawAnnonces = window.localStorage.getItem("wenze_annonces_list");
        const parsedAnnonces = rawAnnonces ? JSON.parse(rawAnnonces) : [];
        if (Array.isArray(parsedAnnonces) && parsedAnnonces.length > 0) {
          const ownAnnonces = parsedAnnonces.filter((item: any) => {
            const vid = String(item.vendeur_id || item.vendeurId || "").trim();
            const owa = cleanWa(item.ownerWhatsapp || item.whatsapp);
            return (
              (activeId && vid === activeId) ||
              (activeWa && owa === activeWa)
            );
          });
          totalProduitsCount = ownAnnonces.length;
          faibleData = ownAnnonces
            .filter((item: any) => Number(item.stock ?? 1) < 5)
            .sort((a: any, b: any) => Number(a.stock ?? 0) - Number(b.stock ?? 0))
            .slice(0, 10);
        }
      }

      if (ventesData.length === 0 && typeof window !== "undefined") {
        const rawCmds = window.localStorage.getItem("wenze_commandes_b2b");
        const parsedCmds = rawCmds ? JSON.parse(rawCmds) : [];
        if (Array.isArray(parsedCmds) && parsedCmds.length > 0) {
          const todayTs = new Date(todayIso).getTime();
          ventesData = parsedCmds.filter((c: any) => {
            const vid = String(c.vendeur_id || c.vendeurId || "").trim();
            const vwa = cleanWa(c.vendeurWhatsapp || c.vendeurWa);
            const matchesOwner =
              (activeId && vid === activeId) ||
              (activeWa && vwa === activeWa);
            const ts = new Date(c.created_at || c.createdAt || 0).getTime();
            return matchesOwner && ts >= todayTs;
          });
        }
      }

      if (grosData.length === 0 && typeof window !== "undefined") {
        const rawUsers = window.localStorage.getItem("wenze_all_users");
        const parsedUsers = rawUsers ? JSON.parse(rawUsers) : [];
        if (Array.isArray(parsedUsers) && parsedUsers.length > 0) {
          const domLower = domaineVendeur.toLowerCase();
          grosData = parsedUsers
            .filter((u: any) => {
              const roleStr = String(u.role || u.user_type || "").toLowerCase();
              if (roleStr !== "grossiste") return false;
              if (!domLower) return true;
              const uDom = String(u.domaine || u.categorieId || "").toLowerCase();
              return uDom.includes(domLower);
            })
            .slice(0, 6);
        }
      }

      const ventesTodaySum = ventesData.reduce(
        (sum: number, c: any) => sum + extraireMontantFc(c, currentTaux),
        0
      );

      const nextStats = {
        ventesToday: ventesTodaySum,
        commandes: ventesData.length,
        produits: totalProduitsCount,
      };

      setStats(nextStats);
      setStockFaible(faibleData);
      setGrossistes(grosData);

      tracerActiviteVendeur(
        localUser || authUser,
        `Consultation Dashboard Vendeur (${nextStats.produits} produits, ${faibleData.length} stock faible)`
      );
      notifierFluxDG(
        "boutique",
        `Dashboard Vendeur synchronisé (${activeId || activeWa}) — ${nextStats.produits} produit(s), ${faibleData.length} alerte(s) stock`,
        {
          vendeurId: activeId || activeWa,
          ...nextStats,
          stockFaibleCount: faibleData.length,
        }
      );
    } catch {
      setError("Synchronisation partielle des données détail.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (typeof window === "undefined") return;
    const onSync = () => {
      void load();
    };
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
    };
  }, [load]);

  if (loading) {
    return (
      <div
        className="p-6 min-h-screen"
        style={{ background: "var(--wenze-bg, #F9FAFB)" }}
      >
        Chargement...
      </div>
    );
  }

  const ventesTodayUsd = (stats.ventesToday / (tauxActif || 2300)).toFixed(2);

  return (
    <div
      className="p-4 space-y-6 min-h-screen"
      style={{ background: "var(--wenze-bg, #F9FAFB)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Dashboard Vendeur</h1>
          <p className="text-xs text-gray-500">
            Vente au détail • Taux actif : 1 $ = {tauxActif.toLocaleString("fr-FR")} FC • 0 % commission
            {vendeurId ? ` • ID ${vendeurId.slice(0, 8)}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="text-xs font-semibold text-white px-3 py-2 rounded-xl"
          style={{ background: "var(--wenze-btn, #111111)" }}
        >
          Actualiser
        </button>
      </div>

      {error ? (
        <div className="bg-amber-50 border border-amber-300 text-amber-800 rounded-xl p-3 text-xs font-semibold">
          {error}
        </div>
      ) : null}

      {/* STATS */}
      <div className="grid grid-cols-3 gap-3">
        <div
          className="p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-xs text-gray-500">Ventes aujourd&apos;hui</p>
          <p className="font-bold text-lg">
            {stats.ventesToday.toLocaleString("fr-FR")} FC
          </p>
          <p className="text-xs text-gray-400">~ {ventesTodayUsd} $</p>
        </div>
        <div
          className="p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-xs text-gray-500">Commandes</p>
          <p className="font-bold text-lg">{stats.commandes}</p>
        </div>
        <div
          className="text-white p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-btn, #111111)" }}
        >
          <p className="text-xs text-gray-300">Produits</p>
          <p className="font-bold text-lg">{stats.produits}</p>
        </div>
      </div>

      {/* ALERTE STOCK FAIBLE - CRITIQUE */}
      <div className="bg-red-50 border border-red-200 p-4 rounded-2xl">
        <h2 className="font-bold text-red-700 mb-2">
          ⚠️ Stock faible - À recommander
        </h2>
        {stockFaible.length === 0 ? (
          <p className="text-sm text-green-600">Tout ton stock est OK 👍</p>
        ) : (
          stockFaible.map((p: any) => (
            <div
              key={p.id}
              className="flex justify-between items-center py-2 border-b border-red-100 last:border-0"
            >
              <span className="font-medium">
                {p.nom || p.titre || "Produit"} -{" "}
                <b>{Number(p.stock ?? 0)} restant</b>
              </span>
              <span className="text-xs bg-red-500 text-white px-2 py-1 rounded">
                Re-stock
              </span>
            </div>
          ))
        )}
      </div>

      {/* GROSSISTES DANS TON DOMAINE - INNOVATION WENZE */}
      <div
        className="p-4 rounded-2xl shadow"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h2 className="font-bold mb-3">
          Grossistes pour ton domaine - Commande B2B
        </h2>
        <p className="text-xs text-gray-500 mb-3">
          Tu vendras moins cher si tu achètes chez eux
        </p>
        {grossistes.length === 0 ? (
          <p className="text-sm text-gray-500">
            Aucun grossiste trouvé pour ce domaine pour le moment.
          </p>
        ) : (
          grossistes.map((g: any) => {
            const waGros = cleanWa(g.telephone || g.whatsapp || g.ownerWhatsapp);
            return (
              <div
                key={g.id}
                className="flex justify-between items-center py-3 border-b last:border-0"
              >
                <div>
                  <p className="font-semibold">
                    {g.boutique_nom || g.nomEtablissement || g.nom}
                  </p>
                  <p className="text-xs text-gray-500">{g.domaine}</p>
                </div>
                {waGros ? (
                  <a
                    href={`https://wa.me/${waGros}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs bg-green-500 text-white px-3 py-2 rounded-full font-semibold"
                  >
                    Commander
                  </a>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          window.location.href = "/publier";
        }}
        className="w-full text-white p-4 rounded-2xl font-bold"
        style={{ background: "var(--wenze-btn, #111111)" }}
      >
        + Ajouter un produit
      </button>
    </div>
  );
}
