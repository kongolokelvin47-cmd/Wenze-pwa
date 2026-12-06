"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { lireSession } from "@/lib/connexion";
import {
  PALIERS,
  OCCASIONNEL,
  TYPES_OCC,
  EMPLACEMENTS_FLASH,
  verifierAbonnement,
  acheterTicket,
  renouvelerTicket,
  acheterOccasionnel,
  toCDFString,
  usd,
} from "@/lib/paiement";
import {
  CATEGORIES_BOUTIQUES,
  normalizeTypeCompte,
  normalizeCategorieBoutique,
  isBoutiquePublique,
  type CategorieBoutiqueId,
} from "@/lib/categories";
import { syncPublicationVersSupabase } from "@/lib/supabase";
import { SuccessModal, MesAbonnements, Comparatif } from "./Parts";

export const dynamic = "force-dynamic";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function cleanWa(n: any): string {
  return (n || "")
    .toString()
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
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

  const [nomBoutique, setNomBoutique] = useState("");
  const [categorieBoutique, setCategorieBoutique] =
    useState<CategorieBoutiqueId>("vente-detail");
  const [infoBoutique, setInfoBoutique] = useState("");

  const refresh = useCallback(() => {
    try {
      setAb(verifierAbonnement());
      if (typeof window !== "undefined") {
        setUserCourant(lireUtilisateurCourant());
      }
    } catch {}
  }, []);

  useEffect(() => {
    refresh();
    if (typeof window === "undefined") return;
    const onSync = () => refresh();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze_abonnements_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze_abonnements_updated", onSync);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, [refresh]);

  const typeCompteActuel = normalizeTypeCompte(
    userCourant?.typeCompte || userCourant?.type_compte || userCourant?.role
  );
  const aBoutiqueActive = Boolean(
    userCourant && isBoutiquePublique(userCourant)
  );
  const acheteurSansBoutique =
    !aBoutiqueActive && (!userCourant || typeCompteActuel === "acheteur");
  const isOccasionnel =
    acheteurSansBoutique || mode === "occasionnel" || mode === "client";

  const activerBoutiqueDepuisAbonnement = (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof window === "undefined") return;
    const nomClean = nomBoutique.trim();
    if (!nomClean) {
      setInfoBoutique("Indiquez le nom de la boutique.");
      return;
    }

    const catNorm = normalizeCategorieBoutique(categorieBoutique);
    const typeCompteCible =
      catNorm === "vente-gros"
        ? "grossiste"
        : catNorm === "prestataire-service"
        ? "prestataire"
        : "detail";
    const roleCible =
      typeCompteCible === "detail" ? "vendeur" : typeCompteCible;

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
      typeCompte: typeCompteCible,
      type_compte: typeCompteCible,
      categorieBoutique: catNorm,
      role: roleCible,
      aBoutique: true,
      searchable: true,
      commune: baseUser.commune || "Gombe",
      province: baseUser.province || "Kinshasa",
      pays: baseUser.pays || "RD Congo",
    };

    try {
      localStorage.setItem("wenze_user", JSON.stringify(majUser));
      const rawList = localStorage.getItem("wenze_annonces_list") || "[]";
      const listAnnonces = JSON.parse(rawList);
      const vitrine = {
        id: `bout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        titre: `${nomClean}`,
        nom: nomClean,
        vendeur: nomClean,
        nomBoutique: nomClean,
        whatsapp: majUser.whatsapp,
        ownerWhatsapp: majUser.ownerWhatsapp,
        typeCompte: typeCompteCible,
        categorieBoutique: catNorm,
        role: roleCible,
        aBoutique: true,
        searchable: true,
        typeAnnonce:
          catNorm === "vente-gros"
            ? "gros"
            : catNorm === "prestataire-service"
            ? "prestataire"
            : "detail",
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
      const nextAnnonces = [
        vitrine,
        ...(Array.isArray(listAnnonces) ? listAnnonces : []),
      ].slice(0, 200);
      localStorage.setItem(
        "wenze_annonces_list",
        JSON.stringify(nextAnnonces)
      );
      void syncPublicationVersSupabase(vitrine);
    } catch {}

    setUserCourant(majUser);
    setNomBoutique("");
    setInfoBoutique(`Boutique "${nomClean}" activée.`);
    window.dispatchEvent(new Event("wenze_annonces_updated"));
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
    if (acheteurSansBoutique) {
      setError(
        "Créez d'abord une boutique ou utilisez l'abonnement occasionnel."
      );
      return;
    }
    setPaying(true);
    setError("");
    await pause(800);
    const res = acheterTicket(palierId as any, offre.id);
    if (res.success) {
      setSuccess({ type: "palier", ticket: res.ticket });
      refresh();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze_abonnements_updated"));
      }
      scheduleSuccessClear(3000);
    } else {
      setError(res.error || "Achat impossible");
    }
    setPaying(false);
  };

  const handlePayOcc = async () => {
    if (paying) return;
    setPaying(true);
    setError("");
    await pause(800);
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
              JSON.stringify(list.slice(0, 200))
            );
            void syncPublicationVersSupabase(list[idx]);
          }
        }
      } catch {}
      setSuccess({ type: "occasionnel", ticket: res.ticket, offre: offreOcc });
      refresh();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze_annonces_updated"));
        window.dispatchEvent(new Event("wenze_abonnements_updated"));
      }
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = setTimeout(
        () => router.push(annonceId ? "/produit/" + annonceId : "/profil"),
        2200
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
    await pause(800);
    const res = renouvelerTicket(t.ticketId);
    if (res.success) {
      refresh();
      setSuccess({ type: "renouvel", ticket: res.ticket });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze_abonnements_updated"));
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
          {isOccasionnel ? "Abonnement occasionnel" : "Abonnements"}
        </h1>
        {ab ? (
          <div
            className={
              "mt-2 text-[10px] font-bold px-2.5 py-1 rounded-full border-2 " +
              chip
            }
          >
            {ab.badge} {ab.message}
            {ab.placesRestantes !== undefined
              ? " • " + ab.placesRestantes + " place(s)"
              : ""}
          </div>
        ) : null}
      </div>

      <SuccessModal success={success} />

      <div className="p-4 space-y-4">
        {error ? (
          <div className="bg-red-50 border-2 border-red-300 text-red-700 rounded-xl p-3 text-[11px] font-bold">
            {error}
          </div>
        ) : null}

        <div
          className="border-2 border-black rounded-2xl p-4 space-y-2"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="font-black text-[12px]">Ouvrir une boutique</p>
          <form onSubmit={activerBoutiqueDepuisAbonnement} className="space-y-2">
            <input
              value={nomBoutique}
              onChange={(e) => setNomBoutique(e.target.value)}
              placeholder="Nom de la boutique"
              className="w-full border rounded-xl px-3 py-2 text-[11px] bg-white"
            />
            <div className="flex gap-2">
              <select
                value={categorieBoutique}
                onChange={(e) =>
                  setCategorieBoutique(
                    e.target.value as CategorieBoutiqueId
                  )
                }
                className="flex-1 border rounded-xl px-2.5 py-2 text-[11px] font-bold bg-white"
              >
                {CATEGORIES_BOUTIQUES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl font-black text-[11px] text-white bg-black"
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

        {!acheteurSansBoutique ? (
          <MesAbonnements ab={ab} paying={paying} onRenew={handleRenouveler} />
        ) : null}

        {isOccasionnel ? (
          <div
            className="border-2 border-black rounded-2xl p-4"
            style={{ background: "var(--wenze-surface, #FFFFFF)" }}
          >
            <p className="font-black text-[13px]">Abonnement occasionnel</p>
            <p className="text-[9px] text-gray-600 mt-1">
              {EMPLACEMENTS_FLASH} emplacements en simultané.
            </p>

            <div className="mt-3 grid grid-cols-3 gap-2">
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

            <div className="mt-3 grid grid-cols-3 gap-2">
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
                : offreOcc.label +
                  " • " +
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
              <p className="font-black text-[13px]">Choisir un abonnement</p>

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
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {normales.map((d: any) => (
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
                    {showCourtes ? "Masquer 1 ou 3 jours" : "1 ou 3 jours"}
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
                  {palier.badge} {palier.nom} • {offre.jours} j
                </p>
                <p className="text-[9px] mt-1">
                  Jusqu&apos;à {palier.imagesMax} images • {usd(offre.prixUSD)}{" "}
                  / {toCDFString(offre.prixUSD)}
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
                  : `${palierId} ${offre.jours} j • ${usd(
                      offre.prixUSD
                    )} / ${toCDFString(offre.prixUSD)}`}
              </button>
            </div>

            <Comparatif />
          </>
        )}

        <div className="text-center space-y-2">
          <Link href="/profil" className="block text-[10px] font-bold">
            ← Profil
          </Link>
          <Link href="/" className="block text-[10px] text-gray-500">
            ← Accueil
          </Link>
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
