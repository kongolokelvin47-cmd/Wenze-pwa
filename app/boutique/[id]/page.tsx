"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { lireSession, cle9, niveauDe } from "@/lib/connexion";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";
import {
  isCompteCache,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  usd,
  TAUX_CDF,
  MAX_ANNONCES_ACTIVES,
} from "@/lib/paiement";
import {
  normalizeTypeCompte,
  getTypeCompteMeta,
  getCategorieById,
  normalizeCategorie,
} from "@/lib/categories";
import { waLink, fmtUSD, APP_NAME } from "../../HomeParts";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

function lireListe(cle: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const v = JSON.parse(localStorage.getItem(cle) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function getOwnerKey(u: any): string {
  if (!u) return "";
  const wa = String(
    u?.ownerWhatsapp || u?.whatsapp || u?.phone_e164 || u?.telephone || ""
  )
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
  const id = String(u?.id || u?.uid || u?.email || "").trim();
  return wa || id || "";
}

function estAcheteurSansBoutique(u: any): boolean {
  if (!u || typeof u !== "object") return false;
  const typeCompte = normalizeTypeCompte(
    u?.typeCompte ||
      u?.type_compte ||
      u?.role ||
      u?.activiteSlug ||
      u?.activite
  );
  const aEspacePro = Boolean(
    u?.aBoutique ||
      u?.boutique_id ||
      u?.nomBoutique ||
      u?.nomEtablissement ||
      typeCompte === "detail" ||
      typeCompte === "grossiste" ||
      typeCompte === "prestataire"
  );
  if (aEspacePro) return false;
  return (
    typeCompte === "acheteur" ||
    u?.estAcheteur === true ||
    u?.searchable === false
  );
}

function estOffreGros(a: any): boolean {
  const t = String(
    a?.typeAnnonce ||
      a?.typeOffre ||
      a?.type_annonce ||
      a?.typeCompte ||
      a?.role ||
      ""
  )
    .trim()
    .toLowerCase();
  return t === "gros" || t.includes("grossiste") || t.includes("b2b");
}

function isAnnonceVisible(a: any): boolean {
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
  if (a.isFreemium || a.plan === "GRATUIT" || a.palier === "GRATUIT") {
    const baseTime = new Date(
      a.createdAt || a.created_at || a.updatedAt || 0
    ).getTime();
    if (baseTime > 0) {
      const ageJours = (Date.now() - baseTime) / (1000 * 60 * 60 * 24);
      const maxJours = Number(a.dureeJours || 30);
      if (ageJours > maxJours) return false;
    }
  }
  return true;
}

function temps(a: any): number {
  return new Date(a.createdAt || a.created_at || 0).getTime() || 0;
}

function formatZoneBoutique(item: any): string {
  const parts = [
    item?.commune || "Kinshasa",
    item?.quartier ? `Q/ ${item.quartier}` : "",
    item?.avenue ? `Av. ${item.avenue}` : "",
    item?.province && item.province !== "Kinshasa" ? item.province : "",
  ].filter(Boolean);
  return parts.join(" • ");
}

function pousserNotificationPerso(
  userObj: any,
  titre: string,
  message: string,
  lien: string
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(userObj);
    if (!owner) return;

    const notifKey = `wenze_notifications_perso_${owner}`;
    const prev = lireListe(notifKey);
    const last = prev[0];
    if (
      last &&
      last.message === message &&
      Date.now() - Number(last.ts || 0) < 4000
    ) {
      return;
    }

    const entry = {
      id: `notif_btq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ownerKey: owner,
      ts: Date.now(),
      date: new Date().toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
      titre,
      message,
      lien,
      lu: false,
    };

    localStorage.setItem(
      notifKey,
      JSON.stringify([entry, ...prev].slice(0, 60))
    );

    if (supabase?.from) {
      void supabase
        .from("notifications_perso")
        .insert({
          owner_key: owner,
          titre,
          message,
          lien,
          lu: false,
        })
        .then(() => {});
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function BoutiquePage() {
  const router = useRouter();
  const params = useParams();
  const id =
    params && (params as any).id
      ? decodeURIComponent(String((params as any).id))
      : "";

  const [etat, setEtat] = useState<
    "chargement" | "introuvable" | "masquee" | "gros-restreint" | "ok"
  >("chargement");
  const [boutique, setBoutique] = useState<any>(null);
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [proprietaire, setProprietaire] = useState(false);
  const [moi, setMoi] = useState<any>(null);
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || TAUX_CDF || 2300)
  );

  const chargerBoutique = useCallback(() => {
    setTauxActif(Number(getTauxCDFActif() || TAUX_CDF || 2300));
    const cle = cle9(id);
    const comptes = [
      ...lireListe("wenze_all_users"),
      ...lireListe("wenze_dg_boutiques"),
    ];
    const compte =
      comptes.find(
        (u: any) =>
          String(u?.id) === id ||
          (cle && cle9(u?.ownerWhatsapp || u?.whatsapp || u?.telephone) === cle)
      ) || null;

    const toutesAnnonces = lireListe("wenze_annonces_list");
    const liste = toutesAnnonces
      .filter(
        (a: any) =>
          cle &&
          cle9(a.ownerWhatsapp || a.whatsapp || a.userId) === cle &&
          isAnnonceVisible(a)
      )
      .sort((a: any, b: any) => temps(b) - temps(a))
      .slice(0, PLAFOND_ACTIVES);

    if ((!compte || estAcheteurSansBoutique(compte)) && liste.length === 0) {
      setEtat("introuvable");
      return;
    }

    const session: any =
      lireSession() ||
      (() => {
        try {
          const r = localStorage.getItem("wenze_user");
          return r ? JSON.parse(r) : null;
        } catch {
          return null;
        }
      })();
    setMoi(session);

    const estMoi =
      !!session &&
      cle9(session.ownerWhatsapp || session.whatsapp || session.telephone) ===
        cle;
    setProprietaire(estMoi);

    const base = compte || {
      ownerWhatsapp: liste[0]?.ownerWhatsapp || liste[0]?.whatsapp,
      nomEtablissement:
        liste[0]?.boutiqueName || liste[0]?.nomBoutique || liste[0]?.ownerName,
      typeCompte: normalizeTypeCompte(
        liste[0]?.typeCompte || liste[0]?.typeAnnonce || liste[0]?.categorieId
      ),
      categorieId: liste[0]?.categorieId,
      province: liste[0]?.province,
      commune: liste[0]?.commune,
      quartier: liste[0]?.quartier,
      avenue: liste[0]?.avenue,
    };

    const typeBoutique = normalizeTypeCompte(
      base?.typeCompte ||
        base?.type_compte ||
        base?.role ||
        base?.activiteSlug ||
        base?.activite ||
        liste[0]?.typeAnnonce
    );

    const monType = normalizeTypeCompte(
      session?.typeCompte || session?.type_compte || session?.role
    );
    const monRole = String(session?.role || "client").toLowerCase();
    const jeSuisDG =
      session?.roleAdmin === "dg" ||
      monRole === "dg" ||
      Boolean(session?.dgSessionActive);
    const peutVoirGros =
      jeSuisDG ||
      estMoi ||
      monRole === "grossiste" ||
      monType === "grossiste";

    // Filtrer les annonces gros pour un acheteur simple
    const listeFiltree = peutVoirGros
      ? liste
      : liste.filter((a: any) => !estOffreGros(a));

    setBoutique({ ...base, typeCompte: typeBoutique });
    setAnnonces(listeFiltree);

    let masquee = false;
    try {
      masquee = !!compte && isCompteCache(compte);
    } catch {}

    if (masquee && !estMoi && !jeSuisDG) {
      setEtat("masquee");
      return;
    }

    if (typeBoutique === "grossiste" && !peutVoirGros) {
      setEtat("gros-restreint");
      return;
    }

    setEtat("ok");
  }, [id]);

  useEffect(() => {
    chargerBoutique();
    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) {
          await chargerConfigTarifsDepuisSupabase(supabase);
        }
        chargerBoutique();
      } catch {}
    })();
    if (typeof window === "undefined") return;
    const onSync = () => chargerBoutique();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
      window.removeEventListener("wenze_annonces_updated", onSync);
    };
  }, [chargerBoutique]);

  const contacter = () => {
    const cible = "/boutiques/" + encodeURIComponent(id);
    if (!lireSession()) {
      router.push(
        "/connexion?raison=action&next=" + encodeURIComponent(cible)
      );
      return;
    }
    const nomB =
      boutique?.nomEtablissement ||
      boutique?.nomBoutique ||
      boutique?.nom ||
      "Boutique";
    const lien = waLink(
      boutique && (boutique.ownerWhatsapp || boutique.whatsapp),
      "Bonjour, je vous contacte depuis " + APP_NAME + " (0 % commission)."
    );
    if (lien) {
      pousserNotificationPerso(
        moi,
        "Contact boutique WhatsApp",
        `Contact WhatsApp boutique : "${nomB}"`,
        cible
      );
      window.open(lien, "_blank", "noopener");
    }
  };

  const toggleRecommandeBoutique = () => {
    const jeSuisDG =
      moi?.roleAdmin === "dg" ||
      String(moi?.role || "").toLowerCase() === "dg" ||
      Boolean(moi?.dgSessionActive);
    if (!jeSuisDG) return;

    const cle = cle9(id);
    const actuel = annonces.some((a: any) => a.recommandeParDG === true);
    const prochain = !actuel;
    const nomB =
      boutique?.nomEtablissement ||
      boutique?.nomBoutique ||
      boutique?.nom ||
      "Boutique";

    const list = lireListe("wenze_annonces_list").map((a: any) => {
      if (cle9(a.ownerWhatsapp || a.whatsapp || a.userId) !== cle) return a;
      return { ...a, recommandeParDG: prochain };
    });
    localStorage.setItem("wenze_annonces_list", JSON.stringify(list));

    const msg = prochain
      ? `Boutique recommandée par DG : "${nomB}"`
      : `Recommandation DG retirée : "${nomB}"`;
    const titre = prochain
      ? "Boutique recommandée par DG"
      : "Recommandation DG retirée";

    pousserNotificationPerso(moi, titre, msg, `/boutiques/${encodeURIComponent(id)}`);
    if (cle && cle !== getOwnerKey(moi)) {
      pousserNotificationPerso(
        { ownerWhatsapp: cle },
        titre,
        msg,
        `/boutiques/${encodeURIComponent(id)}`
      );
    }

    notifierFluxDG("moderation", msg, {
      cibleWhatsapp: cle,
      acteurWhatsapp: cle9(moi?.ownerWhatsapp || moi?.whatsapp || "dg"),
      role: "dg",
      recommande: prochain,
    });

    window.dispatchEvent(new Event("wenze_annonces_updated"));
    chargerBoutique();
  };

  if (etat === "chargement") {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6">
        <div className="h-28 bg-white border rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (
    etat === "introuvable" ||
    etat === "masquee" ||
    etat === "gros-restreint"
  ) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6 text-center pt-16">
        <p className="text-5xl">
          {etat === "masquee"
            ? "🔒"
            : etat === "gros-restreint"
            ? "🏭"
            : "🔎"}
        </p>
        <h1 className="font-black text-[16px] mt-4">
          {etat === "masquee"
            ? "Boutique indisponible"
            : etat === "gros-restreint"
            ? "Espace Grossiste réservé"
            : "Boutique introuvable"}
        </h1>
        <p className="text-[12px] text-gray-600 mt-2">
          {etat === "masquee"
            ? "Cette boutique n'est pas visible pour le moment."
            : etat === "gros-restreint"
            ? "Cet espace est dédié aux comptes Grossiste et au bureau DG. Les comptes acheteurs accèdent aux boutiques de vente en détail et aux prestataires de service."
            : "Ce lien ne correspond à aucune boutique ou espace professionnel actif."}
        </p>
        <Link
          href="/boutiques"
          className="mt-6 inline-block bg-black text-white px-6 py-3 rounded-full font-black text-[12px]"
        >
          Voir les boutiques &amp; prestataires
        </Link>
      </div>
    );
  }

  const nom =
    boutique.nomEtablissement ||
    boutique.nomBoutique ||
    boutique.nom ||
    "Boutique";
  const niveau: any = niveauDe(boutique);
  const depuis = boutique.createdAt
    ? new Date(boutique.createdAt).toLocaleDateString("fr-FR", {
        month: "long",
        year: "numeric",
      })
    : "";

  const monType = normalizeTypeCompte(
    moi?.typeCompte || moi?.type_compte || moi?.role
  );
  const monRole = String(moi?.role || "client").toLowerCase();
  const jeSuisDG =
    moi?.roleAdmin === "dg" ||
    monRole === "dg" ||
    Boolean(moi?.dgSessionActive);
  const peutVoirGros =
    monRole === "grossiste" || monType === "grossiste" || jeSuisDG;

  const metaCompte = getTypeCompteMeta(boutique.typeCompte);
  const catObj = getCategorieById(
    normalizeCategorie(boutique.categorieId || metaCompte.categorieId)
  );
  const estRecommandee = annonces.some((a: any) => a.recommandeParDG === true);
  const nbGros = annonces.filter((a: any) => estOffreGros(a)).length;
  const zoneBoutique = formatZoneBoutique(boutique);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-28">
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
        <Link
          href="/boutiques"
          className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
        >
          ←
        </Link>
        <h1 className="flex-1 font-black text-[15px] truncate">{nom}</h1>
        {jeSuisDG ? (
          <button
            type="button"
            onClick={toggleRecommandeBoutique}
            className={
              "text-[10px] px-3 py-1.5 rounded-full font-black " +
              (estRecommandee
                ? "bg-yellow-400 text-black"
                : "bg-white border")
            }
          >
            {estRecommandee ? "★ Recommandée" : "☆ Recommander"}
          </button>
        ) : null}
      </header>

      <div className="p-4 space-y-4">
        <div className="bg-white border-2 border-black rounded-[24px] p-5">
          <div className="flex gap-4 items-center">
            <div className="w-16 h-16 bg-black text-white rounded-[18px] flex items-center justify-center font-black text-[24px] overflow-hidden shrink-0">
              {boutique.photo ? (
                <img
                  src={boutique.photo}
                  alt={nom}
                  className="w-full h-full object-cover"
                />
              ) : (
                nom.slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-black text-[17px] leading-tight truncate">
                {nom}
              </h2>
              <p className="text-[11px] text-gray-500">
                {zoneBoutique}
                {depuis ? " • depuis " + depuis : ""}
              </p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <span className="text-[9px] font-black bg-[#FFFBF0] border px-2 py-0.5 rounded-full">
                  {metaCompte.icon} {metaCompte.label}
                </span>
                <span className="text-[9px] font-black bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full">
                  {catObj.icon} {catObj.titreCourt}
                </span>
                {niveau.niveau >= 2 ? (
                  <span className="text-[9px] font-black bg-green-100 text-green-800 px-2 py-0.5 rounded-full">
                    ✔ {niveau.titre}
                  </span>
                ) : null}
                {estRecommandee ? (
                  <span className="text-[9px] font-black bg-yellow-400 px-2 py-0.5 rounded-full">
                    ⭐ RECOMMANDÉ
                  </span>
                ) : null}
                {peutVoirGros && nbGros > 0 ? (
                  <span className="text-[9px] font-black bg-orange-500 text-white px-2 py-0.5 rounded-full">
                    🏭 GROS ({nbGros})
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {proprietaire ? (
            <Link
              href="/acheteur"
              className="mt-4 block text-center bg-white border-2 border-black rounded-full py-3 font-black text-[12px]"
            >
              Gérer mon espace professionnel
            </Link>
          ) : (
            <button
              type="button"
              onClick={contacter}
              className="mt-4 w-full bg-[#25D366] text-white rounded-full py-3.5 font-black text-[13px]"
            >
              Contacter sur WhatsApp • 0 % commission
            </button>
          )}
        </div>

        <p className="font-black text-[13px]">
          {annonces.length}/{PLAFOND_ACTIVES} annonce
          {annonces.length > 1 ? "s" : ""} • Taux {tauxActif} CDF/$
        </p>

        {annonces.length === 0 ? (
          <div className="text-center py-12 bg-white border-2 border-dashed rounded-2xl">
            <p className="text-4xl">📦</p>
            <p className="text-[13px] font-black mt-3">
              Aucune annonce pour le moment
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {annonces.map((a: any) => {
              const prix = Number(a.prixUSD || a.prix || 0);
              const grosUsd = Number(a.prixGrosUSD || a.prixGros || 0);
              const estGros = estOffreGros(a);
              const catAnnonce = getCategorieById(
                normalizeCategorie(a.categorieId || boutique.categorieId)
              );

              return (
                <Link
                  key={a.id}
                  href={"/produit/" + a.id}
                  className="bg-white border rounded-2xl overflow-hidden block"
                >
                  <div className="h-32 bg-[#FFFBF0] flex items-center justify-center overflow-hidden relative">
                    {a.photo ? (
                      <img
                        src={a.photo}
                        alt={a.titre}
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <span className="text-3xl">{catAnnonce.icon || "📦"}</span>
                    )}
                    {estGros ? (
                      <span className="absolute bottom-2 left-2 text-[8px] bg-orange-500 text-white px-2 py-0.5 rounded-full font-black">
                        🏭 GROS
                      </span>
                    ) : (
                      <span className="absolute bottom-2 left-2 text-[8px] bg-white/95 px-2 py-0.5 rounded-full font-bold">
                        {catAnnonce.icon} {catAnnonce.titreCourt}
                      </span>
                    )}
                    {a.recommandeParDG ? (
                      <span className="absolute top-2 left-2 text-[8px] bg-yellow-400 px-2 py-0.5 rounded-full font-black">
                        ⭐
                      </span>
                    ) : null}
                  </div>
                  <div className="p-2.5">
                    <p className="font-bold text-[12px] line-clamp-2">
                      {a.titre}
                    </p>
                    <p className="text-[10px] text-gray-400 truncate mt-0.5">
                      {formatZoneBoutique(a)}
                    </p>
                    <p className="font-black text-[11px] mt-1">
                      {fmtUSD ? fmtUSD(prix) : usd(prix)} / {toCDFString(prix)}
                    </p>
                    {estGros && peutVoirGros ? (
                      <p className="text-[10px] font-bold text-orange-600 mt-0.5">
                        🏭 Gros : {usd(grosUsd)} / {toCDFString(grosUsd)} /{" "}
                        {a.uniteGros || "carton"}
                      </p>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
