"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { lireSession, sauverCompte } from "@/lib/connexion";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";
import {
  getGrilleTarifaireComplete,
  usd,
  toCDFString,
} from "@/lib/paiement";

type PorteeLogistique = "QUARTIER" | "COMMUNE_PROVINCE" | "TOUTES_ZONES";
type TypeVisibleAcheteur = "TOUS" | "DETAIL" | "PRESTATAIRE";
type TypeEspacePro = Exclude<TypeCompteWenze, "acheteur">;

function cleanWa(n: unknown): string {
  return (n ?? "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");
}

function lireUtilisateurLocal(): any {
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

function safeParseList(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 60) : [];
  } catch {
    return [];
  }
}

function estAcheteurPur(user: any): boolean {
  const typeNorm = normalizeTypeCompte(
    user?.typeCompte || user?.type_compte || user?.role || "acheteur"
  );
  const aBoutique = Boolean(
    user?.aBoutique ||
      user?.boutique_id ||
      user?.nomBoutique ||
      user?.nomEtablissement ||
      typeNorm !== "acheteur"
  );
  return !aBoutique && typeNorm === "acheteur";
}

function estVisibleDansRecherchePublique(item: any): boolean {
  const typeNorm = normalizeTypeCompte(
    item?.typeCompte || item?.type_compte || item?.role || ""
  );
  if (
    (typeNorm === "acheteur" || item?.estAcheteur === true) &&
    !item?.aBoutique
  ) {
    return false;
  }
  return (
    item?.is_visible !== false &&
    item?.is_public !== false &&
    item?.masque !== true
  );
}

function classifierOffreDetailOuPrestataire(
  item: any
): "DETAIL" | "PRESTATAIRE" | null {
  if (!estVisibleDansRecherchePublique(item)) return null;

  const typeOffre = String(
    item?.typeCompte ||
      item?.typeAnnonce ||
      item?.typeOffre ||
      item?.categorie ||
      item?.type ||
      ""
  )
    .trim()
    .toLowerCase();

  if (
    typeOffre.includes("gros") ||
    typeOffre.includes("grossiste") ||
    typeOffre.includes("b2b")
  ) {
    return null;
  }

  if (
    typeOffre.includes("prestataire") ||
    typeOffre.includes("service") ||
    typeOffre.includes("prestation") ||
    String(item?.categorieId || "").toLowerCase().includes("service")
  ) {
    return "PRESTATAIRE";
  }

  return "DETAIL";
}

export default function AcheteurPage() {
  const [user, setUser] = useState<any>(null);
  const [grilleTarifs, setGrilleTarifs] = useState(() =>
    getGrilleTarifaireComplete()
  );
  const [annonces, setAnnonces] = useState<any[]>([]);

  const [nomBoutique, setNomBoutique] = useState("");
  const [typeEspace, setTypeEspace] = useState<TypeEspacePro>("detail");
  const [messagePro, setMessagePro] = useState("");

  const [requete, setRequete] = useState("");
  const [porteeLogistique, setPorteeLogistique] =
    useState<PorteeLogistique>("QUARTIER");
  const [filtreType, setFiltreType] = useState<TypeVisibleAcheteur>("TOUS");
  const [zoneQuartier, setZoneQuartier] = useState("");
  const [zoneCommune, setZoneCommune] = useState("Gombe");
  const [zoneProvince, setZoneProvince] = useState("Kinshasa");

  const synchroniserLocal = useCallback(() => {
    if (typeof window === "undefined") return;
    setGrilleTarifs(getGrilleTarifaireComplete());
    const localU = lireUtilisateurLocal();
    setUser(localU);
    if (localU) {
      setZoneQuartier((prev) => prev || String(localU.quartier || ""));
      setZoneCommune((prev) => prev || String(localU.commune || "Gombe"));
      setZoneProvince((prev) => prev || String(localU.province || "Kinshasa"));
    }
    setAnnonces(safeParseList("wenze_annonces_list"));
  }, []);

  useEffect(() => {
    synchroniserLocal();
    if (typeof window === "undefined") return;
    const onSync = () => synchroniserLocal();
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    return () => {
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze_annonces_updated", onSync);
    };
  }, [synchroniserLocal]);

  const migrerVersEspacePro = (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof window === "undefined") return;

    const nomClean = nomBoutique.trim();
    if (!nomClean) {
      setMessagePro("Indiquez le nom de votre boutique ou espace pro.");
      return;
    }

    const baseUser = user || lireUtilisateurLocal();
    const waClean = cleanWa(
      baseUser?.ownerWhatsapp || baseUser?.whatsapp || baseUser?.telephone
    );

    const profilProMaj = {
      ...(baseUser || {}),
      id: baseUser?.id || `pro_${waClean || Date.now()}`,
      nom: baseUser?.nom || nomClean,
      nomBoutique: nomClean,
      nomEtablissement: nomClean,
      whatsapp: waClean || baseUser?.whatsapp || "",
      ownerWhatsapp: waClean || baseUser?.ownerWhatsapp || "",
      typeCompte: typeEspace,
      role: typeEspace,
      user_type: typeEspace,
      aBoutique: true,
      estAcheteur: false,
      searchable: true,
      quartier: baseUser?.quartier || zoneQuartier.trim(),
      commune: baseUser?.commune || zoneCommune.trim() || "Gombe",
      province: baseUser?.province || zoneProvince.trim() || "Kinshasa",
      espaceProCreeLe: new Date().toISOString(),
    };

    try {
      sauverCompte(profilProMaj);
      window.localStorage.setItem("wenze_user", JSON.stringify(profilProMaj));
      window.dispatchEvent(new Event("wenze-update"));
    } catch {}

    setUser(profilProMaj);
    setNomBoutique("");
    setMessagePro(`Espace "${nomClean}" activé (${typeEspace}).`);
  };

  const acheteurPur = estAcheteurPur(user);

  const resultatsRecherche = useMemo(() => {
    const q = requete.trim().toLowerCase();
    const qQuartier = zoneQuartier.trim().toLowerCase();
    const qCommune = zoneCommune.trim().toLowerCase();
    const qProvince = zoneProvince.trim().toLowerCase();

    return annonces
      .map((item) => {
        const typeClasse = classifierOffreDetailOuPrestataire(item);
        if (!typeClasse) return null;
        if (filtreType !== "TOUS" && typeClasse !== filtreType) return null;

        const titreStr = String(item?.titre || item?.nom || "").toLowerCase();
        const descStr = String(item?.description || "").toLowerCase();
        const vendeurStr = String(
          item?.vendeur || item?.nomBoutique || ""
        ).toLowerCase();
        const itemQuartier = String(item?.quartier || "").toLowerCase();
        const itemCommune = String(item?.commune || "").toLowerCase();
        const itemProvince = String(item?.province || "").toLowerCase();

        if (
          q &&
          !titreStr.includes(q) &&
          !descStr.includes(q) &&
          !vendeurStr.includes(q) &&
          !itemQuartier.includes(q) &&
          !itemCommune.includes(q)
        ) {
          return null;
        }

        let priorite = 3;
        if (qQuartier && itemQuartier.includes(qQuartier)) {
          priorite = 1;
        } else if (
          (qCommune && itemCommune.includes(qCommune)) ||
          (qProvince && itemProvince.includes(qProvince))
        ) {
          priorite = 2;
        }

        if (porteeLogistique === "QUARTIER") {
          if (qQuartier && !itemQuartier.includes(qQuartier)) return null;
        } else if (porteeLogistique === "COMMUNE_PROVINCE") {
          const okComm = !qCommune || itemCommune.includes(qCommune);
          const okProv = !qProvince || itemProvince.includes(qProvince);
          if (!okComm && !okProv) return null;
        }

        return {
          ...item,
          _typeClasse: typeClasse,
          _prioriteLogistique: priorite,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => a._prioriteLogistique - b._prioriteLogistique)
      .slice(0, 20);
  }, [
    annonces,
    requete,
    filtreType,
    porteeLogistique,
    zoneQuartier,
    zoneCommune,
    zoneProvince,
  ]);

  const offresOccasionnelles = useMemo(
    () =>
      Array.isArray(grilleTarifs?.occasionnel) ? grilleTarifs.occasionnel : [],
    [grilleTarifs]
  );

  return (
    <div
      className="p-4 space-y-5 min-h-screen pb-24 max-w-4xl mx-auto"
      style={{ background: "var(--wenze-bg, #F9FAFB)" }}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-black">Espace Acheteur</h1>
          <p className="text-xs text-gray-500">
            {user?.nom ? `${user.nom} • ` : ""}
            {user?.aBoutique
              ? `Espace Pro : ${user.nomBoutique || user.nomEtablissement}`
              : "Profil acheteur"}
          </p>
        </div>
        <div className="flex gap-2">
          {!user && (
            <Link
              href="/inscription?type=acheteur"
              className="text-xs font-black px-3 py-2 rounded-xl bg-orange-500 text-white"
            >
              S&apos;inscrire
            </Link>
          )}
          <Link
            href="/panier"
            className="text-xs font-black px-3 py-2 rounded-xl text-white"
            style={{ background: "var(--wenze-btn, #111111)" }}
          >
            🛒 Panier
          </Link>
          <Link
            href="/"
            className="text-xs font-bold px-3 py-2 rounded-xl bg-white border"
          >
            Vitrine
          </Link>
        </div>
      </header>

      {/* MIGRATION VERS ESPACE PRO */}
      <section
        className="p-4 rounded-2xl border shadow-sm space-y-3"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <div>
          <h2 className="font-black text-sm">🏪 Ouvrir un Espace Pro</h2>
          <p className="text-xs text-gray-500">
            Migrez votre compte acheteur vers une boutique (détail, grossiste ou
            prestataire).
          </p>
        </div>

        <form
          onSubmit={migrerVersEspacePro}
          className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
        >
          <input
            value={nomBoutique}
            onChange={(e) => setNomBoutique(e.target.value)}
            placeholder="Nom de la boutique ou service"
            className="border rounded-xl px-3 py-2 bg-white"
          />
          <select
            value={typeEspace}
            onChange={(e) => setTypeEspace(e.target.value as TypeEspacePro)}
            className="border rounded-xl px-3 py-2 bg-white font-bold"
          >
            <option value="detail">Vente en détail</option>
            <option value="grossiste">Vente en gros et autres</option>
            <option value="prestataire">Prestataire de service</option>
          </select>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl font-black text-white bg-orange-500"
          >
            Activer l&apos;espace pro
          </button>
        </form>

        {messagePro ? (
          <p className="text-xs font-bold text-emerald-700">{messagePro}</p>
        ) : null}
      </section>

      {/* FORMULES OCCASIONNELLES */}
      <section
        className="p-4 rounded-2xl border shadow-sm space-y-3"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <div>
          <h2 className="font-black text-sm">🎟️ Options Occasionnelles</h2>
          <p className="text-xs text-gray-500">
            {acheteurPur
              ? "Accès aux options occasionnelles (abonnement ordinaire réservé aux espaces pro)."
              : "Espace pro actif."}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {offresOccasionnelles.map((off: any) => {
            const pUsd = Number(off?.prixUSD ?? 0);
            return (
              <div key={off.id} className="border rounded-xl p-3 space-y-1">
                <div className="flex justify-between items-center font-black">
                  <span>
                    {off.badge || "⚡"} {off.label}
                  </span>
                  <span className="text-orange-600">{usd(pUsd)}</span>
                </div>
                <p className="text-[11px] text-gray-600">
                  {toCDFString(pUsd)} • {off.usage || "Option occasionnelle"}
                </p>
                <Link
                  href={`/abonnement?mode=occasionnel&offre=${encodeURIComponent(
                    off.id
                  )}`}
                  className="inline-block mt-1 text-[11px] font-black underline"
                >
                  Choisir →
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* RECHERCHE DÉTAIL & PRESTATAIRES */}
      <section
        className="p-4 rounded-2xl border shadow-sm space-y-3"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h2 className="font-black text-sm">
          🔎 Recherche (Détail &amp; Prestataires)
        </h2>

        <div className="flex flex-wrap gap-2 text-xs">
          {(
            [
              { id: "QUARTIER", label: "1. Quartier" },
              { id: "COMMUNE_PROVINCE", label: "2. Commune & Province" },
              { id: "TOUTES_ZONES", label: "3. Toutes zones" },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPorteeLogistique(p.id)}
              className={`px-3 py-1.5 rounded-xl font-black border ${
                porteeLogistique === p.id
                  ? "bg-black text-white border-black"
                  : "bg-gray-50 text-gray-800"
              }`}
            >
              {p.label}
            </button>
          ))}

          <div className="ml-auto flex gap-1.5">
            {(
              [
                { id: "TOUS", label: "Tous" },
                { id: "DETAIL", label: "Détail" },
                { id: "PRESTATAIRE", label: "Prestataires" },
              ] as const
            ).map((ft) => (
              <button
                key={ft.id}
                type="button"
                onClick={() => setFiltreType(ft.id)}
                className={`px-2.5 py-1.5 rounded-xl font-bold border ${
                  filtreType === ft.id
                    ? "bg-orange-500 text-white border-orange-500"
                    : "bg-white text-gray-700"
                }`}
              >
                {ft.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <input
            value={requete}
            onChange={(e) => setRequete(e.target.value)}
            placeholder="Produit, service ou mot-clé..."
            className="border rounded-xl px-3 py-2 bg-white"
          />
          <input
            value={zoneQuartier}
            onChange={(e) => setZoneQuartier(e.target.value)}
            placeholder="Quartier"
            className="border rounded-xl px-3 py-2 bg-white"
          />
          <input
            value={zoneCommune}
            onChange={(e) => setZoneCommune(e.target.value)}
            placeholder="Commune"
            className="border rounded-xl px-3 py-2 bg-white"
          />
          <input
            value={zoneProvince}
            onChange={(e) => setZoneProvince(e.target.value)}
            placeholder="Province"
            className="border rounded-xl px-3 py-2 bg-white"
          />
        </div>

        <div className="space-y-2 pt-1">
          {resultatsRecherche.length === 0 ? (
            <p className="text-xs text-gray-500">Aucune offre trouvée.</p>
          ) : (
            resultatsRecherche.map((off: any) => {
              const pUsd = Number(off?.prixUSD ?? off?.prix ?? 0);
              return (
                <div
                  key={off.id}
                  className="border rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-orange-100 text-orange-800">
                        {off._typeClasse === "PRESTATAIRE"
                          ? "PRESTATAIRE"
                          : "DÉTAIL"}
                      </span>
                      <b>{off.titre || off.nom || "Offre"}</b>
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">
                      {off.quartier ? `Q/ ${off.quartier} • ` : ""}
                      {off.commune || "Kinshasa"} •{" "}
                      {off.province || "Kinshasa"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-black text-orange-600">
                      {pUsd > 0
                        ? `${usd(pUsd)} / ${toCDFString(pUsd)}`
                        : "Sur devis"}
                    </p>
                    <Link
                      href={`/produit/${encodeURIComponent(String(off.id))}`}
                      className="inline-block mt-1 text-[11px] font-bold underline"
                    >
                      Voir →
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
