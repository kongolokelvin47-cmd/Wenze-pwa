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
  hydraterDepuisSupabase,
  notifierFluxDG,
  syncPublicationVersSupabase,
} from "@/lib/supabase";
import { SuccessModal, MesAbonnements, Comparatif } from "./Parts";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

function tracerAbonnementActivite(
  roleActuel: string,
  message: string,
  userObj?: any
) {
  try {
    if (typeof window === "undefined") return;
    const u = userObj || lireUtilisateurCourant();
    const owner = getOwnerKey(u);
    if (!owner) return;

    const key = `wenze_journal_personnel_${owner}`;
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    const prevAct = Array.isArray(parsed) ? parsed : [];
    const last = prevAct[0];
    if (
      !last ||
      last.message !== message ||
      Date.now() - Number(last.ts || 0) >= 4000
    ) {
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
        role: roleActuel || "vendeur",
        type: "abonnement",
        message,
      };
      localStorage.setItem(
        key,
        JSON.stringify([entry, ...prevAct].slice(0, 60))
      );
      window.dispatchEvent(new Event("wenze-update"));
    }
  } catch {}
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

function notifierUtilisateurPaiement(titre: string, message: string) {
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
  const isOccasionnel = mode === "occasionnel" || mode === "client";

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
      tracerAbonnementActivite(roleActuel, msg, userCourant);
      pousserPaiementVersDgPrive(msg, {
        ownerKey: getOwnerKey(userCourant),
        boutique: userCourant?.nomEtablissement || userCourant?.nom || "",
        palierId,
        jours: offre.jours,
        montantUSD: Number(offre.prixUSD || 0),
        montantCDF: toCDFString(offre.prixUSD),
        zone: sessionZone,
      });
      notifierUtilisateurPaiement("✅ Abonnement WENZE activé", msg);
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
      tracerAbonnementActivite(roleActuel, msg, userCourant);
      pousserPaiementVersDgPrive(msg, {
        ownerKey: getOwnerKey(userCourant),
        annonceId: annonceId || null,
        offreId: offreOcc.id,
        jours: offreOcc.jours,
        montantUSD: Number(offreOcc.prixUSD || 0),
        montantCDF: toCDFString(offreOcc.prixUSD),
        zone: sessionZone,
      });
      notifierUtilisateurPaiement("⚡ Boost flash activé", msg);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze_annonces_updated"));
        window.dispatchEvent(new Event("wenze_abonnements_updated"));
        window.dispatchEvent(new Event("wenze-update"));
      }
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = setTimeout(
        () => router.push(annonceId ? "/produit/" + annonceId : "/"),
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
      tracerAbonnementActivite(roleActuel, msg, userCourant);
      pousserPaiementVersDgPrive(msg, {
        ownerKey: getOwnerKey(userCourant),
        ticketId: t.ticketId,
        palierId: t.palierId || null,
        zone: sessionZone,
      });
      notifierUtilisateurPaiement("🔄 Ticket renouvelé", msg);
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
          {isOccasionnel ? "Boost flash" : "Abonnements"} - 0% commission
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

        {ab?.isCache ? (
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

        <MesAbonnements ab={ab} paying={paying} onRenew={handleRenouveler} />

        {isOccasionnel ? (
          <div
            className="border-2 border-black rounded-2xl p-4"
            style={{ background: "var(--wenze-surface, #FFFFFF)" }}
          >
            <p className="font-black text-[13px]">
              🎟️ Boost flash (vente occasionnelle)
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
          <Link href="/" className="block text-[10px] text-gray-500">
            ← Accueil
          </Link>
          {isOccasionnel ? (
            <Link
              href="/abonnement"
              className="block text-[10px] font-bold underline"
            >
              Voir les abonnements boutique →
            </Link>
          ) : (
            <Link
              href="/abonnement?mode=occasionnel"
              className="block text-[10px] font-bold underline"
            >
              Boost flash pour une vente occasionnelle →
            </Link>
          )}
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
