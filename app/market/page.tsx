"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  MAX_ANNONCES_ACTIVES,
  toCDFString,
  usd,
  isCompteCache,
  checkFreemiumWenze,
} from "@/lib/paiement";
import {
  CATEGORIES_BOUTIQUES,
  getCategorieBoutiqueById,
  normalizeCategorieBoutique,
  normalizeTypeCompte,
  peutAccederAuMarche,
  isBoutiquePublique,
  type MarcheWenzeId,
} from "@/lib/categories";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

type Product = {
  id: string;
  titre: string;
  title?: string;
  name?: string;
  prix: number;
  prixUSD?: number;
  price?: number;
  typeAnnonce?: string;
  prixGros?: number;
  prixGrosUSD?: number;
  uniteGros?: string;
  categorieBoutique: string;
  categorieId: string;
  categorieTitre?: string;
  province?: string;
  commune?: string;
  quartier?: string;
  avenue?: string;
  pays?: string;
  photo?: string;
  images?: string[];
  user?: string;
  ownerWhatsapp?: string;
  whatsapp?: string;
  userId?: string;
  createdAt?: string;
  _isPaye?: boolean;
  _palierId?: string;
  _jours?: number;
  _scoreLogistique?: number;
};

function estCompteAcheteurPur(u: any): boolean {
  if (!u || typeof u !== "object") return false;
  if (isBoutiquePublique(u)) return false;
  return normalizeTypeCompte(u?.typeCompte || u?.type_compte || u?.role) === "acheteur";
}

function estOffreGros(item: any): boolean {
  const t = String(
    item?.typeAnnonce ||
      item?.typeOffre ||
      item?.type_annonce ||
      item?.categorieBoutique ||
      item?.typeCompte ||
      item?.role ||
      ""
  )
    .trim()
    .toLowerCase();
  return (
    t === "gros" ||
    t === "vente-gros" ||
    t.includes("grossiste") ||
    t.includes("b2b")
  );
}

function isAnnonceVisibleMarket(a: any): boolean {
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

function formatZoneProduit(p: Product): string {
  const parts = [
    p.commune || "Kinshasa",
    p.quartier ? `Q/ ${p.quartier}` : "",
    p.province && p.province !== "Kinshasa" ? p.province : "",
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

export default function MarketPage() {
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [marcheActif, setMarcheActif] = useState<"all" | MarcheWenzeId>("all");
  const [user, setUser] = useState<any>(null);

  const monTypeCompte = normalizeTypeCompte(
    user?.typeCompte || user?.type_compte || user?.role
  );
  const monRole = String(user?.role || "client").toLowerCase();
  const jeSuisDG =
    user?.roleAdmin === "dg" ||
    monRole === "dg" ||
    Boolean(user?.dgSessionActive);
  const accesMarcheGros = peutAccederAuMarche(
    monTypeCompte,
    "marche-gros",
    jeSuisDG
  );

  const chargerMarket = useCallback(() => {
    try {
      if (typeof window === "undefined") return;
      const session: any = lireSession();
      const currentUser =
        session ||
        (() => {
          try {
            const rawUser = localStorage.getItem("wenze_user");
            return rawUser ? JSON.parse(rawUser) : null;
          } catch {
            return null;
          }
        })();
      setUser(currentUser);

      const raw = localStorage.getItem("wenze_annonces_list");
      const parsedList = raw ? JSON.parse(raw) : [];
      const list = (Array.isArray(parsedList) ? parsedList : [])
        .filter((a: any) => isAnnonceVisibleMarket(a))
        .slice(0, PLAFOND_ACTIVES);

      const allUsersRaw = localStorage.getItem("wenze_all_users") || "[]";
      const allUsers = JSON.parse(allUsersRaw);
      const userMap = new Map<string, any>();
      if (Array.isArray(allUsers)) {
        for (const u of allUsers) {
          const wa = cle9(u?.ownerWhatsapp || u?.whatsapp || u?.telephone || "");
          if (wa) userMap.set(wa, u);
        }
      }

      const typeCourant = normalizeTypeCompte(
        currentUser?.typeCompte || currentUser?.type_compte || currentUser?.role
      );
      const roleCourant = String(currentUser?.role || "client").toLowerCase();
      const dgCourant =
        currentUser?.roleAdmin === "dg" ||
        roleCourant === "dg" ||
        Boolean(currentUser?.dgSessionActive);
      const peutVoirGros = peutAccederAuMarche(
        typeCourant,
        "marche-gros",
        dgCourant
      );

      const prods: Product[] = list
        .filter((a: any) => !(!peutVoirGros && estOffreGros(a)))
        .map((a: any) => {
          const prixVal = Number(a.prixUSD ?? a.prix ?? a.price ?? 0);
          const rawImgs: string[] = Array.isArray(a.images)
            ? a.images
            : a.photo
            ? [a.photo]
            : [];
          const catBoutique = normalizeCategorieBoutique(
            a.categorieBoutique ||
              a.categorieId ||
              a.categorie ||
              a.typeAnnonce
          );
          return {
            id: String(a.id || a.annonceId || ""),
            titre: a.titre || a.title || a.name || "Article",
            title: a.title,
            name: a.name,
            prix: prixVal,
            prixUSD: prixVal,
            price: a.price,
            typeAnnonce: a.typeAnnonce,
            prixGros: Number(a.prixGrosUSD ?? a.prixGros ?? 0),
            prixGrosUSD: Number(a.prixGrosUSD ?? a.prixGros ?? 0),
            uniteGros: a.uniteGros || "carton",
            categorieBoutique: catBoutique,
            categorieId: catBoutique,
            categorieTitre: a.categorieTitre,
            province: a.province || "Kinshasa",
            commune: a.commune || "Kinshasa",
            quartier: a.quartier || "",
            avenue: a.avenue || "",
            pays: a.pays || "RD Congo",
            photo: rawImgs[0] || a.photo,
            images: rawImgs.slice(0, 3),
            user:
              a.user ||
              a.nomBoutique ||
              a.boutiqueName ||
              a.ownerName ||
              "Boutique",
            ownerWhatsapp: a.ownerWhatsapp || a.whatsapp || a.userId,
            whatsapp: a.whatsapp || a.ownerWhatsapp,
            userId: a.userId,
            createdAt: a.createdAt || a.created_at,
          };
        });

      const final = prods
        .filter((p) => {
          const wa = cle9(p.ownerWhatsapp || p.whatsapp || p.userId || "");
          const u = userMap.get(wa);
          if (u && estCompteAcheteurPur(u)) return false;
          try {
            if (u && typeof isCompteCache === "function" && isCompteCache(u)) {
              return false;
            }
          } catch {}
          return true;
        })
        .map((p) => {
          try {
            const wa = cle9(p.ownerWhatsapp || p.whatsapp || p.userId || "");
            const u = userMap.get(wa) || {
              ownerWhatsapp: wa,
              createdAt: p.createdAt,
              id: wa,
            };
            const ab = checkFreemiumWenze(u, 0);
            return {
              ...p,
              _isPaye: Boolean(ab?.isPaye),
              _palierId: ab?.palierId || (ab?.isPaye ? "ACTIF" : "FREEMIUM"),
              _jours: ab?.joursRestants || 0,
              _scoreLogistique: calculerScoreLogistique(p, currentUser),
            };
          } catch {
            return {
              ...p,
              _isPaye: false,
              _palierId: "FREEMIUM",
              _jours: 0,
              _scoreLogistique: calculerScoreLogistique(p, currentUser),
            };
          }
        })
        .sort((a: any, b: any) => {
          if (a._isPaye && !b._isPaye) return -1;
          if (!a._isPaye && b._isPaye) return 1;
          if ((a._scoreLogistique || 3) !== (b._scoreLogistique || 3)) {
            return (a._scoreLogistique || 3) - (b._scoreLogistique || 3);
          }
          return (
            new Date(b.createdAt || 0).getTime() -
            new Date(a.createdAt || 0).getTime()
          );
        })
        .slice(0, PLAFOND_ACTIVES);

      setProducts(final);
    } catch {
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    chargerMarket();
    if (typeof window === "undefined") return;
    const onSync = () => chargerMarket();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze_annonces_updated", onSync);
    };
  }, [chargerMarket]);

  const formatPrixDouble = (p: Product) => {
    const estGros = estOffreGros(p);
    const peutVoirGros = estGros && accesMarcheGros;
    const montantUSD = peutVoirGros
      ? Number(p.prixGrosUSD || p.prixGros || p.prixUSD || p.prix || 0)
      : Number(p.prixUSD || p.prix || p.price || 0);
    if (montantUSD <= 0) return "Prix sur demande";
    return `${usd(montantUSD)} / ${toCDFString(montantUSD)}`;
  };

  const filtered = useMemo(() => {
    let list = products;
    if (marcheActif !== "all") {
      list = list.filter((p) => {
        const catObj = getCategorieBoutiqueById(p.categorieBoutique);
        return catObj.marche === marcheActif;
      });
    }
    if (!search.trim()) return list;
    const q = search.toLowerCase().trim();
    const qWa = cle9(q);
    return list.filter(
      (p) =>
        (p.titre || p.title || p.name || "").toLowerCase().includes(q) ||
        (p.categorieTitre || "").toLowerCase().includes(q) ||
        (p.province || "").toLowerCase().includes(q) ||
        (p.commune || "").toLowerCase().includes(q) ||
        (p.quartier || "").toLowerCase().includes(q) ||
        (p.avenue || "").toLowerCase().includes(q) ||
        (p.pays || "").toLowerCase().includes(q) ||
        (p.user || "").toLowerCase().includes(q) ||
        (qWa && cle9(p.ownerWhatsapp || "").includes(qWa))
    );
  }, [products, search, marcheActif]);

  if (loading) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6">
        <div className="h-24 bg-white border rounded-2xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-24">
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center font-black"
          >
            ←
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-[16px] truncate">Marché</h1>
            <p className="text-[10px] text-gray-500 truncate">
              {filtered.length} annonce(s)
            </p>
          </div>
          <Link
            href="/onboarding"
            className="w-10 h-10 bg-black rounded-full flex items-center justify-center text-white font-black shrink-0"
          >
            +
          </Link>
        </div>

        <div className="mt-3 relative">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher produit, boutique, quartier, commune..."
            className="w-full bg-gray-100 rounded-2xl py-3.5 px-5 pl-11 text-sm outline-none focus:ring-2 focus:ring-black"
          />
          <span className="absolute left-4 top-3.5">🔍</span>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setMarcheActif("all")}
            className={`whitespace-nowrap py-2 px-3.5 rounded-full font-black text-[11px] border-2 ${
              marcheActif === "all"
                ? "bg-black text-white border-black"
                : "bg-white border-gray-200"
            }`}
          >
            Tout
          </button>
          <button
            type="button"
            onClick={() => setMarcheActif("marche-detail")}
            className={`whitespace-nowrap py-2 px-3.5 rounded-full font-black text-[11px] border-2 ${
              marcheActif === "marche-detail"
                ? "bg-black text-white border-black"
                : "bg-white border-gray-200"
            }`}
          >
            Vente en détail
          </button>
          {accesMarcheGros ? (
            <button
              type="button"
              onClick={() => setMarcheActif("marche-gros")}
              className={`whitespace-nowrap py-2 px-3.5 rounded-full font-black text-[11px] border-2 ${
                marcheActif === "marche-gros"
                  ? "bg-black text-white border-black"
                  : "bg-white border-gray-200"
              }`}
            >
              Grossistes et autres
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setMarcheActif("marche-services")}
            className={`whitespace-nowrap py-2 px-3.5 rounded-full font-black text-[11px] border-2 ${
              marcheActif === "marche-services"
                ? "bg-black text-white border-black"
                : "bg-white border-gray-200"
            }`}
          >
            Services
          </button>
        </div>
      </header>

      <div className="p-3">
        {filtered.length === 0 ? (
          <div className="mt-6 bg-white border-2 border-dashed rounded-2xl p-8 text-center">
            <p className="text-4xl">🏪</p>
            <p className="font-black mt-2 text-[13px]">
              {search ? `Aucun résultat pour "${search}"` : "Aucune annonce"}
            </p>
            <Link
              href="/onboarding"
              className="mt-4 inline-block bg-black text-white px-6 py-3 rounded-full font-black text-[12px]"
            >
              Ouvrir une boutique
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 mt-2">
            {filtered.map((p) => {
              const catObj = getCategorieBoutiqueById(p.categorieBoutique);
              const prixLabel = formatPrixDouble(p);
              const waTarget = cle9(p.ownerWhatsapp || p.whatsapp || "");
              const estGros = estOffreGros(p);

              const waMsg = `Bonjour ${
                p.user || "Boutique"
              }, je vous contacte depuis Wenze Wenze concernant "${
                p.titre
              }" (${prixLabel}).`;

              return (
                <div
                  key={p.id}
                  className="border rounded-2xl overflow-hidden bg-white shadow-sm hover:shadow-md transition flex flex-col"
                >
                  <Link
                    href={`/produit/${encodeURIComponent(p.id)}`}
                    className="block w-full aspect-[4/3] bg-gray-50 flex items-center justify-center overflow-hidden relative"
                  >
                    {p.photo || p.images?.[0] ? (
                      <img
                        src={p.photo || p.images?.[0]}
                        alt={p.titre}
                        className="max-w-full max-h-full object-cover w-full h-full"
                      />
                    ) : (
                      <span className="text-3xl">{catObj.icon}</span>
                    )}

                    <span className="absolute top-2 left-2 text-[8px] bg-black/75 text-white px-2 py-1 rounded-full font-bold">
                      {p._isPaye
                        ? `${p._palierId} • ${p._jours}j`
                        : "FREEMIUM"}
                    </span>

                    <span className="absolute bottom-2 left-2 text-[8px] bg-white/95 px-2 py-0.5 rounded-full font-bold">
                      {catObj.icon} {catObj.titreCourt}
                    </span>
                  </Link>

                  <div className="p-2.5 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="font-bold text-black text-[12px] truncate">
                        {p.titre || p.name}
                      </p>
                      <p className="text-[11px] font-black text-orange-600 mt-0.5">
                        {prixLabel}
                      </p>
                      {estGros && !accesMarcheGros ? (
                        <p className="text-[9px] text-gray-500">
                          Tarif gros réservé
                        </p>
                      ) : null}
                      <p className="text-[9px] text-gray-400 truncate mt-0.5">
                        {p.user || "Boutique"} • {formatZoneProduit(p)}
                      </p>
                    </div>

                    {waTarget ? (
                      <a
                        href={`https://wa.me/${waTarget}?text=${encodeURIComponent(
                          waMsg
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 w-full bg-[#25D366] text-white text-[11px] font-black py-2.5 rounded-full flex justify-center"
                      >
                        💬 WhatsApp
                      </a>
                    ) : (
                      <Link
                        href={`/produit/${encodeURIComponent(p.id)}`}
                        className="mt-2 w-full bg-black text-white text-[11px] font-black py-2.5 rounded-full flex justify-center"
                      >
                        Voir l&apos;article
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-8 bg-white border rounded-2xl p-4">
          <p className="font-black text-[12px]">Catégories de boutiques</p>
          <div className="mt-3 grid grid-cols-1 gap-2 text-[10px]">
            {CATEGORIES_BOUTIQUES.map((c) => (
              <Link
                key={c.id}
                href={`/boutiques`}
                className="p-3 rounded-xl border bg-gray-50 hover:bg-black hover:text-white transition flex items-center justify-between"
              >
                <span className="font-black text-[12px]">
                  {c.icon} {c.label}
                </span>
                <span className="text-[10px] opacity-75">→</span>
              </Link>
            ))}
          </div>
        </div>
      </div>

      <nav className="fixed bottom-0 max-w-[430px] w-full bg-white/95 backdrop-blur border-t flex justify-around py-2.5 text-[10px] z-30">
        <Link
          href="/"
          className="flex flex-col items-center gap-0.5 text-gray-500"
        >
          <span className="text-[18px]">🏠</span>Accueil
        </Link>
        <Link
          href="/market"
          className="font-black text-black flex flex-col items-center gap-0.5"
        >
          <span className="text-[18px]">🏪</span>Marché
        </Link>
        <Link
          href="/acheteur"
          className="flex flex-col items-center gap-0.5 text-gray-500"
        >
          <span className="text-[18px]">👤</span>Acheteur
        </Link>
        <Link
          href="/boutiques"
          className="flex flex-col items-center gap-0.5 text-gray-500"
        >
          <span className="text-[18px]">🏬</span>Boutiques
        </Link>
        <Link
          href="/panier"
          className="flex flex-col items-center gap-0.5 text-gray-500"
        >
          <span className="text-[18px]">🛒</span>Panier
        </Link>
      </nav>
    </div>
  );
}
