"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { lireSession } from "@/lib/connexion";
import {
  FREEMIUM,
  PALIERS,
  OCCASIONNEL,
  TYPES_OCC,
  PAIEMENT_REEL,
  EMPLACEMENTS_FLASH,
  MAX_ANNONCES_ACTIVES,
  verifierAbonnement,
  acheterTicket,
  renouvelerTicket,
  acheterOccasionnel,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  usd,
} from "@/lib/paiement";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
  syncPublicationVersSupabase,
} from "@/lib/supabase";
import { SuccessModal, MesAbonnements, Comparatif } from "./Parts";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

type TypeEspacePro = "detail" | "grossiste" | "prestataire";

function cleanWa(n: any): string {
  return (n || "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");
}

function lireUtilisateurCourant(): any {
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

function estAcheteurSansBoutique(u: any): boolean {
  if (!u) return true;
  const role = String(u.role || u.user_type || "client").trim().toLowerCase();
  const aBoutique = Boolean(
    u.aBoutique ||
      u.boutique_id ||
      u.nomBoutique ||
      u.nomEtablissement ||
      ["vendeur", "grossiste", "prestataire", "boutique"].includes(role)
  );
  return !aBoutique && (role === "client" || role === "acheteur" || role === "");
}

function pousserPaiementVersDgPrive(
  resume: string,
  meta: Record<string, any> = {}
) {
  notifierFluxDG("paiement", resume, {
    statutPaiement: PAIEMENT_REEL ? "paye" : "test_valide",
    ...meta,
  });
}

function notifierUtilisateurPaiement(
  titre: string,
  message: string,
  userObj?: any
) {
  try {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem("wenze_notifications_list") || "[]";
    const parsed = JSON.parse(raw);
    const prev = Array.isArray(parsed) ? parsed : [];
    const notif = {
      id: `notif-pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      read: false,
      type: "paiement_abonnement",
      titre,
      message,
    };
    localStorage.setItem(
      "wenze_notifications_list",
      JSON.stringify([notif, ...prev].slice(0, 120))
    );

    const owner = getOwnerKey(userObj || lireUtilisateurCourant());
    if (owner) {
      const persoKey = `wenze_notifications_perso_${owner}`;
      const prevPerso = JSON.parse(localStorage.getItem(persoKey) || "[]");
      const entryPerso = {
        id: notif.id,
        ownerKey: owner,
        ts: notif.ts,
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        titre,
        message,
        lien: "/abonnement",
        lu: false,
      };
      localStorage.setItem(
        persoKey,
        JSON.stringify([entryPerso, ...(Array.isArray(prevPerso) ? prevPerso : [])].slice(0, 60))
      );

      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre,
            message,
            lien: "/abonnement",
            lu: false,
          })
          .then(() => {});
      }
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-notif"));
  } catch {}
}

function AbonnementContent() {
  const router = useRouter();
  const sp = useSearchParams();
  const annonceId = sp.get("id");
  const mode = sp.get("mode");
  const paramPalier = (
    sp.get("palier") ||
    sp.get("ticket") ||
    ""
  ).toUpperCase();

  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [ab, setAb] = useState<any>(null);
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const [sessionZone, setSessionZone] = useState<string>("RDC");
  const [roleActuel, setRoleActuel] = useState<string>("vendeur");
  const [userCourant, setUserCourant] = useState<any>(null);
  const [palierId, setPalierId] = useState<string>(
    paramPalier in PALIERS ? paramPalier : "STANDARD"
  );
  const [dureeId, setDureeId] = useState<string>("30j");
  const [showCourtes, setShowCourtes] = useState(false);
  const [typeOcc, setTypeOcc] = useState<string>("image");
  const [dureeOcc, setDureeOcc] = useState<string>("7j");
  const [paying, setPaying] = useState(false);
  const [success, setSuccess] = useState<any>(null);
  const [error, setError] = useState("");

  // Création boutique / espace pro directement depuis la page abonnement
  const [nomBoutique, setNomBoutique] = useState("");
  const [typeEspacePro, setTypeEspacePro] = useState<TypeEspacePro>("detail");
  const [infoBoutique, setInfoBoutique] = useState("");

  const refresh = useCallback(() => {
    try {
      setTauxActif(getTauxCDFActif());
      setAb(verifierAbonnement());
      if (typeof window !== "undefined") {
        const s = lireUtilisateurCourant();
        setUserCourant(s);
        if (s) {
          setRoleActuel(String(s.role || "vendeur").toLowerCase());
          const parts = [s.commune, s.province].filter(Boolean);
          setSessionZone(parts.length > 0 ? parts.join(" • ") : "RDC");
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    refresh();
    void (async () => {
      await hydraterDepuisSupabase();
      await chargerConfigTarifsDepuisSupabase();
      refresh();
    })();
    if (typeof window === "undefined") return;
    const onSync = () => refresh();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    window.addEventListener("wenze_abonnements_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
      window.removeEventListener("wenze_abonnements_updated", onSync);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, [refresh]);

  const acheteurPur = estAcheteurSansBoutique(userCourant);
  const isOccasionnel =
    acheteurPur || mode === "occasionnel" || mode === "client";

  const activerBoutiqueDepuisAbonnement = (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof window === "undefined") return;
    const nomClean = nomBoutique.trim();
    if (!nomClean) {
      setInfoBoutique("Indique le nom de ta boutique ou espace pro.");
      return;
    }

    const roleCible =
      typeEspacePro === "grossiste"
        ? "grossiste"
        : typeEspacePro === "prestataire"
        ? "prestataire"
        : "vendeur";
    const typeAnnoncePro =
      typeEspacePro === "grossiste"
        ? "gros"
        : typeEspacePro === "prestataire"
        ? "prestataire"
        : "detail";

    const baseUser = userCourant || lireUtilisateurCourant() || {};
    const waClean = cleanWa(
      baseUser.ownerWhatsapp || baseUser.whatsapp || baseUser.telephone
    );

    const majUser = {
      ...baseUser,
      id: baseUser.id || `pro_${waClean || Date.now()}`,
      nom: baseUser.nom || nomClean,
      nomBoutique: nomClean,
      nomEtablissement: nomClean,
      whatsapp: waClean || baseUser.whatsapp || "",
      ownerWhatsapp: waClean || baseUser.ownerWhatsapp || "",
      role: roleCible,
      user_type: roleCible,
      aBoutique: true,
      estAcheteur: false,
      searchable: true,
      commune: baseUser.commune || "Gombe",
      province: baseUser.province || "Kinshasa",
      pays: baseUser.pays || "RD Congo",
      espaceProCreeLe: new Date().toISOString(),
    };

    try {
      localStorage.setItem("wenze_user", JSON.stringify(majUser));
      const listAnnonces = JSON.parse(
        localStorage.getItem("wenze_annonces_list") || "[]"
      );
      const vitrine = {
        id: `bout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        titre: `${nomClean} — Espace Pro`,
        nom: nomClean,
        vendeur: nomClean,
        nomBoutique: nomClean,
        whatsapp: majUser.whatsapp,
        ownerWhatsapp: majUser.ownerWhatsapp,
        role: roleCible,
        aBoutique: true,
        searchable: true,
        typeAnnonce: typeAnnoncePro,
        typeOffre: typeAnnoncePro,
        prixUSD: 10,
        prix: 10,
        quartier: majUser.quartier || "",
        commune: majUser.commune || "Gombe",
        province: majUser.province || "Kinshasa",
        pays: majUser.pays || "RD Congo",
        is_visible: true,
        is_public: true,
        createdAt: new Date().toISOString(),
      };
      localStorage.setItem(
        "wenze_annonces_list",
        JSON.stringify([vitrine, ...(Array.isArray(listAnnonces) ? listAnnonces : [])])
      );
      void syncPublicationVersSupabase(vitrine);
    } catch {}

    setUserCourant(majUser);
    setRoleActuel(roleCible);
    setNomBoutique("");
    setInfoBoutique(
      `Boutique "${nomClean}" créée : elle est visible pour les autres acheteurs et les abonnements complets sont débloqués.`
    );
    notifierUtilisateurPaiement(
      "🏪 Boutique / Espace Pro visible",
      `Votre espace "${nomClean}" (${roleCible}) est désormais visible aux acheteurs.`,
      majUser
    );
    pousserPaiementVersDgPrive(
      `Boutique créée : ${nomClean} (${roleCible}) — visible aux acheteurs`,
      {
        ownerKey: getOwnerKey(majUser),
        nomBoutique: nomClean,
        role: roleCible,
        searchable: true,
      }
    );
    window.dispatchEvent(new Event("wenze_annonces_updated"));
    window.dispatchEvent(new Event("wenze-update"));
    refresh();
  };

  const palier: any = (PALIERS as any)[palierId] || PALIERS.STANDARD;
  const offre: any =
    palier.durees.find((d: any) => d.id === dureeId) ||
    palier.durees.find((d: any) => d.id === "30j") ||
    palier.durees[0];
  const normales = palier.durees.filter((d: any) => !d.courte);
  const courtes = palier.durees.filter((d: any) => d.courte);
  const offreOcc: any =
    OCCASIONNEL.offres.find(
      (o) => o.type === typeOcc && o.dureeId === dureeOcc
    ) || OCCASIONNEL.offres[0];

  const scheduleSuccessClear = (ms: number) => {
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => setSuccess(null), ms);
  };

  const choisirPalier = (k: string) => {
    setPalierId(k);
    const p: any = (PALIERS as any)[k];
    if (p && !p.durees.some((d: any) => d.id === dureeId)) {
      setDureeId("30j");
    }
  };

  const handlePayPalier = async () => {
    if (paying) return;
    if (acheteurPur) {
      setError(
        "Un acheteur sans boutique ne peut acheter que l'abonnement occasionnel. Créez d'abord votre boutique ci-dessous."
      );
      return;
    }
    setPaying(true);
    setError("");
    await pause(1000);
    const res = acheterTicket(palierId as any, offre.id);
    if (res.success) {
      setSuccess({ type: "palier", ticket: res.ticket });
      refresh();
      const msg = `Abonnement activé : ${palierId} (${offre.jours}j - ${usd(
        offre.prixUSD
      )} / ${toCDFString(offre.prixUSD)})`;
      pousserPaiementVersDgPrive(msg, {
        ownerKey: getOwnerKey(userCourant),
        boutique: userCourant?.nomEtablissement || userCourant?.nom || "",
        palierId,
        jours: offre.jours,
        montantUSD: Number(offre.prixUSD || 0),
        montantCDF: toCDFString(offre.prixUSD),
        zone: sessionZone,
      });
      notifierUtilisateurPaiement("✅ Abonnement WENZE activé", msg, userCourant);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze_abonnements_updated"));
        window.dispatchEvent(new Event("wenze-update"));
      }
      scheduleSuccessClear(3500);
    } else {
      setError(res.error || "Achat impossible");
    }
    setPaying(false);
  };

  const handlePayOcc = async () => {
    if (paying) return;
    setPaying(true);
    setError("");
    await pause(1000);
    const res = acheterOccasionnel(offreOcc.id);
    if (res.success && res.ticket) {
      try {
        if (annonceId && typeof window !== "undefined") {
          const list: any[] = JSON.parse(
            localStorage.getItem("wenze_annonces_list") || "[]"
          );
          const idx = list.findIndex(
            (a: any) => String(a.id) === String(annonceId)
          );
          if (idx >= 0) {
            list[idx].ticketId = res.ticket.ticketId;
            list[idx].occasionnelPaye = true;
            list[idx].boostUntil = res.ticket.expireAt;
            list[idx].is_visible = true;
            list[idx].is_public = true;
            list[idx].statut = "ACTIVE";
            localStorage.setItem(
              "wenze_annonces_list",
              JSON.stringify(list)
            );
            void syncPublicationVersSupabase(list[idx]);
            const occs: any[] = JSON.parse(
              localStorage.getItem("wenze_occasionnel") || "[]"
            );
            const o = occs.findIndex(
              (t: any) => t.ticketId === res.ticket.ticketId
            );
            if (o >= 0) {
              occs[o].imagesUsed = 1;
              occs[o].imagesIds = [annonceId];
              localStorage.setItem(
                "wenze_occasionnel",
                JSON.stringify(occs)
              );
            }
          }
        }
      } catch {}
      setSuccess({ type: "occasionnel", ticket: res.ticket, offre: offreOcc });
      refresh();
      const msg = `Boost flash activé : ${offreOcc.label} (${offreOcc.jours}j - ${usd(
        offreOcc.prixUSD
      )} / ${toCDFString(offreOcc.prixUSD)})`;
      pousserPaiementVersDgPrive(msg, {
        ownerKey: getOwnerKey(userCourant),
        annonceId: annonceId || null,
        offreId: offreOcc.id,
        jours: offreOcc.jours,
        montantUSD: Number(offreOcc.prixUSD || 0),
        montantCDF: toCDFString(offreOcc.prixUSD),
        zone: sessionZone,
      });
      notifierUtilisateurPaiement("⚡ Boost flash activé", msg, userCourant);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze_annonces_updated"));
        window.dispatchEvent(new Event("wenze_abonnements_updated"));
        window.dispatchEvent(new Event("wenze-update"));
      }
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = setTimeout(
        () => router.push(annonceId ? "/produit/" + annonceId : "/acheteur"),
        2500
      );
    } else {
      setError(res.error || "Achat impossible");
    }
    setPaying(false);
  };

  const handleRenouveler = async (t: any) => {
    if (paying) return;
    setPaying(true);
    setError("");
    await pause(1000);
    const res = renouvelerTicket(t.ticketId);
    if (res.success) {
      refresh();
      setSuccess({ type: "renouvel", ticket: res.ticket });
      const msg = `Renouvellement ticket : ${t.palierId || t.ticketId}`;
      pousserPaiementVersDgPrive(msg, {
        ownerKey: getOwnerKey(userCourant),
        ticketId: t.ticketId,
        palierId: t.palierId || null,
        zone: sessionZone,
      });
      notifierUtilisateurPaiement("🔄 Ticket renouvelé", msg, userCourant);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze_abonnements_updated"));
        window.dispatchEvent(new Event("wenze-update"));
      }
      scheduleSuccessClear(2500);
    } else {
      setError(res.error || "Renouvellement impossible");
    }
    setPaying(false);
  };

  const chip = ab?.isCache
    ? "bg-red-100 border-red-300 text-red-800"
    : ab?.isPaye
    ? "bg-green-100 border-green-300 text-green-800"
    : "bg-yellow-100 border-yellow-300";

  const choix = (actif: boolean) =>
    "border-2 rounded-xl p-3 text-center " +
    (actif ? "border-black text-white" : "border-gray-200 bg-white");

  return (
    <div
      className="max-w-[430px] mx-auto min-h-screen pb-24"
      style={{ background: "var(--wenze-bg, #FFFBF0)" }}
    >
      <div
        className="sticky top-0 border-b-2 border-black p-4 z-10"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h1 className="font-black text-[14px]">
          {isOccasionnel ? "Abonnement occasionnel" : "Abonnements"} - 0%
          commission
        </h1>
        <p className="text-[9px] text-gray-600 mt-1">
          {sessionZone} • Taux {tauxActif} CDF/$ • Minimum de paiement 1 $ (
          {toCDFString(1)}) • Achats cumulables
        </p>
        {ab ? (
          <div
            className={
              "mt-2 text-[10px] font-bold px-2 py-1 rounded-full border-2 " +
              chip
            }
          >
            {ab.badge} {ab.message}
            {ab.placesRestantes !== undefined
              ? " - " + ab.placesRestantes + " images libres"
              : ""}
          </div>
        ) : null}
        {!PAIEMENT_REEL ? (
          <p className="mt-2 text-[9px] font-bold bg-orange-100 border border-orange-300 text-orange-800 rounded-lg px-2 py-1">
            Mode test : aucun argent n&apos;est débité pour l&apos;instant.
          </p>
        ) : null}
      </div>

      <SuccessModal success={success} />

      <div className="p-4 space-y-4">
        {error ? (
          <div className="bg-red-50 border-2 border-red-300 text-red-700 rounded-xl p-3 text-[11px] font-bold">
            {error}
          </div>
        ) : null}

        {/* CRÉATION BOUTIQUE / ESPACE PRO (DÉBLOQUE L'ORDINAIRE + VISIBILITÉ ACHETEURS) */}
        <div
          className="border-2 border-black rounded-2xl p-4 space-y-2"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="font-black text-[12px]">
            🏪 Ouvrir un espace pro (boutique)
          </p>
          <p className="text-[9px] text-gray-600">
            {acheteurPur
              ? "Compte acheteur sans boutique : abonnement occasionnel uniquement. Créez votre boutique (vente en détail, grossiste ou prestataire) pour la rendre visible aux acheteurs et accéder aux abonnements ordinaires."
              : `Espace pro actif (${roleActuel}) : visible aux acheteurs.`}
          </p>
          <form onSubmit={activerBoutiqueDepuisAbonnement} className="space-y-2">
            <input
              value={nomBoutique}
              onChange={(e) => setNomBoutique(e.target.value)}
              placeholder="Nom de la boutique / espace pro"
              className="w-full border rounded-xl px-3 py-2 text-[11px] bg-white"
            />
            <div className="flex gap-2">
              <select
                value={typeEspacePro}
                onChange={(e) =>
                  setTypeEspacePro(e.target.value as TypeEspacePro)
                }
                className="flex-1 border rounded-xl px-2.5 py-2 text-[11px] font-bold bg-white"
              >
                <option value="detail">Vente en détail</option>
                <option value="grossiste">Grossiste</option>
                <option value="prestataire">Prestataire de service</option>
              </select>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl font-black text-[11px] text-white bg-orange-500"
              >
                Créer
              </button>
            </div>
          </form>
          {infoBoutique ? (
            <p className="text-[10px] font-bold text-emerald-700">
              {infoBoutique}
            </p>
          ) : null}
        </div>

        {!acheteurPur && ab?.isCache ? (
          <div className="bg-red-50 border-2 border-red-400 rounded-2xl p-4">
            <p className="font-black text-[12px] text-red-800">
              🔒 Boutique masquée (is_visible = false) :{" "}
              {FREEMIUM.dureeJours || 30} jours gratuits expirés
            </p>
            <p className="text-[10px] text-red-700 mt-1">
              Vos annonces sont masquées dans le marché (limite gratuite :{" "}
              {FREEMIUM.maxImages || 3} images max /{" "}
              {FREEMIUM.dureeJours || 30} jours). Achetez un abonnement
              ci-dessous pour réapparaître.
            </p>
          </div>
        ) : null}

        {!acheteurPur ? (
          <MesAbonnements ab={ab} paying={paying} onRenew={handleRenouveler} />
        ) : null}

        {isOccasionnel ? (
          <div
            className="border-2 border-black rounded-2xl p-4"
            style={{ background: "var(--wenze-surface, #FFFFFF)" }}
          >
            <p className="font-black text-[13px]">
              🎟️ Abonnement / Boost occasionnel
            </p>
            <p className="text-[9px] text-gray-600 mt-1">
              Votre annonce passe en haut de l&apos;accueil.{" "}
              {EMPLACEMENTS_FLASH} emplacements en simultané : au-delà,
              rotation équitable.
            </p>

            <p className="font-black text-[10px] mt-3">
              Que voulez-vous mettre en avant ?
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {TYPES_OCC.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTypeOcc(t.id)}
                  className={choix(typeOcc === t.id)}
                  style={
                    typeOcc === t.id
                      ? { background: "var(--wenze-btn, #111111)" }
                      : undefined
                  }
                >
                  <p className="text-[16px]">{t.badge}</p>
                  <p className="font-black text-[9px]">{t.label}</p>
                </button>
              ))}
            </div>

            <p className="font-black text-[10px] mt-3">Durée</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {OCCASIONNEL.offres
                .filter((o) => o.type === typeOcc)
                .map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setDureeOcc(o.dureeId)}
                    className={choix(dureeOcc === o.dureeId)}
                    style={
                      dureeOcc === o.dureeId
                        ? { background: "var(--wenze-btn, #111111)" }
                        : undefined
                    }
                  >
                    <p className="font-black text-[12px]">{o.jours} j</p>
                    <p className="font-black text-[11px]">{usd(o.prixUSD)}</p>
                    <p className="text-[7px] opacity-70">
                      {toCDFString(o.prixUSD)}
                    </p>
                  </button>
                ))}
            </div>

            <button
              type="button"
              onClick={() => void handlePayOcc()}
              disabled={paying}
              className="mt-4 w-full text-white py-4 rounded-full font-black text-[12px] disabled:opacity-50"
              style={{ background: "var(--wenze-btn, #111111)" }}
            >
              {paying
                ? "Paiement..."
                : "Acheter : " +
                  offreOcc.label +
                  " - " +
                  usd(offreOcc.prixUSD) +
                  " / " +
                  toCDFString(offreOcc.prixUSD)}
            </button>
          </div>
        ) : (
          <>
            <div
              className="border-2 border-black rounded-2xl p-4"
              style={{ background: "var(--wenze-surface, #FFFFFF)" }}
            >
              <p className="font-black text-[13px]">Acheter un abonnement</p>
              <p className="text-[9px] text-gray-600 mt-1">
                Chaque achat s&apos;ajoute aux précédents sans les écraser.
                Supprimer une annonce libère son image.
              </p>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {Object.keys(PALIERS).map((k) => {
                  const p: any = (PALIERS as any)[k];
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => choisirPalier(k)}
                      className={choix(palierId === k)}
                      style={
                        palierId === k
                          ? { background: "var(--wenze-btn, #111111)" }
                          : undefined
                      }
                    >
                      <p className="text-[16px]">{p.badge}</p>
                      <p className="font-black text-[10px]">{k}</p>
                      <p className="text-[8px] opacity-80">
                        {p.imagesMin} à {p.imagesMax} images
                      </p>
                      <p className="text-[8px] opacity-80">{p.videos}</p>
                    </button>
                  );
                })}
              </div>

              <p className="font-black text-[10px] mt-3">Durée</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {normales.map((d: any) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDureeId(d.id)}
                    className={
                      choix(offre.id === d.id) +
                      (d.id === "30j" ? " ring-2 ring-green-400" : "")
                    }
                    style={
                      offre.id === d.id
                        ? { background: "var(--wenze-btn, #111111)" }
                        : undefined
                    }
                  >
                    <p className="font-black text-[12px]">{d.jours} j</p>
                    <p className="font-black text-[11px]">{usd(d.prixUSD)}</p>
                    <p className="text-[8px] opacity-70">
                      {toCDFString(d.prixUSD)}
                    </p>
                  </button>
                ))}
              </div>

              {courtes.length > 0 ? (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => setShowCourtes(!showCourtes)}
                    className="text-[10px] underline font-bold"
                  >
                    {showCourtes
                      ? "Masquer les durées courtes"
                      : "Besoin de 1 ou 3 jours seulement ? Cliquez ici"}
                  </button>
                  {showCourtes ? (
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {courtes.map((d: any) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setDureeId(d.id)}
                          className={choix(offre.id === d.id)}
                          style={
                            offre.id === d.id
                              ? { background: "var(--wenze-btn, #111111)" }
                              : undefined
                          }
                        >
                          <p className="font-black text-[12px]">{d.jours} j</p>
                          <p className="font-black text-[11px]">
                            {usd(d.prixUSD)}
                          </p>
                          <p className="text-[7px] opacity-70">
                            {toCDFString(d.prixUSD)}
                          </p>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-3 bg-green-50 border-2 border-green-200 rounded-xl p-3">
                <p className="font-black text-[11px]">
                  {palier.badge} {palier.nom} - {offre.jours} jour
                  {offre.jours > 1 ? "s" : ""}
                </p>
                <p className="text-[9px] mt-1">
                  Jusqu&apos;à {palier.imagesMax} images actives +{" "}
                  {palier.videos}. Renouvelable et cumulable. Maximum{" "}
                  {PLAFOND_ACTIVES} annonces actives. 0 % commission.
                </p>
                <p className="text-[10px] mt-1 font-black">
                  💰 {usd(offre.prixUSD)} / {toCDFString(offre.prixUSD)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handlePayPalier()}
                disabled={paying}
                className="mt-4 w-full text-white py-4 rounded-full font-black text-[12px] disabled:opacity-50"
                style={{ background: "var(--wenze-btn, #111111)" }}
              >
                {paying
                  ? "Achat..."
                  : "Acheter " +
                    palierId +
                    " " +
                    offre.jours +
                    " j - " +
                    usd(offre.prixUSD) +
                    " / " +
                    toCDFString(offre.prixUSD)}
              </button>
              <p className="text-[8px] text-gray-500 text-center mt-2">
                Paiement par Mobile Money (Airtel, Orange, M-Pesa). Activation
                instantanée.
              </p>
            </div>

            <Comparatif />
          </>
        )}

        <div className="text-center space-y-2">
          <Link href="/acheteur" className="block text-[10px] font-bold">
            ← Dashboard Acheteur
          </Link>
          <Link href="/" className="block text-[10px] text-gray-500">
            ← Accueil
          </Link>
          {!acheteurPur && isOccasionnel ? (
            <Link
              href="/abonnement"
              className="block text-[10px] font-bold underline"
            >
              Voir les abonnements boutique →
            </Link>
          ) : !acheteurPur ? (
            <Link
              href="/abonnement?mode=occasionnel"
              className="block text-[10px] font-bold underline"
            >
              Boost flash pour une vente occasionnelle →
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function PageAbonnement() {
  return (
    <Suspense
      fallback={
        <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6 text-[12px]">
          Chargement...
        </div>
      }
    >
      <AbonnementContent />
    </Suspense>
  );
}
