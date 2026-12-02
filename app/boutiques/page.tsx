"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { lireSession } from "@/lib/connexion";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";
import {
  TAUX_CDF,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  usd,
} from "@/lib/paiement";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

function cleanWa(n: any): string {
  return (n || "")
    .toString()
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
}

function getOwnerKey(u: any): string {
  if (!u) return "";
  const wa = cleanWa(
    u?.ownerWhatsapp || u?.whatsapp || u?.phone_e164 || u?.telephone || ""
  );
  const id = String(u?.id || u?.uid || u?.email || "").trim();
  return wa || id || "";
}

function readList(k: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const v = JSON.parse(localStorage.getItem(k) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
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

function estOffreOuEspaceGros(item: any): boolean {
  const t = String(
    item?.typeAnnonce ||
      item?.typeOffre ||
      item?.type_annonce ||
      item?.typeCompte ||
      item?.role ||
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

function getBoutiqueIdentite(u: any, wa: string) {
  const nomBrut = (
    u?.nomBoutique ||
    u?.boutiqueName ||
    u?.nomEtablissement ||
    u?.name ||
    ""
  ).trim();
  const marqueBrut = (u?.marque || "").trim();
  if (nomBrut.toLowerCase().includes("boutiques") && nomBrut.includes("(")) {
    const cleaned = nomBrut
      .replace(/Boutiques\s+Boutiques/i, "Boutiques")
      .trim();
    return { nom: cleaned, marque: marqueBrut || "Commerce général" };
  }
  if (nomBrut) {
    return { nom: nomBrut, marque: marqueBrut || "Commerce général" };
  }
  return {
    nom: `Boutique ${wa.slice(-4)}`,
    marque: marqueBrut || "Commerce général",
  };
}

function formatZoneBoutique(b: any): string {
  const parts = [
    b?.commune || "Kinshasa",
    b?.quartier ? `Q/ ${b.quartier}` : "",
    b?.province && b.province !== "Kinshasa" ? b.province : "",
  ].filter(Boolean);
  return parts.join(" • ");
}

function calculerScoreLogistique(item: any, user: any): number {
  if (!user) return 3;
  const uQuartier = String(user?.quartier || "").trim().toLowerCase();
  const uCommune = String(user?.commune || "").trim().toLowerCase();
  const uProvince = String(user?.province || "").trim().toLowerCase();

  const iQuartier = String(item?.quartier || "").trim().toLowerCase();
  const iCommune = String(item?.commune || "").trim().toLowerCase();
  const iProvince = String(item?.province || "").trim().toLowerCase();

  // 1. Quartier -> 2. Commune & Province -> 3. Pays / International
  if (uQuartier && iQuartier && iQuartier.includes(uQuartier)) return 1;
  if (
    (uCommune && iCommune && iCommune.includes(uCommune)) ||
    (uProvince && iProvince && iProvince.includes(uProvince))
  ) {
    return 2;
  }
  return 3;
}

function pousserNotificationPersoBoutique(
  userObj: any,
  titre: string,
  message: string
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(userObj);
    if (!owner) return;

    const notifKey = `wenze_notifications_perso_${owner}`;
    const prev = readList(notifKey);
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
      lien: "/boutiques",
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
          lien: "/boutiques",
          lu: false,
        })
        .then(() => {});
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

function tracerRecommandationDG(
  waCible: string,
  recommande: boolean,
  acteurObj: any,
  nomBoutique?: string
) {
  try {
    if (typeof window === "undefined") return;
    const label = nomBoutique || `Boutique ${waCible.slice(-4)}`;
    const msg = recommande
      ? `Boutique recommandée par DG : "${label}"`
      : `Recommandation DG retirée : "${label}"`;
    const titre = recommande
      ? "Boutique recommandée par DG"
      : "Recommandation DG retirée";

    pousserNotificationPersoBoutique(acteurObj, titre, msg);
    if (waCible && waCible !== getOwnerKey(acteurObj)) {
      pousserNotificationPersoBoutique({ ownerWhatsapp: waCible }, titre, msg);
    }

    notifierFluxDG("moderation", msg, {
      cibleWhatsapp: waCible,
      acteurWhatsapp: cleanWa(acteurObj?.ownerWhatsapp || acteurObj?.whatsapp || "dg"),
      role: "dg",
      recommande,
    });
  } catch {}
}

export default function BoutiquesPage() {
  const [boutiques, setBoutiques] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [moi, setMoi] = useState<any>(null);
  const [filtre, setFiltre] = useState<"tout" | "recommande" | "gros">("tout");
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || TAUX_CDF || 2300)
  );

  const chargerBoutiques = useCallback(() => {
    setTauxActif(Number(getTauxCDFActif() || TAUX_CDF || 2300));
    const u: any =
      lireSession() ||
      (() => {
        try {
          const r = localStorage.getItem("wenze_user");
          return r ? JSON.parse(r) : null;
        } catch {
          return null;
        }
      })();
    setMoi(u);

    const annoncesBrutes = readList("wenze_annonces_list")
      .filter(isAnnonceVisible)
      .slice(0, PLAFOND_ACTIVES);
    const users = readList("wenze_all_users");
    const dgBoutiques = readList("wenze_dg_boutiques");
    const usersMap = new Map<string, any>();

    for (const usr of [...users, ...dgBoutiques]) {
      const wa = cleanWa(usr?.ownerWhatsapp || usr?.whatsapp || usr?.telephone);
      if (wa) {
        usersMap.set(wa, { ...(usersMap.get(wa) || {}), ...usr });
      }
    }
    if (u) {
      const wa = cleanWa(u?.ownerWhatsapp || u?.whatsapp || u?.telephone);
      if (wa && !estAcheteurSansBoutique(u)) {
        usersMap.set(wa, { ...(usersMap.get(wa) || {}), ...u });
      }
    }

    const map = new Map<string, any>();

    // Indexer d'abord les boutiques / espaces pro enregistrés (visibilité immédiate)
    for (const [wa, usr] of usersMap.entries()) {
      if (estAcheteurSansBoutique(usr)) continue;
      const typeCompte: TypeCompteWenze = normalizeTypeCompte(
        usr?.typeCompte ||
          usr?.type_compte ||
          usr?.role ||
          usr?.activiteSlug ||
          usr?.activite
      );
      const aBoutique = Boolean(
        usr?.aBoutique ||
          usr?.boutique_id ||
          usr?.nomBoutique ||
          usr?.nomEtablissement ||
          typeCompte === "detail" ||
          typeCompte === "grossiste" ||
          typeCompte === "prestataire"
      );
      if (!aBoutique) continue;

      const ident = getBoutiqueIdentite(usr, wa);
      map.set(wa, {
        wa,
        nom: ident.nom,
        marque: ident.marque,
        typeCompte,
        pays: usr?.pays || "RD Congo",
        province: usr?.province || "Kinshasa",
        commune: usr?.commune || "Kinshasa",
        quartier: usr?.quartier || "",
        avenue: usr?.avenue || "",
        photo: usr?.photo || usr?.avatar || "",
        annonces: [],
        recommandeParDG: Boolean(usr?.recommandeParDG),
        nbGros: typeCompte === "grossiste" ? 1 : 0,
        vendeur: usr,
      });
    }

    // Rattacher les annonces visibles uniquement aux vendeurs/espaces pro valides
    for (const a of annoncesBrutes) {
      const wa = cleanWa(a?.ownerWhatsapp || a?.whatsapp || a?.userId);
      if (!wa) continue;
      const vendeur = usersMap.get(wa);
      if (vendeur && estAcheteurSansBoutique(vendeur)) continue;

      if (!map.has(wa)) {
        const ident = getBoutiqueIdentite(
          {
            ...(vendeur || {}),
            nomBoutique: a?.boutiqueName || a?.nomBoutique || vendeur?.nomBoutique,
          },
          wa
        );
        const typeCompte = normalizeTypeCompte(
          a?.typeCompte ||
            vendeur?.typeCompte ||
            vendeur?.role ||
            a?.typeAnnonce ||
            a?.categorieId
        );
        map.set(wa, {
          wa,
          nom: ident.nom,
          marque: ident.marque,
          typeCompte,
          pays: a?.pays || vendeur?.pays || "RD Congo",
          province: a?.province || vendeur?.province || "Kinshasa",
          commune: a?.commune || vendeur?.commune || "Kinshasa",
          quartier: a?.quartier || vendeur?.quartier || "",
          avenue: a?.avenue || vendeur?.avenue || "",
          photo: vendeur?.photo || vendeur?.avatar || a?.photo || "",
          annonces: [],
          recommandeParDG: false,
          nbGros: 0,
          vendeur: vendeur || {},
        });
      }
      const b = map.get(wa);
      b.annonces.push(a);
      if (a?.recommandeParDG === true) b.recommandeParDG = true;
      if (estOffreOuEspaceGros(a)) b.nbGros += 1;
    }

    setBoutiques(Array.from(map.values()));
  }, []);

  useEffect(() => {
    chargerBoutiques();
    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) {
          await chargerConfigTarifsDepuisSupabase(supabase);
        }
        chargerBoutiques();
      } catch {}
    })();
    if (typeof window === "undefined") return;
    const onSync = () => chargerBoutiques();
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
  }, [chargerBoutiques]);

  const monTypeCompte = normalizeTypeCompte(
    moi?.typeCompte || moi?.type_compte || moi?.role
  );
  const monRole = String(moi?.role || "client").toLowerCase();
  const jeSuisDG =
    moi?.roleAdmin === "dg" ||
    monRole === "dg" ||
    Boolean(moi?.dgSessionActive);
  const peutVoirPrixGros =
    jeSuisDG || monRole === "grossiste" || monTypeCompte === "grossiste";
  const estAcheteurSimple =
    !jeSuisDG &&
    !peutVoirPrixGros &&
    (monTypeCompte === "acheteur" || monRole === "client");

  const filtered = useMemo(() => {
    let list = [...boutiques];

    // Un acheteur simple ne voit que la vente au détail et les prestataires de service
    if (estAcheteurSimple) {
      list = list.filter(
        (b: any) =>
          b.typeCompte !== "grossiste" &&
          !(b.nbGros > 0 && b.annonces.length === b.nbGros)
      );
    }

    if (filtre === "recommande") {
      list = list.filter((b: any) => b.recommandeParDG);
    }
    if (filtre === "gros" && peutVoirPrixGros) {
      list = list.filter(
        (b: any) => b.nbGros > 0 || b.typeCompte === "grossiste"
      );
    }

    if (search.trim()) {
      const s = search.trim().toLowerCase();
      list = list.filter(
        (b: any) =>
          (b.nom || "").toLowerCase().includes(s) ||
          (b.marque || "").toLowerCase().includes(s) ||
          (b.pays || "").toLowerCase().includes(s) ||
          (b.province || "").toLowerCase().includes(s) ||
          (b.commune || "").toLowerCase().includes(s) ||
          (b.quartier || "").toLowerCase().includes(s) ||
          (b.avenue || "").toLowerCase().includes(s)
      );
    }

    return list.sort((a: any, b: any) => {
      // Priorité 1. Quartier -> 2. Commune & Province -> 3. Pays / International
      const scoreA = calculerScoreLogistique(a, moi);
      const scoreB = calculerScoreLogistique(b, moi);
      if (scoreA !== scoreB) return scoreA - scoreB;

      if (a.recommandeParDG !== b.recommandeParDG) {
        return a.recommandeParDG ? -1 : 1;
      }
      return b.annonces.length - a.annonces.length;
    });
  }, [boutiques, estAcheteurSimple, peutVoirPrixGros, filtre, search, moi]);

  const toggleRecommandeBoutique = (
    wa: string,
    actuel: boolean,
    nomBoutique?: string
  ) => {
    if (!jeSuisDG) return;
    const prochainEtat = !actuel;
    const list = readList("wenze_annonces_list").map((a: any) => {
      const aWa = cleanWa(a.ownerWhatsapp || a.whatsapp || a.userId);
      if (aWa !== wa) return a;
      return { ...a, recommandeParDG: prochainEtat };
    });
    localStorage.setItem("wenze_annonces_list", JSON.stringify(list));
    tracerRecommandationDG(wa, prochainEtat, moi, nomBoutique);
    window.dispatchEvent(new Event("wenze_annonces_updated"));
    chargerBoutiques();
  };

  const totalAnnonces = boutiques.reduce((s, b) => s + b.annonces.length, 0);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-24">
      <header className="sticky top-0 bg-white z-20 p-4 border-b">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
          >
            ←
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-[16px]">🏬 Boutiques &amp; Espaces Pro</h1>
            <p className="text-[10px] text-gray-500">
              {filtered.length} espace(s) • {totalAnnonces}/{PLAFOND_ACTIVES}{" "}
              annonce(s) • 0 % commission • {tauxActif} CDF/$
            </p>
          </div>
        </div>

        <div className="mt-3 relative">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Recherche boutique, quartier, commune, province..."
            className="w-full border-2 pl-10 pr-4 py-3 rounded-full text-[13px] bg-[#FFFBF0] outline-none"
          />
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
            🔍
          </span>
        </div>

        <div className="flex gap-2 mt-3 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFiltre("tout")}
            className={
              "px-4 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
              (filtre === "tout" ? "bg-black text-white" : "bg-white")
            }
          >
            Tout • {filtered.length}
          </button>
          <button
            type="button"
            onClick={() => setFiltre("recommande")}
            className={
              "px-4 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
              (filtre === "recommande" ? "bg-black text-white" : "bg-white")
            }
          >
            ⭐ Recommandées
          </button>
          {peutVoirPrixGros ? (
            <button
              type="button"
              onClick={() => setFiltre("gros")}
              className={
                "px-4 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
                (filtre === "gros" ? "bg-black text-white" : "bg-white")
              }
            >
              🏭 Gros &amp; Autres
            </button>
          ) : null}
        </div>
      </header>

      <div className="p-4 space-y-3">
        {estAcheteurSimple ? (
          <div className="bg-yellow-50 border border-yellow-300 rounded-2xl p-3.5">
            <p className="font-black text-[13px]">
              🛍️ Détail &amp; Prestataires de service
            </p>
            <p className="text-[11px] text-gray-600 mt-0.5">
              Tri logistique : 1. Quartier → 2. Commune &amp; Province → 3. Pays
              / International. Pour ouvrir un espace pro, passez par Acheteur.
            </p>
          </div>
        ) : peutVoirPrixGros && !jeSuisDG ? (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-3.5">
            <p className="font-black text-[13px]">
              🏭 Espace Grossiste &amp; Autres — RDC
            </p>
            <p className="text-[11px] text-gray-600 mt-0.5">
              Accès activé aux tarifs gros (Grossistes + DG) • 0 % commission.
            </p>
          </div>
        ) : jeSuisDG ? (
          <div className="bg-black text-white rounded-2xl p-3.5">
            <p className="font-black text-[13px]">
              👑 Mode DG — {boutiques.length} espaces pro
            </p>
            <p className="text-[10px] opacity-70">
              Recommandation boutique et accès complet aux prix gros.
            </p>
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="text-center py-12 bg-white border-2 border-dashed rounded-2xl">
            <p className="text-4xl">🏬</p>
            <p className="text-[13px] font-black mt-3">
              Aucune boutique ou espace professionnel visible
            </p>
            <p className="text-[11px] text-gray-500 mt-1 px-4">
              Ouvrez votre espace vente en détail ou prestataire de service
              pour apparaître immédiatement.
            </p>
            <Link
              href="/acheteur"
              className="mt-4 inline-block bg-black text-white px-6 py-3 rounded-full font-black text-[11px]"
            >
              + Ouvrir mon espace pro
            </Link>
          </div>
        ) : (
          filtered.map((b: any) => {
            const annoncesVisiblesBoutique = estAcheteurSimple
              ? b.annonces.filter((a: any) => !estOffreOuEspaceGros(a))
              : b.annonces;

            const prixList = annoncesVisiblesBoutique
              .map((a: any) => Number(a.prixUSD || a.prix || 0))
              .filter((v: number) => v > 0);
            const prixMin = prixList.length > 0 ? Math.min(...prixList) : 0;

            const prixGrosList = b.annonces
              .map((a: any) => Number(a.prixGrosUSD || a.prixGros || 0))
              .filter((v: number) => v > 0);
            const grosMin =
              prixGrosList.length > 0 ? Math.min(...prixGrosList) : 0;

            const badgeType =
              b.typeCompte === "prestataire"
                ? "🛠️ PRESTATAIRE"
                : b.typeCompte === "grossiste"
                ? "🏭 GROS & AUTRES"
                : "🛍️ DÉTAIL";

            return (
              <div
                key={b.wa}
                className="bg-white border rounded-2xl overflow-hidden"
              >
                <Link
                  href={`/boutiques/${b.wa}`}
                  className="flex gap-3 p-3 items-center"
                >
                  <div className="w-16 h-16 bg-[#FFFBF0] rounded-2xl overflow-hidden flex items-center justify-center shrink-0 border">
                    {b.photo ? (
                      <img
                        src={b.photo}
                        alt={b.nom}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-2xl">🏬</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap gap-1">
                      <span className="text-[9px] bg-gray-100 text-gray-800 px-2 py-0.5 rounded-full font-black">
                        {badgeType}
                      </span>
                      {b.recommandeParDG ? (
                        <span className="text-[9px] bg-yellow-400 px-2 py-0.5 rounded-full font-black">
                          ⭐ RECOMMANDÉ
                        </span>
                      ) : null}
                      {peutVoirPrixGros && b.nbGros > 0 ? (
                        <span className="text-[9px] bg-orange-500 text-white px-2 py-0.5 rounded-full font-black">
                          🏭 GROS ({b.nbGros})
                        </span>
                      ) : null}
                    </div>
                    <p className="font-black text-[14px] truncate mt-1">
                      {b.nom}
                    </p>
                    <p className="text-[11px] text-gray-500 truncate">
                      {b.marque} • {formatZoneBoutique(b)}
                    </p>
                    <p className="text-[11px] font-bold mt-0.5">
                      {annoncesVisiblesBoutique.length} annonce(s) •{" "}
                      {prixMin > 0
                        ? `Dès ${usd(prixMin)} / ${toCDFString(prixMin)}`
                        : "Sur demande"}
                    </p>
                    {peutVoirPrixGros && grosMin > 0 ? (
                      <p className="text-[10px] font-bold text-orange-600 mt-0.5">
                        Gros dès {usd(grosMin)} / {toCDFString(grosMin)}
                      </p>
                    ) : null}
                  </div>
                  <span className="text-gray-400">›</span>
                </Link>

                {jeSuisDG ? (
                  <button
                    type="button"
                    onClick={() =>
                      toggleRecommandeBoutique(
                        b.wa,
                        Boolean(b.recommandeParDG),
                        b.nom
                      )
                    }
                    className={
                      "w-full py-2 text-[10px] font-black border-t " +
                      (b.recommandeParDG ? "bg-yellow-100" : "bg-gray-50")
                    }
                  >
                    {b.recommandeParDG
                      ? "★ Retirer Recommandé (toute la boutique)"
                      : "☆ Recommander toute la boutique"}
                  </button>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
