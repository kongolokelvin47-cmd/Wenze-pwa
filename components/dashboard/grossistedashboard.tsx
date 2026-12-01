"use client";

import { useEffect, useState, useCallback } from "react";
import { lireSession } from "@/lib/connexion";
import { getTauxCDFActif, toCDF } from "@/lib/paiement";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";

interface GrossisteStats {
  totalVendeurs: number;
  caToday: number;
  caMois: number;
  commandesAttente: number;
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

function tracerActiviteGrossiste(user: any, message: string) {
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
      role: String(user?.role || "grossiste").toLowerCase(),
      type: "navigation",
      message,
    };

    window.localStorage.setItem(key, JSON.stringify([entry, ...list].slice(0, 60)));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

function extraireTotalFc(commande: any, tauxActif: number): number {
  const brut = Number(commande?.total ?? commande?.montantCDF ?? 0);
  if (Number.isFinite(brut) && brut > 0) return brut;
  const usdVal = Number(commande?.totalUSD ?? commande?.montantUSD ?? 0);
  return Number.isFinite(usdVal) && usdVal > 0 ? toCDF(usdVal, tauxActif) : 0;
}

export default function GrossisteDashboard() {
  const [stats, setStats] = useState<GrossisteStats>({
    totalVendeurs: 0,
    caToday: 0,
    caMois: 0,
    commandesAttente: 0,
  });
  const [topVendeurs, setTopVendeurs] = useState<any[]>([]);
  const [commandes, setCommandes] = useState<any[]>([]);
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const [grossisteId, setGrossisteId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");

  const loadData = useCallback(async () => {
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

    setGrossisteId(activeId || activeWa);

    try {
      await hydraterDepuisSupabase();

      const now = new Date();
      const todayIso = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      ).toISOString();
      const monthIso = new Date(
        now.getFullYear(),
        now.getMonth(),
        1
      ).toISOString();

      let caTodayData: any[] = [];
      let caMoisData: any[] = [];
      let vendeursData: any[] = [];
      let attentesData: any[] = [];
      let topData: any[] = [];
      let lastCmdsData: any[] = [];

      if (activeId && supabase?.from) {
        const [resToday, resMois, resVend, resAtt, resTop, resLast] =
          await Promise.all([
            supabase
              .from("commandes")
              .select("total, totalUSD, created_at")
              .eq("grossiste_id", activeId)
              .gte("created_at", todayIso),
            supabase
              .from("commandes")
              .select("total, totalUSD, created_at")
              .eq("grossiste_id", activeId)
              .gte("created_at", monthIso),
            supabase
              .from("commandes")
              .select("vendeur_id")
              .eq("grossiste_id", activeId),
            supabase
              .from("commandes")
              .select("id")
              .eq("grossiste_id", activeId)
              .eq("statut", "en_attente"),
            supabase
              .from("commandes")
              .select(
                `
                total,
                totalUSD,
                vendeur_id,
                vendeur:profiles!commandes_vendeur_id_fkey(nom, boutique_nom, avatar_url, telephone)
              `
              )
              .eq("grossiste_id", activeId)
              .order("created_at", { ascending: false })
              .limit(50),
            supabase
              .from("commandes")
              .select(
                `*, vendeur:profiles!commandes_vendeur_id_fkey(nom, boutique_nom)`
              )
              .eq("grossiste_id", activeId)
              .order("created_at", { ascending: false })
              .limit(10),
          ]);

        caTodayData = resToday.data || [];
        caMoisData = resMois.data || [];
        vendeursData = resVend.data || [];
        attentesData = resAtt.data || [];
        topData = resTop.data || [];
        lastCmdsData = resLast.data || [];
      }

      if (caMoisData.length === 0 && lastCmdsData.length === 0 && typeof window !== "undefined") {
        const rawCmds = window.localStorage.getItem("wenze_commandes_b2b");
        const parsedCmds = rawCmds ? JSON.parse(rawCmds) : [];
        if (Array.isArray(parsedCmds) && parsedCmds.length > 0) {
          const ownCmds = parsedCmds.filter((c: any) => {
            const cGrossisteId = String(c.grossiste_id || c.grossisteId || "").trim();
            const cGrossisteWa = cleanWa(c.grossisteWhatsapp || c.grossisteWa);
            return (
              (activeId && cGrossisteId === activeId) ||
              (activeWa && cGrossisteWa === activeWa)
            );
          });

          const todayTs = new Date(todayIso).getTime();
          const monthTs = new Date(monthIso).getTime();

          caTodayData = ownCmds.filter(
            (c: any) => new Date(c.created_at || c.createdAt || 0).getTime() >= todayTs
          );
          caMoisData = ownCmds.filter(
            (c: any) => new Date(c.created_at || c.createdAt || 0).getTime() >= monthTs
          );
          vendeursData = ownCmds.map((c: any) => ({
            vendeur_id: c.vendeur_id || c.vendeurId || c.vendeurWhatsapp,
          }));
          attentesData = ownCmds.filter((c: any) => c.statut === "en_attente");
          topData = ownCmds.slice(0, 50);
          lastCmdsData = ownCmds.slice(0, 10);
        }
      }

      const uniqueVendeurs = new Set(
        vendeursData.map((c: any) => c.vendeur_id).filter(Boolean)
      ).size;

      const caTodaySum = caTodayData.reduce(
        (sum: number, c: any) => sum + extraireTotalFc(c, currentTaux),
        0
      );
      const caMoisSum = caMoisData.reduce(
        (sum: number, c: any) => sum + extraireTotalFc(c, currentTaux),
        0
      );

      setStats({
        caToday: caTodaySum,
        caMois: caMoisSum,
        totalVendeurs: uniqueVendeurs,
        commandesAttente: attentesData.length,
      });

      const grouped: Record<string, any> = {};
      topData.forEach((c: any) => {
        const vendeurObj = c.vendeur || {
          nom: c.vendeurNom || "Vendeur",
          boutique_nom: c.vendeurBoutique || "",
          telephone: c.vendeurTelephone || "",
        };
        const groupKey = String(
          c.vendeur_id || vendeurObj?.nom || vendeurObj?.telephone || ""
        );
        if (!groupKey) return;
        if (!grouped[groupKey]) {
          grouped[groupKey] = {
            ...vendeurObj,
            totalAchats: 0,
            nbCommandes: 0,
          };
        }
        grouped[groupKey].totalAchats += extraireTotalFc(c, currentTaux);
        grouped[groupKey].nbCommandes += 1;
      });

      setTopVendeurs(
        Object.values(grouped)
          .sort((a: any, b: any) => b.totalAchats - a.totalAchats)
          .slice(0, 5)
      );
      setCommandes(lastCmdsData);

      tracerActiviteGrossiste(
        localUser || authUser,
        `Consultation Dashboard Grossiste (CA mois : ${caMoisSum.toLocaleString("fr-FR")} FC)`
      );
      notifierFluxDG(
        "boutique",
        `Dashboard Grossiste synchronisé (${activeId || activeWa}) — CA mois : ${caMoisSum.toLocaleString("fr-FR")} FC`,
        {
          grossisteId: activeId || activeWa,
          totalVendeurs: uniqueVendeurs,
          commandesAttente: attentesData.length,
        }
      );
    } catch {
      setError("Synchronisation partielle des données B2B.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    if (typeof window === "undefined") return;
    const onSync = () => {
      void loadData();
    };
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
    };
  }, [loadData]);

  if (loading) {
    return (
      <div
        className="p-6 min-h-screen"
        style={{ background: "var(--wenze-bg, #F9FAFB)" }}
      >
        Chargement dashboard Grossiste...
      </div>
    );
  }

  const caTodayUsd = (stats.caToday / (tauxActif || 2300)).toFixed(2);
  const caMoisUsd = (stats.caMois / (tauxActif || 2300)).toFixed(2);

  return (
    <div
      className="p-4 space-y-6 min-h-screen"
      style={{ background: "var(--wenze-bg, #F9FAFB)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Dashboard Grossiste</h1>
          <p className="text-xs text-gray-500">
            Taux actif : 1 $ = {tauxActif.toLocaleString("fr-FR")} FC • 0 % commission B2B
            {grossisteId ? ` • ID ${grossisteId.slice(0, 8)}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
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

      {/* CARDS CHIFFRES */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div
          className="p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-gray-500 text-sm">CA Aujourd&apos;hui</p>
          <p className="text-xl font-bold">
            {stats.caToday.toLocaleString("fr-FR")} FC
          </p>
          <p className="text-xs text-gray-400">~ {caTodayUsd} $</p>
        </div>
        <div
          className="p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-gray-500 text-sm">CA Ce Mois</p>
          <p className="text-xl font-bold">
            {stats.caMois.toLocaleString("fr-FR")} FC
          </p>
          <p className="text-xs text-gray-400">~ {caMoisUsd} $</p>
        </div>
        <div
          className="text-white p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-btn, #111111)" }}
        >
          <p className="text-gray-300 text-sm">Mes Vendeurs</p>
          <p className="text-xl font-bold">{stats.totalVendeurs}</p>
        </div>
        <div className="bg-orange-500 text-white p-4 rounded-2xl shadow">
          <p className="text-orange-100 text-sm">En attente</p>
          <p className="text-xl font-bold">{stats.commandesAttente}</p>
        </div>
      </div>

      {/* TOP VENDEURS */}
      <div
        className="p-4 rounded-2xl shadow"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h2 className="font-bold mb-3">
          Top Vendeurs fidèles (qui t&apos;achètent le plus)
        </h2>
        {topVendeurs.length === 0 ? (
          <p className="text-sm text-gray-500">
            Aucune commande B2B enregistrée pour le moment.
          </p>
        ) : (
          topVendeurs.map((v, i) => {
            const waNum = cleanWa(v.telephone);
            return (
              <div
                key={i}
                className="flex justify-between items-center py-3 border-b last:border-0"
              >
                <div>
                  <p className="font-semibold">{v.boutique_nom || v.nom}</p>
                  <p className="text-sm text-gray-500">
                    {v.nbCommandes} commandes
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold">
                    {Number(v.totalAchats || 0).toLocaleString("fr-FR")} FC
                  </p>
                  {waNum ? (
                    <a
                      href={`https://wa.me/${waNum}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block mt-1 text-xs bg-green-500 text-white px-2 py-1 rounded"
                    >
                      WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* DERNIÈRES COMMANDES B2B */}
      <div
        className="p-4 rounded-2xl shadow"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h2 className="font-bold mb-3">Dernières commandes B2B</h2>
        {commandes.length === 0 ? (
          <p className="text-sm text-gray-500">Aucune commande récente.</p>
        ) : (
          commandes.map((c: any) => (
            <div
              key={c.id}
              className="flex justify-between items-center py-2 border-b last:border-0"
            >
              <span>
                {c.vendeur?.boutique_nom || c.vendeurNom || "Vendeur"} -{" "}
                {c.produit_nom || c.produitNom || "Produit"}
              </span>
              <span
                className={`px-2 py-1 rounded text-xs font-semibold ${
                  c.statut === "en_attente"
                    ? "bg-yellow-100 text-yellow-800"
                    : "bg-green-100 text-green-800"
                }`}
              >
                {c.statut}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
