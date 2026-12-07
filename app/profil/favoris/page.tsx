"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toCDFString, usd } from "@/lib/paiement";

function readArray(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function ProfilFavorisPage() {
  const [favoris, setFavoris] = useState<any[]>([]);

  useEffect(() => {
    const objets = readArray("wenze_favoris");
    const ids = readArray("wenze_favoris_ids").map((id) => String(id));
    const annonces = readArray("wenze_annonces_list");

    const vus = new Set<string>();
    const resultat: any[] = [];

    for (const item of objets) {
      if (!item) continue;
      const id = String(item?.id ?? item?.annonceId ?? "");
      if (id && vus.has(id)) continue;
      if (id) vus.add(id);
      resultat.push(item);
    }

    for (const id of ids) {
      if (vus.has(id)) continue;
      const trouvée = annonces.find((a: any) => String(a?.id) === id);
      if (trouvée) {
        vus.add(id);
        resultat.push(trouvée);
      }
    }

    setFavoris(resultat);
  }, []);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-20">
      <header className="sticky top-0 z-10 bg-white border-b p-4 flex items-center gap-3">
        <Link
          href="/profil"
          className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center font-black"
        >
          ←
        </Link>
        <h1 className="font-black text-[15px]">♥️ Mes favoris ({favoris.length})</h1>
      </header>

      <div className="p-4 space-y-3">
        {favoris.length === 0 ? (
          <div className="bg-white border rounded-2xl p-6 text-center space-y-2">
            <p className="font-black text-[13px]">Aucun favori enregistré</p>
            <p className="text-[11px] text-gray-500">
              Touchez le cœur sur une annonce pour la retrouver ici.
            </p>
            <Link
              href="/"
              className="inline-block mt-2 bg-black text-white px-4 py-2 rounded-full text-[11px] font-black"
            >
              Découvrir les annonces
            </Link>
          </div>
        ) : (
          favoris.map((item: any, idx: number) => {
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
