"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  getCategorieById,
  normalizeCategorie,
  normalizeTypeCompte,
  type TypeCompteWenze,
} from "@/lib/categories";
import { toCDFString, usd } from "@/lib/paiement";

export const dynamic = "force-dynamic";

const MAX_COMMANDES = 40;

type Order = {
  id: string;
  status: string;
  total: number;
  total_cdf?: number;
  totalUSD?: number;
  created_at: string;
  createdAt?: string;
  categorie_id?: string;
  categorieId?: string;
  categorieTitre?: string;
  titre?: string;
  title?: string;
  name?: string;
  photo?: string;
  vendeur_whatsapp?: string;
  ownerWhatsapp?: string;
  whatsapp?: string;
  user?: string;
  nomBoutique?: string;
  acheteur_whatsapp?: string;
  quantite?: number;
  qty?: number;
  typeAnnonce?: string;
  prixGros?: number;
  prixGrosUSD?: number;
  province?: string;
  commune?: string;
  quartier?: string;
  _sens?: "achat" | "vente";
};

function isSafeMedia(src: any): boolean {
  if (typeof src !== "string" || !src) return false;
  if (src.startsWith("data:video")) return false;
  if (src.startsWith("data:") && src.length > 200000) return false;
  return true;
}

function statusConfig(s: string) {
  const low = (s || "").toLowerCase();
  if (low.includes("paye") || low.includes("payé") || low === "paid") {
    return {
      label: "Payée",
      color: "bg-emerald-100 text-emerald-700 border-emerald-200",
    };
  }
  if (low.includes("livre") || low === "delivered") {
    return {
      label: "Livrée",
      color: "bg-blue-100 text-blue-700 border-blue-200",
    };
  }
  if (
    low.includes("cours") ||
    low === "pending" ||
    low === "en_attente"
  ) {
    return {
      label: "En cours",
      color: "bg-orange-100 text-orange-700 border-orange-200",
    };
  }
  if (low.includes("annule") || low === "cancelled") {
    return {
      label: "Annulée",
      color: "bg-red-100 text-red-700 border-red-200",
    };
  }
  return {
    label: s || "En attente",
    color: "bg-gray-100 text-gray-700 border-gray-200",
  };
}

function safeParseList(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatZoneCommande(o: Order): string {
  const parts = [
    o.commune || "",
    o.quartier ? `Q/ ${o.quartier}` : "",
    o.province && o.province !== "Kinshasa" ? o.province : "",
  ].filter(Boolean);
  return parts.join(" • ");
}

export default function MesCommandesPage() {
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<
    "all" | "pending" | "paid" | "delivered"
  >("all");
  const [sens, setSens] = useState<"achat" | "vente" | "tout">("achat");
  const [moi, setMoi] = useState<any>(null);

  const monTypeCompte: TypeCompteWenze = normalizeTypeCompte(
    moi?.typeCompte ||
      moi?.type_compte ||
      moi?.role ||
      (moi?.estGrossiste
        ? "grossiste"
        : moi?.estPrestataire
        ? "prestataire"
        : moi?.estVendeur
        ? "detail"
        : "acheteur")
  );
  const jeSuisDG =
    moi?.roleAdmin === "dg" ||
    String(moi?.role || "").toLowerCase() === "dg" ||
    Boolean(moi?.dgSessionActive);
  const jePeuxVoirGros = monTypeCompte === "grossiste" || jeSuisDG;
  const jePeuxVendre =
    monTypeCompte === "detail" ||
    monTypeCompte === "grossiste" ||
    monTypeCompte === "prestataire" ||
    jeSuisDG;

  const totalUSDOrder = useCallback(
    (o: Order): number => {
      const q = Math.max(1, Number(o.quantite ?? o.qty ?? 1));
      if (o.typeAnnonce === "gros" && jePeuxVoirGros) {
        const pg = Number(o.prixGrosUSD ?? o.prixGros ?? 0);
        if (pg > 0) return pg * q;
      }
      const baseUnit = Number(o.totalUSD ?? o.total ?? 0);
      return baseUnit > 0 ? baseUnit : 0;
    },
    [jePeuxVoirGros]
  );

  const formatTotalDouble = useCallback(
    (o: Order): string => {
      const montant = totalUSDOrder(o);
      if (montant <= 0) return "Prix sur demande";
      return `${usd(montant)} / ${toCDFString(montant)}`;
    },
    [totalUSDOrder]
  );

  useEffect(() => {
    try {
      if (typeof window === "undefined") return;

      const session: any = lireSession();
      const moiRawStr = localStorage.getItem("wenze_user");
      const moiRaw =
        session ||
        (() => {
          try {
            return moiRawStr ? JSON.parse(moiRawStr) : null;
          } catch {
            return null;
          }
        })();
      setMoi(moiRaw);

      const monWa = cle9(
        moiRaw?.ownerWhatsapp || moiRaw?.whatsapp || moiRaw?.telephone || ""
      );

      const raw =
        localStorage.getItem("wenze_commandes_list") ||
        localStorage.getItem("wenze_orders") ||
        "[]";
      const parsedList = JSON.parse(raw);
      const list = Array.isArray(parsedList) ? parsedList : [];

      const enriched: Order[] = list
        .map((o: any) => {
          const vendeurWa = cle9(
            o?.vendeur_whatsapp || o?.ownerWhatsapp || o?.whatsapp || ""
          );
          const acheteurWa = cle9(
            o?.acheteur_whatsapp ||
              o?.acheteurWa ||
              o?.buyerWa ||
              o?.clientWa ||
              o?.acheteur ||
              ""
          );
          const firstPhoto = Array.isArray(o?.images) ? o.images[0] : o?.photo;

          return {
            id: String(o?.id || o?.orderId || ""),
            status: o?.status || "en_attente",
            total: Number(o?.total ?? o?.totalUSD ?? o?.prix ?? 0),
            totalUSD: Number(o?.totalUSD ?? o?.total ?? 0),
            total_cdf: o?.total_cdf,
            created_at: o?.created_at || o?.createdAt || "",
            createdAt: o?.createdAt || o?.created_at || "",
            categorie_id: o?.categorie_id || o?.categorieId,
            categorieId: o?.categorieId || o?.categorie_id,
            categorieTitre: o?.categorieTitre,
            titre: o?.titre || o?.title || o?.name || "Commande",
            title: o?.title,
            name: o?.name,
            photo: isSafeMedia(firstPhoto) ? firstPhoto : "",
            vendeur_whatsapp: vendeurWa,
            ownerWhatsapp: vendeurWa,
            whatsapp: o?.whatsapp,
            user: o?.user || o?.nomBoutique || "Boutique",
            nomBoutique: o?.nomBoutique || o?.user,
            acheteur_whatsapp: acheteurWa,
            quantite: Math.max(1, Number(o?.quantite ?? o?.qty ?? 1)),
            qty: Math.max(1, Number(o?.qty ?? o?.quantite ?? 1)),
            typeAnnonce: o?.typeAnnonce,
            prixGros: Number(o?.prixGros ?? o?.prixGrosUSD ?? 0),
            prixGrosUSD: Number(o?.prixGrosUSD ?? o?.prixGros ?? 0),
            province: o?.province || "",
            commune: o?.commune || "",
            quartier: o?.quartier || "",
            _sens: vendeurWa && monWa && vendeurWa === monWa ? "vente" : "achat",
          };
        })
        .filter((o: Order) => {
          if (!monWa) return false;
          const vendeurWa = cle9(o.vendeur_whatsapp || "");
          const acheteurWa = cle9(o.acheteur_whatsapp || "");
          if (!acheteurWa && !vendeurWa) return false;
          return vendeurWa === monWa || acheteurWa === monWa;
        })
        .sort(
          (a: any, b: any) =>
            new Date(b.created_at || b.createdAt || 0).getTime() -
            new Date(a.created_at || a.createdAt || 0).getTime()
        )
        .slice(0, MAX_COMMANDES);

      setOrders(enriched);
    } catch {
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const filtered = useMemo(() => {
    let list = orders;
    if (sens !== "tout") {
      list = list.filter((o) => o._sens === sens);
    }
    if (filterStatus !== "all") {
      list = list.filter((o) => {
        const s = (o.status || "").toLowerCase();
        if (filterStatus === "pending") {
          return (
            s.includes("attente") || s.includes("cours") || s === "pending"
          );
        }
        if (filterStatus === "paid") {
          return s.includes("paye") || s.includes("payé") || s === "paid";
        }
        if (filterStatus === "delivered") {
          return s.includes("livre") || s === "delivered";
        }
        return true;
      });
    }
    if (!search.trim()) return list;
    const q = search.toLowerCase().trim();
    const qWa = cle9(q);
    return list.filter(
      (o) =>
        (o.titre || o.title || o.name || "").toLowerCase().includes(q) ||
        (o.user || o.nomBoutique || "").toLowerCase().includes(q) ||
        (o.commune || "").toLowerCase().includes(q) ||
        (o.province || "").toLowerCase().includes(q) ||
        (qWa &&
          cle9(o.ownerWhatsapp || o.vendeur_whatsapp || "").includes(qWa))
    );
  }, [orders, search, filterStatus, sens]);

  const stats = useMemo(
    () => ({
      all: orders.length,
      pending: orders.filter((o) => {
        const s = (o.status || "").toLowerCase();
        return (
          s.includes("attente") || s.includes("cours") || s === "pending"
        );
      }).length,
      paid: orders.filter((o) => {
        const s = (o.status || "").toLowerCase();
        return s.includes("paye") || s.includes("payé");
      }).length,
      delivered: orders.filter((o) => {
        const s = (o.status || "").toLowerCase();
        return s.includes("livre") || s === "delivered";
      }).length,
    }),
    [orders]
  );

  const nbAchats = useMemo(
    () => orders.filter((o) => o._sens === "achat").length,
    [orders]
  );
  const nbVentes = useMemo(
    () => orders.filter((o) => o._sens === "vente").length,
    [orders]
  );

  if (loading) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6">
        <div className="h-20 bg-white border rounded-2xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-24">
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center font-black shrink-0"
          >
            ←
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-[16px] truncate">Mes Commandes</h1>
          </div>
          <span className="text-[10px] bg-black text-white px-2.5 py-1 rounded-full font-bold shrink-0">
            {filtered.length}
          </span>
        </div>

        {jePeuxVendre ? (
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setSens("achat")}
              className={`flex-1 py-2 rounded-full font-black text-[11px] border-2 ${
                sens === "achat"
                  ? "bg-black text-white border-black"
                  : "bg-white border-gray-200"
              }`}
            >
              🛒 Achats • {nbAchats}
            </button>
            <button
              type="button"
              onClick={() => setSens("vente")}
              className={`flex-1 py-2 rounded-full font-black text-[11px] border-2 ${
                sens === "vente"
                  ? "bg-black text-white border-black"
                  : "bg-white border-gray-200"
              }`}
            >
              💰 Ventes • {nbVentes}
            </button>
            <button
              type="button"
              onClick={() => setSens("tout")}
              className={`px-3.5 py-2 rounded-full font-black text-[11px] border-2 ${
                sens === "tout"
                  ? "bg-black text-white border-black"
                  : "bg-white border-gray-200"
              }`}
            >
              Tout
            </button>
          </div>
        ) : null}

        <div className="mt-3 relative">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher..."
            className="w-full bg-gray-100 rounded-2xl py-2.5 px-4 pl-10 text-sm outline-none focus:ring-2 focus:ring-black"
          />
          <span className="absolute left-3.5 top-2.5">🔍</span>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5">
          {[
            { id: "all", label: `Tous • ${stats.all}` },
            { id: "pending", label: `En cours • ${stats.pending}` },
            { id: "paid", label: `Payées • ${stats.paid}` },
            { id: "delivered", label: `Livrées • ${stats.delivered}` },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilterStatus(c.id as any)}
              className={`whitespace-nowrap py-1.5 px-3.5 rounded-full font-black text-[11px] border-2 ${
                filterStatus === c.id
                  ? "bg-black text-white border-black"
                  : "bg-white border-gray-200"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </header>

      <div className="p-3 space-y-3">
        {filtered.length === 0 ? (
          <div className="mt-6 bg-white border-2 border-dashed rounded-2xl p-8 text-center">
            <p className="text-3xl">📦</p>
            <p className="font-black mt-2 text-[13px]">Aucune commande</p>
            <Link
              href="/"
              className="mt-4 inline-block bg-black text-white px-6 py-2.5 rounded-full font-black text-[12px]"
            >
              Accueil
            </Link>
          </div>
        ) : (
          filtered.map((o) => {
            const st = statusConfig(o.status);
            const catId = normalizeCategorie(
              o.categorieId || o.categorie_id || "commerces-services"
            );
            const catObj = getCategorieById(catId) as any;
            const wa = cle9(
              o.ownerWhatsapp || o.vendeur_whatsapp || o.whatsapp || ""
            );
            const estGros = o.typeAnnonce === "gros";
            const totalLabel = formatTotalDouble(o);
            const zoneLabel = formatZoneCommande(o);

            return (
              <div
                key={o.id}
                className="bg-white border rounded-2xl overflow-hidden shadow-2xs"
              >
                <div className="p-3 flex gap-3">
                  <Link
                    href={`/produit/${encodeURIComponent(o.id)}`}
                    className="w-[68px] h-[68px] bg-gray-50 rounded-xl flex items-center justify-center overflow-hidden shrink-0"
                  >
                    {o.photo ? (
                      <img
                        src={o.photo}
                        alt={o.titre || "Commande"}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-2xl">{catObj?.icon || "📦"}</span>
                    )}
                  </Link>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-[13px] truncate">
                        {o.titre || o.title || o.name}
                      </p>
                      <span
                        className={`text-[9px] px-2 py-0.5 rounded-full border font-bold shrink-0 ${st.color}`}
                      >
                        {st.label}
                      </span>
                    </div>

                    <p className="text-[11px] text-gray-500 truncate mt-0.5">
                      {o.user || o.nomBoutique || "Boutique"} • Qté{" "}
                      {o.quantite || 1}
                    </p>

                    {zoneLabel ? (
                      <p className="text-[10px] text-gray-400 truncate mt-0.5">
                        {zoneLabel}
                      </p>
                    ) : null}
                    <p className="font-black text-[12px] mt-1">{totalLabel}</p>

                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {estGros ? (
                        <span className="text-[9px] bg-orange-500 text-white px-2 py-0.5 rounded-full font-black">
                          GROS
                        </span>
                      ) : null}
                      <span className="text-[9px] bg-gray-100 px-2 py-0.5 rounded-full font-bold">
                        {o._sens === "vente" ? "VENTE" : "ACHAT"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-3 pb-3 flex gap-2">
                  {wa ? (
                    <a
                      href={`https://wa.me/${wa}?text=${encodeURIComponent(
                        `Bonjour ${
                          o.user || "Boutique"
                        }, suivi commande #${o.id} — "${o.titre}" (${totalLabel})`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 bg-[#25D366] text-white text-[11px] font-black py-2 rounded-full flex justify-center"
                    >
                      WhatsApp
                    </a>
                  ) : null}
                  <Link
                    href={`/produit/${encodeURIComponent(o.id)}`}
                    className="px-4 bg-gray-100 text-[11px] font-bold py-2 rounded-full flex items-center"
                  >
                    Voir
                  </Link>
                </div>
              </div>
            );
          })
        )}
      </div>

      <nav className="fixed bottom-0 max-w-[430px] w-full bg-white border-t flex justify-around py-2 text-[10px] z-30">
        <Link href="/" className="flex flex-col items-center gap-0.5 text-gray-500">
          <span className="text-[16px]">🏠</span>Accueil
        </Link>
        <Link href="/market" className="flex flex-col items-center gap-0.5 text-gray-500">
          <span className="text-[16px]">🏪</span>Marché
        </Link>
        <Link href="/mes-commandes" className="font-black text-black flex flex-col items-center gap-0.5">
          <span className="text-[16px]">📦</span>Commandes
        </Link>
        <Link href="/boutiques" className="flex flex-col items-center gap-0.5 text-gray-500">
          <span className="text-[16px]">🏬</span>Boutiques
        </Link>
        <Link href="/profil" className="flex flex-col items-center gap-0.5 text-gray-500">
          <span className="text-[16px]">👤</span>Profil
        </Link>
      </nav>
    </div>
  );
}
