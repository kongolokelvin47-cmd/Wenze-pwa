"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { lireSession } from "@/lib/connexion";
import {
  FREEMIUM,
  PALIERS,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  usd,
} from "@/lib/paiement";
import { supabase, notifierFluxDG } from "@/lib/supabase";

const DAY_MS = 86400000;
const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

function formaterCdfActif(montantUSD: number, taux: number): string {
  const n = Number(montantUSD || 0);
  if (!Number.isFinite(n)) return "0 CDF";
  return `${Math.round(n * taux).toLocaleString("fr-FR")} CDF`;
}

function cleanWa(n: any): string {
  return (n || "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");
}

function getCurrentUser() {
  try {
    if (typeof window === "undefined") return null;
    const s: any = lireSession();
    if (s && typeof s === "object") return s;
    const r = localStorage.getItem("wenze_user");
    return r ? JSON.parse(r) : null;
  } catch {
    return null;
  }
}

function getOwnerKey(u: any): string {
  if (!u) return "";
  const wa = cleanWa(u.ownerWhatsapp || u.whatsapp || u.phone_e164);
  const id = String(u.id || u.uid || u.email || "").trim();
  return wa || id || "";
}

function parseValidDate(iso?: string): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const joursRestants = (iso?: string) => {
  const d = parseValidDate(iso);
  if (!d) return 0;
  return Math.max(0, Math.ceil((d.getTime() - Date.now()) / DAY_MS));
};

const dateFr = (iso?: string) => {
  const d = parseValidDate(iso);
  return d ? d.toLocaleDateString("fr-FR") : "—";
};

function tracerPublicationDepuisTicket(ticket: any) {
  try {
    if (typeof window === "undefined") return;
    const u = getCurrentUser();
    const owner = getOwnerKey(u);
    const msg = `Publication lancée via ticket ${
      ticket?.palierId || ticket?.ticketId || ""
    }`.trim();

    if (owner) {
      const notifKey = `wenze_notifications_perso_${owner}`;
      const raw = localStorage.getItem(notifKey);
      const parsed = raw ? JSON.parse(raw) : [];
      const prevAct = Array.isArray(parsed) ? parsed : [];
      const last = prevAct[0];
      if (
        !last ||
        last.message !== msg ||
        Date.now() - Number(last.ts || 0) >= 4000
      ) {
        const entry = {
          id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ownerKey: owner,
          ts: Date.now(),
          date: new Date().toLocaleString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }),
          titre: "Publication via ticket",
          message: msg,
          lien: "/publier",
          lu: false,
        };
        localStorage.setItem(
          notifKey,
          JSON.stringify([entry, ...prevAct].slice(0, 60))
        );

        if (supabase?.from) {
          void supabase
            .from("notifications_perso")
            .insert({
              owner_key: owner,
              titre: entry.titre,
              message: entry.message,
              lien: entry.lien,
              lu: false,
            })
            .then(() => {});
        }
      }
    }

    notifierFluxDG("paiement", msg, {
      ownerKey: owner || null,
      ticketId: ticket?.ticketId || null,
      palierId: ticket?.palierId || null,
    });
    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

/* ---------- Fenêtre de confirmation d'achat ---------- */
export function SuccessModal({ success }: { success: any }) {
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());

  useEffect(() => {
    const sync = () => setTauxActif(getTauxCDFActif());
    window.addEventListener("wenze-tarifs-update", sync);
    window.addEventListener("wenze-update", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("wenze-tarifs-update", sync);
      window.removeEventListener("wenze-update", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (!success) return null;

  return (
    <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4">
      <div
        className="rounded-[24px] max-w-[340px] w-full p-6 text-center border-2 border-black"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <div className="w-16 h-16 bg-green-500 rounded-full flex items-center justify-center mx-auto text-white text-3xl">
          ✓
        </div>
        <h2 className="font-black text-[14px] mt-3">
          {success.type === "renouvel" ? "Renouvelé !" : "Achat enregistré !"}
        </h2>
        <div
          className="border-2 rounded-xl p-3 mt-3 text-left text-[11px]"
          style={{ background: "var(--wenze-bg, #FFFBF0)" }}
        >
          {success.type === "palier" && success.ticket ? (
            <>
              <p className="font-black">
                {(PALIERS as any)[success.ticket.palierId]?.badge}{" "}
                {success.ticket.palierId} - {success.ticket.imagesMax} images
                sur {success.ticket.jours}j
              </p>
              <p className="text-green-700 font-bold mt-1">
                {usd(success.ticket.prixUSD)} /{" "}
                {formaterCdfActif(success.ticket.prixUSD, tauxActif)}
              </p>
              <p className="text-[9px] text-gray-500 mt-1">
                S&apos;ajoute à vos achats actifs. Expire le{" "}
                {dateFr(success.ticket.expireAt)}. Couverture RDC • 0 %
                commission.
              </p>
            </>
          ) : null}

          {success.type === "occasionnel" && success.ticket ? (
            <>
              <p className="font-black">
                {success.offre?.badge} {success.offre?.label}
              </p>
              <p className="text-green-700 font-bold mt-1">
                {usd(success.ticket.prixUSD)} /{" "}
                {formaterCdfActif(success.ticket.prixUSD, tauxActif)} - boost actif
                jusqu&apos;au {dateFr(success.ticket.expireAt)}
              </p>
            </>
          ) : null}

          {success.type === "renouvel" && success.ticket ? (
            <>
              <p className="font-black">
                ♻️ {success.ticket.palierId} prolongé de {success.ticket.jours}j
              </p>
              <p className="text-green-700 font-bold mt-1">
                Expire le {dateFr(success.ticket.expireAt)}
              </p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ---------- Abonnements et boosts actifs de la boutique ---------- */
export function MesAbonnements({
  ab,
  paying,
  onRenew,
}: {
  ab: any;
  paying: boolean;
  onRenew: (t: any) => void;
}) {
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());

  useEffect(() => {
    const sync = () => setTauxActif(getTauxCDFActif());
    window.addEventListener("wenze-tarifs-update", sync);
    window.addEventListener("wenze-update", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("wenze-tarifs-update", sync);
      window.removeEventListener("wenze-update", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return (
    <>
      {ab?.ticketsActifs?.length > 0 ? (
        <div
          className="border-2 border-black rounded-2xl p-4"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="font-black text-[12px]">
            🎫 Mes abonnements actifs ({ab.ticketsActifs.length})
          </p>
          <p className="text-[9px] text-gray-600 mt-1">
            Chaque achat a son propre quota et sa propre échéance. Les quotas
            s&apos;additionnent (max {PLAFOND_ACTIVES} annonces actives • 0 %
            commission).
          </p>
          <div className="mt-3 space-y-2">
            {ab.ticketsActifs.map((t: any) => {
              const used = Number(t.imagesUsed || 0);
              const max = Number(t.imagesMax || 0);
              const pct = max > 0 ? Math.min(100, (used / max) * 100) : 0;

              return (
                <div key={t.ticketId} className="border-2 rounded-xl p-3">
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex-1">
                      <p className="font-black text-[11px]">
                        {(PALIERS as any)[t.palierId]?.badge} {t.palierId} -{" "}
                        {used}/{max} images
                      </p>
                      <p className="text-[9px] text-gray-600">
                        Expire le {dateFr(t.expireAt)} -{" "}
                        {joursRestants(t.expireAt)}j restants
                      </p>
                      <div className="mt-1 w-full bg-gray-200 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: pct + "%",
                            background: "var(--wenze-btn, #111111)",
                          }}
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => onRenew(t)}
                        disabled={paying}
                        className="text-white px-3 py-1.5 rounded-full text-[9px] font-black disabled:opacity-50 text-center"
                        style={{ background: "var(--wenze-btn, #111111)" }}
                      >
                        ♻️ {usd(t.prixUSD)} (
                        {formaterCdfActif(t.prixUSD, tauxActif)})
                      </button>
                      <Link
                        href={"/publier?ticket=" + encodeURIComponent(t.ticketId)}
                        onClick={() => tracerPublicationDepuisTicket(t)}
                        className="bg-green-600 text-white px-3 py-1.5 rounded-full text-[9px] font-black text-center"
                      >
                        📤 Publier
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {ab?.ticketsOccasionnel?.length > 0 ? (
        <div className="bg-purple-50 border-2 border-purple-300 rounded-2xl p-3">
          <p className="font-black text-[11px]">
            🎟️ Boosts actifs ({ab.ticketsOccasionnel.length})
          </p>
          <div className="mt-2 space-y-1">
            {ab.ticketsOccasionnel.map((t: any) => (
              <div
                key={t.ticketId}
                className="text-[9px] border rounded-lg p-2 bg-white flex justify-between"
              >
                <span>{t.offreId || t.ticketId}</span>
                <span>{joursRestants(t.expireAt)}j restants</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

/* ---------- Comparatif des abonnements ---------- */
export function Comparatif() {
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const maxFreeImages = Number(FREEMIUM?.maxImages || 3);
  const freeDays = Number(FREEMIUM?.dureeJours || 30);

  useEffect(() => {
    const sync = () => setTauxActif(getTauxCDFActif());
    window.addEventListener("wenze-tarifs-update", sync);
    window.addEventListener("wenze-update", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("wenze-tarifs-update", sync);
      window.removeEventListener("wenze-update", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return (
    <div
      className="border-2 rounded-2xl p-4"
      style={{ background: "var(--wenze-surface, #FFFFFF)" }}
    >
      <p className="font-black text-[11px]">
        Comparatif (0 % commission • max {PLAFOND_ACTIVES} actives)
      </p>
      <div className="mt-3 space-y-2 text-[10px]">
        <div className="grid grid-cols-4 gap-2 font-black border-b pb-2">
          <span>Palier</span>
          <span>Images</span>
          <span>Vidéo</span>
          <span>30 jours</span>
        </div>
        {Object.keys(PALIERS).map((k) => {
          const p: any = (PALIERS as any)[k];
          return (
            <div key={k} className="grid grid-cols-4 gap-2 items-center">
              <span>
                {p.badge} {k}
              </span>
              <span>
                {p.imagesMin}-{p.imagesMax}
              </span>
              <span>{p.videoDuree}</span>
              <span className="font-black leading-tight">
                {usd(p.prixUSD)}
                <span className="block text-[8px] font-normal text-gray-600">
                  {formaterCdfActif(p.prixUSD, tauxActif)}
                </span>
              </span>
            </div>
          );
        })}
        <div className="grid grid-cols-4 gap-2 text-gray-500 pt-1 border-t">
          <span>🆓 Gratuit</span>
          <span>{maxFreeImages} max</span>
          <span>0</span>
          <span>
            0 $ ({freeDays}j → masqué)
          </span>
        </div>
      </div>
    </div>
  );
}
