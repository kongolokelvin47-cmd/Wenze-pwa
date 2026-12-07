"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CATEGORIES_BOUTIQUES, normalizeCategorieBoutique } from "@/lib/categories";
import { toCDFString, usd } from "@/lib/paiement";

function readAnnonces(): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = JSON.parse(localStorage.getItem("wenze_annonces_list") || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((a: any) => a && a.is_visible !== false && a.masque !== true)
      .map((a: any) => ({
        ...a,
        categorieBoutique: normalizeCategorieBoutique(
          a.categorieBoutique || a.categorieId || a.categorie || "vente-detail"
        ),
      }))
      .sort((a: any, b: any) => {
        const sa = (a.recommandeParDG ? 4 : 0) + (a.isPayant ? 1 : 0);
        const sb = (b.recommandeParDG ? 4 : 0) + (b.isPayant ? 1 : 0);
        return sb - sa;
      });
  } catch {
    return [];
  }
}

export default function RecommandationsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [filtreCat, setFiltreCat] = useState<string>("all");

  useEffect(() => {
    setItems(readAnnonces());
  }, []);

  const visibles = useMemo(() => {
    if (filtreCat === "all") return items;
    return items.filter((a) => a.categorieBoutique === filtreCat);
  }, [items, filtreCat]);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-20">
      <header className="sticky top-0 z-10 bg-white border-b p-4 space-y-2.5">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center font-black"
          >
            ←
          </Link>
          <h1 className="font-black text-[15px]">
            🛍️ Recommandations ({visibles.length})
          </h1>
        </div>

        <select
          value={filtreCat}
          onChange={(e) => setFiltreCat(e.target.value)}
          aria-label="Filtrer les recommandations"
          className="w-full border rounded-xl px-3 py-2 text-[11px] font-bold bg-[#FFFBF0]"
        >
          <option value="all">Toutes les catégories</option>
          {CATEGORIES_BOUTIQUES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon} {c.label}
            </option>
          ))}
        </select>
      </header>

      <div className="p-4 space-y-3">
        {visibles.length === 0 ? (
          <div className="bg-white border rounded-2xl p-6 text-center space-y-2">
            <p className="font-black text-[13px]">Aucune recommandation</p>
            <Link
              href="/"
              className="inline-block mt-2 bg-black text-white px-4 py-2 rounded-full text-[11px] font-black"
            >
              Retour à l&apos;accueil
            </Link>
          </div>
        ) : (
          visibles.map((item: any, idx: number) => {
            const prix = Number(item?.prixUSD ?? item?.prix ?? 0);
            const id = String(item?.id ?? item?.annonceId ?? idx);
            const zone =
              [item?.commune, item?.province].filter(Boolean).join(" • ") ||
              "Kinshasa";
            return (
              <Link
                key={id}
                href={`/produit/${encodeURIComponent(id)}`}
                className="block bg-white border rounded-2xl p-3.5 hover:border-black transition"
              >
                <p className="font-black text-[13px] truncate">
                  {item?.titre || item?.title || "Annonce"}
                </p>
                <p className="text-[11px] text-gray-600 mt-1">
                  {prix > 0
                    ? `${usd(prix)} / ${toCDFString(prix)}`
                    : "Sur demande"}
                </p>
                <p className="text-[10px] text-gray-400 mt-0.5">📍 {zone}</p>
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
