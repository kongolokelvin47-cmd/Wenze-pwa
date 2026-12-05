"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { lireSession } from "@/lib/connexion";
import {
  MAX_ANNONCES_ACTIVES,
  toCDFString,
  usd,
} from "@/lib/paiement";
import {
  normalizeTypeCompte,
  normalizeCategorieBoutique,
  isBoutiquePublique,
  type TypeCompteWenze,
  type CategorieBoutiqueId,
} from "@/lib/categories";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

function cleanWa(n: any): string {
  return (n || "")
    .toString()
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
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
  if (nomBrut) {
    return { nom: nomBrut, marque: marqueBrut || "Commerce" };
  }
  return {
    nom: `Boutique ${wa.slice(-4)}`,
    marque: marqueBrut || "Commerce",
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

  if (uQuartier && iQuartier && iQuartier.includes(uQuartier)) return 1;
  if (
    (uCommune && iCommune && iCommune.includes(uCommune)) ||
    (uProvince && iProvince && iProvince.includes(uProvince))
  ) {
    return 2;
  }
  return 3;
}

export default function BoutiquesPage() {
  const [boutiques, setBoutiques] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [moi, setMoi] = useState<any>(null);
  const [filtre, setFiltre] = useState<
    "tout" | CategorieBoutiqueId | "recommande"
  >("tout");

  const chargerBoutiques = useCallback(() => {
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
    if (u && isBoutiquePublique(u)) {
      const wa = cleanWa(u?.ownerWhatsapp || u?.whatsapp || u?.telephone);
      if (wa) {
        usersMap.set(wa, { ...(usersMap.get(wa) || {}), ...u });
      }
    }

    const map = new Map<string, any>();

    for (const [wa, usr] of usersMap.entries()) {
      if (!isBoutiquePublique(usr)) continue;

      const typeCompte: TypeCompteWenze = normalizeTypeCompte(
        usr?.typeCompte ||
          usr?.type_compte ||
          usr?.role ||
          usr?.categorieBoutique ||
          usr?.categorie
      );
      const categorieBoutique: CategorieBoutiqueId =
        normalizeCategorieBoutique(
          usr?.categorieBoutique || usr?.categorie || typeCompte
        );

      const ident = getBoutiqueIdentite(usr, wa);
      map.set(wa, {
        wa,
        nom: ident.nom,
        marque: ident.marque,
        typeCompte,
        categorieBoutique,
        pays: usr?.pays || "RD Congo",
        province: usr?.province || "Kinshasa",
        commune: usr?.commune || "Kinshasa",
        quartier: usr?.quartier || "",
        avenue: usr?.avenue || "",
        photo: usr?.photo || usr?.avatar || "",
        annonces: [],
        recommandeParDG: Boolean(usr?.recommandeParDG),
        nbGros: categorieBoutique === "vente-gros" ? 1 : 0,
      });
    }

    for (const a of annoncesBrutes) {
      const wa = cleanWa(a?.ownerWhatsapp || a?.whatsapp || a?.userId);
      if (!wa) continue;
      const vendeur = usersMap.get(wa);
      if (vendeur && !isBoutiquePublique(vendeur)) continue;

      if (!map.has(wa)) {
        const typeCompte = normalizeTypeCompte(
          a?.typeCompte ||
            vendeur?.typeCompte ||
            vendeur?.role ||
            a?.typeAnnonce ||
            a?.categorieId
        );
        if (typeCompte === "acheteur") continue;

        const categorieBoutique = normalizeCategorieBoutique(
          a?.categorieBoutique || vendeur?.categorieBoutique || typeCompte
        );
        const ident = getBoutiqueIdentite(
          {
            ...(vendeur || {}),
            nomBoutique:
              a?.boutiqueName || a?.nomBoutique || vendeur?.nomBoutique,
          },
          wa
        );
        map.set(wa, {
          wa,
          nom: ident.nom,
          marque: ident.marque,
          typeCompte,
          categorieBoutique,
          pays: a?.pays || vendeur?.pays || "RD Congo",
          province: a?.province || vendeur?.province || "Kinshasa",
          commune: a?.commune || vendeur?.commune || "Kinshasa",
          quartier: a?.quartier || vendeur?.quartier || "",
          avenue: a?.avenue || vendeur?.avenue || "",
          photo: vendeur?.photo || vendeur?.avatar || a?.photo || "",
          annonces: [],
          recommandeParDG: false,
          nbGros: 0,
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
    if (typeof window === "undefined") return;
    const onSync = () => chargerBoutiques();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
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
  const peutVoirGros =
    jeSuisDG ||
    monRole === "grossiste" ||
    monRole === "vendeur" ||
    monTypeCompte === "grossiste" ||
    monTypeCompte === "detail";

  const filtered = useMemo(() => {
    let list = [...boutiques];

    if (!peutVoirGros) {
      list = list.filter((b: any) => b.categorieBoutique !== "vente-gros");
    }

    if (filtre === "recommande") {
      list = list.filter((b: any) => b.recommandeParDG);
    } else if (filtre === "vente-detail") {
      list = list.filter((b: any) => b.categorieBoutique === "vente-detail");
    } else if (filtre === "prestataire-service") {
      list = list.filter(
        (b: any) => b.categorieBoutique === "prestataire-service"
      );
    } else if (filtre === "vente-gros" && peutVoirGros) {
      list = list.filter((b: any) => b.categorieBoutique === "vente-gros");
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
      const scoreA = calculerScoreLogistique(a, moi);
      const scoreB = calculerScoreLogistique(b, moi);
      if (scoreA !== scoreB) return scoreA - scoreB;
      if (a.recommandeParDG !== b.recommandeParDG) {
        return a.recommandeParDG ? -1 : 1;
      }
      return b.annonces.length - a.annonces.length;
    });
  }, [boutiques, peutVoirGros, filtre, search, moi]);

  const toggleRecommandeBoutique = (wa: string, actuel: boolean) => {
    if (!jeSuisDG) return;
    const prochainEtat = !actuel;
    const list = readList("wenze_annonces_list").map((a: any) => {
      const aWa = cleanWa(a.ownerWhatsapp || a.whatsapp || a.userId);
      if (aWa !== wa) return a;
      return { ...a, recommandeParDG: prochainEtat };
    });
    localStorage.setItem("wenze_annonces_list", JSON.stringify(list.slice(0, 200)));
    window.dispatchEvent(new Event("wenze_annonces_updated"));
    chargerBoutiques();
  };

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
            <h1 className="font-black text-[16px]">Boutiques</h1>
            <p className="text-[10px] text-gray-500">
              {filtered.length} boutique(s)
            </p>
          </div>
        </div>

        <div className="mt-3 relative">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une boutique, commune, quartier..."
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
              "px-3.5 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
              (filtre === "tout" ? "bg-black text-white" : "bg-white")
            }
          >
            Tout
          </button>
          <button
            type="button"
            onClick={() => setFiltre("vente-detail")}
            className={
              "px-3.5 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
              (filtre === "vente-detail" ? "bg-black text-white" : "bg-white")
            }
          >
            Vente en détail
          </button>
          {peutVoirGros ? (
            <button
              type="button"
              onClick={() => setFiltre("vente-gros")}
              className={
                "px-3.5 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
                (filtre === "vente-gros" ? "bg-black text-white" : "bg-white")
              }
            >
              Vente en gros et autres
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setFiltre("prestataire-service")}
            className={
              "px-3.5 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
              (filtre === "prestataire-service"
                ? "bg-black text-white"
                : "bg-white")
            }
          >
            Prestataire de service
          </button>
          <button
            type="button"
            onClick={() => setFiltre("recommande")}
            className={
              "px-3.5 py-2 rounded-full text-[11px] font-black border-2 whitespace-nowrap " +
              (filtre === "recommande" ? "bg-black text-white" : "bg-white")
            }
          >
            ⭐ Recommandées
          </button>
        </div>
      </header>

      <div className="p-4 space-y-3">
        {filtered.length === 0 ? (
          <div className="text-center py-12 bg-white border-2 border-dashed rounded-2xl">
            <p className="text-4xl">🏬</p>
            <p className="text-[13px] font-black mt-3">Aucune boutique</p>
            <Link
              href="/onboarding"
              className="mt-4 inline-block bg-black text-white px-6 py-3 rounded-full font-black text-[11px]"
            >
              Créer une boutique
            </Link>
          </div>
        ) : (
          filtered.map((b: any) => {
            const annoncesVisibles = !peutVoirGros
              ? b.annonces.filter((a: any) => !estOffreOuEspaceGros(a))
              : b.annonces;

            const prixList = annoncesVisibles
              .map((a: any) => Number(a.prixUSD || a.prix || 0))
              .filter((v: number) => v > 0);
            const prixMin = prixList.length > 0 ? Math.min(...prixList) : 0;

            const badgeCat =
              b.categorieBoutique === "prestataire-service"
                ? "Prestataire de service"
                : b.categorieBoutique === "vente-gros"
                ? "Vente en gros et autres"
                : "Vente en détail";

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
                        {badgeCat}
                      </span>
                      {b.recommandeParDG ? (
                        <span className="text-[9px] bg-yellow-400 px-2 py-0.5 rounded-full font-black">
                          ⭐ RECOMMANDÉ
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
                      {annoncesVisibles.length} annonce(s) •{" "}
                      {prixMin > 0
                        ? `Dès ${usd(prixMin)} / ${toCDFString(prixMin)}`
                        : "Sur demande"}
                    </p>
                  </div>
                  <span className="text-gray-400">›</span>
                </Link>

                {jeSuisDG ? (
                  <button
                    type="button"
                    onClick={() =>
                      toggleRecommandeBoutique(b.wa, Boolean(b.recommandeParDG))
                    }
                    className={
                      "w-full py-2 text-[10px] font-black border-t " +
                      (b.recommandeParDG ? "bg-yellow-100" : "bg-gray-50")
                    }
                  >
                    {b.recommandeParDG
                      ? "★ Retirer Recommandé"
                      : "☆ Recommander la boutique"}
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
