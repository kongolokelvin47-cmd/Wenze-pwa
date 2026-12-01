"use client";

import { useEffect, useState, useCallback } from "react";
import { lireSession } from "@/lib/connexion";
import { getTauxCDFActif } from "@/lib/paiement";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";

interface PrestataireStats {
  demandes: number;
  note: number;
  termines: number;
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

function tracerActivitePrestataire(user: any, message: string) {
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
      role: String(user?.role || "prestataire").toLowerCase(),
      type: "navigation",
      message,
    };

    window.localStorage.setItem(key, JSON.stringify([entry, ...list].slice(0, 60)));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function PrestataireDashboard() {
  const [stats, setStats] = useState<PrestataireStats>({
    demandes: 0,
    note: 0,
    termines: 0,
  });
  const [demandes, setDemandes] = useState<any[]>([]);
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const [prestataireId, setPrestataireId] = useState<string>("");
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

    setPrestataireId(activeId || activeWa);

    try {
      await hydraterDepuisSupabase();

      let demandesAttente: any[] = [];
      let demandesTerminees: any[] = [];
      let avisList: any[] = [];

      if (activeId && supabase?.from) {
        const [resAttente, resTerminees, resAvis] = await Promise.all([
          supabase
            .from("demandes")
            .select("*")
            .eq("prestataire_id", activeId)
            .eq("statut", "en_attente")
            .order("created_at", { ascending: false }),
          supabase
            .from("demandes")
            .select("id")
            .eq("prestataire_id", activeId)
            .in("statut", ["termine", "terminee"]),
          supabase
            .from("avis")
            .select("note")
            .eq("prestataire_id", activeId),
        ]);

        demandesAttente = resAttente.data || [];
        demandesTerminees = resTerminees.data || [];
        avisList = resAvis.data || [];
      }

      if (
        demandesAttente.length === 0 &&
        demandesTerminees.length === 0 &&
        typeof window !== "undefined"
      ) {
        const rawDemandes = window.localStorage.getItem("wenze_demandes_services");
        const parsedDemandes = rawDemandes ? JSON.parse(rawDemandes) : [];
        if (Array.isArray(parsedDemandes) && parsedDemandes.length > 0) {
          const ownDemandes = parsedDemandes.filter((item: any) => {
            const pid = String(item.prestataire_id || item.prestataireId || "").trim();
            const pwa = cleanWa(item.prestataireWhatsapp || item.prestataireWa);
            return (
              (activeId && pid === activeId) ||
              (activeWa && pwa === activeWa)
            );
          });
          demandesAttente = ownDemandes.filter(
            (item: any) => item.statut === "en_attente"
          );
          demandesTerminees = ownDemandes.filter((item: any) =>
            ["termine", "terminee"].includes(String(item.statut || "").toLowerCase())
          );
        }

        const rawAvis = window.localStorage.getItem("wenze_avis_services");
        const parsedAvis = rawAvis ? JSON.parse(rawAvis) : [];
        if (Array.isArray(parsedAvis) && parsedAvis.length > 0) {
          avisList = parsedAvis.filter((a: any) => {
            const pid = String(a.prestataire_id || a.prestataireId || "").trim();
            const pwa = cleanWa(a.prestataireWhatsapp || a.prestataireWa);
            return (
              (activeId && pid === activeId) ||
              (activeWa && pwa === activeWa)
            );
          });
        }
      }

      const moyenne = avisList.length
        ? avisList.reduce((s: number, c: any) => s + Number(c.note || 0), 0) /
          avisList.length
        : 0;

      const nextStats = {
        demandes: demandesAttente.length,
        note: Number(moyenne.toFixed(1)),
        termines: demandesTerminees.length,
      };

      setStats(nextStats);
      setDemandes(demandesAttente);

      tracerActivitePrestataire(
        localUser || authUser,
        `Consultation Dashboard Prestataire (${nextStats.demandes} en attente, ${nextStats.termines} terminés)`
      );
      notifierFluxDG(
        "boutique",
        `Dashboard Prestataire synchronisé (${activeId || activeWa}) — ${nextStats.demandes} demande(s), note ${nextStats.note}/5`,
        {
          prestataireId: activeId || activeWa,
          ...nextStats,
        }
      );
    } catch {
      setError("Synchronisation partielle des demandes de service.");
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
        Chargement dashboard Prestataire...
      </div>
    );
  }

  return (
    <div
      className="p-4 space-y-4 min-h-screen"
      style={{ background: "var(--wenze-bg, #F9FAFB)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Dashboard Prestataire</h1>
          <p className="text-xs text-gray-500">
            Taux actif : 1 $ = {tauxActif.toLocaleString("fr-FR")} FC • 0 % commission
            {prestataireId ? ` • ID ${prestataireId.slice(0, 8)}` : ""}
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

      <div className="grid grid-cols-3 gap-3">
        <div
          className="p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-xs text-gray-500">Demandes</p>
          <p className="font-bold text-lg">{stats.demandes}</p>
        </div>
        <div
          className="text-white p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-btn, #111111)" }}
        >
          <p className="text-xs text-gray-300">Note</p>
          <p className="font-bold text-lg">{stats.note} ★</p>
        </div>
        <div
          className="p-4 rounded-2xl shadow"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-xs text-gray-500">Terminés</p>
          <p className="font-bold text-lg">{stats.termines}</p>
        </div>
      </div>

      <div
        className="p-4 rounded-2xl shadow"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h2 className="font-bold mb-2">Demandes en attente</h2>
        {demandes.length === 0 ? (
          <p className="text-sm text-gray-500">
            Aucune demande de prestation en attente.
          </p>
        ) : (
          demandes.map((x: any) => {
            const waClient = cleanWa(x.client_telephone || x.clientWhatsapp);
            return (
              <div
                key={x.id}
                className="py-2.5 border-b last:border-0 flex items-center justify-between gap-2"
              >
                <div>
                  <span className="font-medium text-sm">
                    {x.service || x.titre || "Prestation"} -{" "}
                    {x.client_nom || x.clientNom || "Client"}
                  </span>
                  {x.budget ? (
                    <p className="text-xs text-gray-500">
                      Budget : {Number(x.budget).toLocaleString("fr-FR")} FC
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {waClient ? (
                    <a
                      href={`https://wa.me/${waClient}`}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-green-500 text-white px-2 py-1 rounded text-xs font-semibold"
                    >
                      WhatsApp
                    </a>
                  ) : null}
                  <span className="bg-yellow-100 text-yellow-800 px-2 py-1 rounded text-xs font-semibold">
                    {x.statut}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
