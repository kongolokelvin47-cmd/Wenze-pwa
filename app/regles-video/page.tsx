"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  TAUX_CDF,
  FREEMIUM,
  PALIERS,
  MAX_ANNONCES_ACTIVES,
  toCDFString,
  usd,
} from "@/lib/paiement";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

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

function tracerRegleVideoActivite(
  roleActuel: string,
  acteurWa: string,
  message: string
) {
  try {
    if (typeof window === "undefined") return;
    const jrnRaw = localStorage.getItem("wenze_journal");
    const jrnParsed = jrnRaw ? JSON.parse(jrnRaw) : [];
    const jrnArr = Array.isArray(jrnParsed) ? jrnParsed : [];
    jrnArr.push({
      id: "jrn_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      action: "REGLE_VIDEO_ACTION",
      acteurWhatsapp: acteurWa,
      detail: message,
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem("wenze_journal", JSON.stringify(jrnArr.slice(-500)));

    const actRaw = localStorage.getItem("wenze_journal_activite");
    const actParsed = actRaw ? JSON.parse(actRaw) : [];
    const prevAct = Array.isArray(actParsed) ? actParsed : [];
    const last = prevAct[0];
    if (
      !last ||
      last.message !== message ||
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
        type: "video",
        message,
      };
      localStorage.setItem(
        "wenze_journal_activite",
        JSON.stringify([entry, ...prevAct].slice(0, 60))
      );
      window.dispatchEvent(new Event("wenze-update"));
    }
  } catch {}
}

export default function ReglesVideo() {
  const palierIds = Object.keys(PALIERS);
  const [moi, setMoi] = useState<any>(null);
  const [cfgPublique, setCfgPublique] = useState<Record<string, any>>({});

  const synchroniser = useCallback(() => {
    if (typeof window === "undefined") return;
    setCfgPublique(lireConfigPublique());
    const session: any = lireSession();
    if (session) {
      setMoi(session);
      return;
    }
    try {
      const raw = localStorage.getItem("wenze_user");
      setMoi(raw ? JSON.parse(raw) : null);
    } catch {
      setMoi(null);
    }
  }, []);

  useEffect(() => {
    synchroniser();
    const roleActuel = String(moi?.role || "client").toLowerCase();
    const waActuel = cle9(moi?.ownerWhatsapp || moi?.whatsapp || "");
    tracerRegleVideoActivite(
      roleActuel,
      waActuel,
      "Consultation des règles WENZE Vidéo"
    );

    if (typeof window === "undefined") return;
    const onSync = () => synchroniser();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze_abonnements_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze_abonnements_updated", onSync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [synchroniser]);

  const roleActuel = String(moi?.role || "client").toLowerCase();
  const waActuel = cle9(moi?.ownerWhatsapp || moi?.whatsapp || "");
  const zoneLabel =
    [moi?.commune, moi?.province].filter(Boolean).join(" • ") || "RDC";

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-24">
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b">
        <div className="flex items-center gap-3">
          <Link
            href="/video"
            className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
          >
            ←
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-[16px] truncate">
              {cfgPublique?.titreReglesVideo || "Règles WENZE Vidéo 🎬"}
            </h1>
            <p className="text-[10px] text-gray-500 truncate">
              {zoneLabel} • 0% commission • Taux {TAUX_CDF} CDF/$
            </p>
          </div>
        </div>
      </header>

      <div className="p-4 space-y-4">
        <section className="bg-red-50 p-4 rounded-2xl border-2 border-red-200">
          <h2 className="font-black text-red-700 text-[13px]">
            ❌ Interdit : suppression et bannissement
          </h2>
          <ul className="list-disc ml-5 mt-2 text-[11px] space-y-1.5">
            <li>
              <b>Nudité, sexe, danse provocante.</b> On vend des produits, pas
              du buzz.
            </li>
            <li>
              <b>Armes, drogue, objets dangereux, maraboutage.</b>
            </li>
            <li>
              <b>Arnaque :</b> « Gagnez 1000 $ vite », faux billets, faux
              produits (faux iPhone), fausse monnaie.
            </li>
            <li>
              <b>Haine, tribalisme, politique, insultes.</b> La RDC est
              diverse : le respect est obligatoire.
            </li>
            <li>
              <b>Vidéo volée à un autre vendeur.</b> Le vol entraîne un
              bannissement.
            </li>
            <li>
              <b>Musique protégée à fort volume.</b> Parlez, montrez le produit.
            </li>
          </ul>
        </section>

        <section className="bg-white border rounded-2xl p-4 shadow-sm">
          <h2 className="font-black text-[13px]">
            🎬 Quota de vidéo selon votre abonnement
          </h2>
          <p className="text-[10px] text-gray-500 mt-1">
            Le compte gratuit publie des images uniquement. La vidéo est
            réservée aux abonnements payants.
          </p>
          <div className="mt-3 grid gap-2">
            <div className="border-2 border-dashed rounded-xl p-3 flex justify-between items-center">
              <div>
                <p className="font-bold text-[11px]">
                  🆓 Gratuit - {FREEMIUM.maxImages} images à vie
                </p>
                <p className="text-[10px] text-gray-500">
                  Visibles {FREEMIUM.dureeJours} jours, puis boutique masquée
                </p>
              </div>
              <span className="text-[10px] bg-gray-100 px-2 py-1 rounded-full font-bold">
                0 vidéo
              </span>
            </div>
            {palierIds.map((k) => {
              const p: any = (PALIERS as any)[k];
              const minimum = Math.min(
                ...p.durees.map((d: any) => d.prixUSD)
              );
              return (
                <div
                  key={k}
                  className="border rounded-xl p-3 flex justify-between items-center"
                >
                  <div>
                    <p className="font-bold text-[11px]">
                      {p.badge} {k} - dès {usd(minimum)}
                    </p>
                    <p className="text-[10px] text-gray-500">
                      {p.imagesMin} à {p.imagesMax} images • abonnement 30
                      jours : {usd(p.prixUSD)} ({toCDFString(p.prixUSD)})
                    </p>
                  </div>
                  <span className="text-[10px] px-2.5 py-1 rounded-full font-bold bg-black text-white">
                    {p.videos}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="text-[9px] text-gray-400 mt-3">
            Les achats sont cumulables et chaque achat garde son quota. Maximum{" "}
            {PLAFOND_ACTIVES} annonces actives. Supprimer une annonce libère sa
            place. La durée de la vidéo est vérifiée à l&apos;envoi.
          </p>
        </section>

        <section className="bg-black text-white rounded-2xl p-4">
          <h2 className="font-black text-[12px]">
            💰 Pourquoi la vidéo demande un abonnement ?
          </h2>
          <p className="text-[11px] mt-2 opacity-90 leading-relaxed">
            WENZE prend <b>0% de commission</b> sur vos ventes WhatsApp. Nous
            gagnons uniquement quand vous achetez de la visibilité. Une vidéo
            pèse beaucoup plus qu&apos;une image et coûte plus cher à stocker :
            elle est donc réservée aux abonnés. Le compte gratuit reste léger,
            avec des images compressées.
          </p>
        </section>

        <section className="bg-white border rounded-2xl p-4">
          <h2 className="font-black text-[12px]">
            ✅ Réussir une vidéo qui vend
          </h2>
          <ul className="mt-2 space-y-2 text-[11px]">
            <li className="flex gap-2">
              <span className="font-bold">1.</span>
              <span>
                <b>Montrez le produit, 15 secondes si possible.</b> Lumière du
                jour, sans filtre. Annoncez le prix ({toCDFString(1)} pour 1
                $) et votre commune ou quartier.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="font-bold">2.</span>
              <span>
                <b>Pas de musique forte.</b> Votre voix compte plus : le client
                veut entendre l&apos;état et l&apos;origine du produit.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="font-bold">3.</span>
              <span>
                <b>1 produit = 1 vidéo.</b> Ne mélangez pas cinq produits dans la
                même vidéo.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="font-bold">4.</span>
              <span>
                <b>Produit vendu ?</b> Supprimez l&apos;annonce : la place est
                libérée tout de suite pour un nouveau produit.
              </span>
            </li>
          </ul>
        </section>

        <section className="bg-yellow-50 border-2 border-yellow-300 rounded-2xl p-4">
          <h2 className="font-black text-[12px] text-yellow-800">
            ⚠️ Règle légale
          </h2>
          <p className="text-[10px] mt-2 text-yellow-900 leading-relaxed">
            WENZE est une plateforme de mise en relation main à main. Elle ne
            perçoit aucune commission et ne touche jamais l&apos;argent de vos
            ventes. Chaque vendeur est responsable de ses annonces et de ses
            vidéos. Les contenus interdits sont supprimés et les comptes
            concernés peuvent être bannis.
          </p>
        </section>

        <div className="flex gap-2">
          <Link
            href="/abonnement"
            onClick={() =>
              tracerRegleVideoActivite(
                roleActuel,
                waActuel,
                "Navigation vers /abonnement depuis Règles Vidéo"
              )
            }
            className="flex-1 bg-black text-white rounded-full py-3.5 text-center font-black text-[12px]"
          >
            🚀 Voir les abonnements
          </Link>
          <Link
            href="/video"
            onClick={() =>
              tracerRegleVideoActivite(
                roleActuel,
                waActuel,
                "Navigation vers /video depuis Règles Vidéo"
              )
            }
            className="flex-1 bg-white border-2 border-black rounded-full py-3.5 text-center font-bold text-[12px]"
          >
            Voir WENZE Vidéo
          </Link>
        </div>
      </div>
    </div>
  );
        }
