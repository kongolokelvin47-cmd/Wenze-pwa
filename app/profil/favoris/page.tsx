"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toCDFString, usd } from "@/lib/paiement";

export default function ProfilFavorisPage() {
  const [favoris, setFavoris] = useState<any[]>([]);

  useEffect(() => {
    try {
      if (typeof window === "undefined") return;
      const raw =
        localStorage.getItem("wenze_favoris") ||
        localStorage.getItem("wenze_favorites") ||
        "[]";
      const parsed = JSON.parse(raw);
      setFavoris(Array.isArray(parsed) ? parsed : []);
    } catch {
      setFavoris([]);
    }
  }, []);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-20">
      <header className="sticky top-0 bg-white border-b p-4 flex items-center gap-3">
        <Link
          href="/profil"
          className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center font-black"
        >
          ←
        </Link>
        <h1 className="font-black text-[15px]">♥️ Mes favoris</h1>
      </header>

      <div className="p-4 space-y-3">
        {favoris.length === 0 ? (
          <div className="bg-white border rounded-2xl p-6 text-center space-y-2">
            <p className="font-black text-[13px]">Aucun favori enregistré</p>
            <Link
              href="/market"
              className="inline-block mt-2 bg-black text-white px-4 py-2 rounded-full text-[11px] font-black"
            >
              Explorer le marché
            </Link>
          </div>
        ) : (
          favoris.map((item: any, idx: number) => {
            const prix = Number(item?.prixUSD ?? item?.prix ?? 0);
            const id = String(item?.id || item?.annonceId || idx);
            return (
              <Link
                key={id}
                href={`/produit/${encodeURIComponent(id)}`}
                className="block bg-white border rounded-2xl p-3.5"
              >
                <p className="font-black text-[13px] truncate">
                  {item?.titre || item?.title || "Annonce"}
                </p>
                <p className="text-[11px] text-gray-600 mt-1">
                  {prix > 0
                    ? `${usd(prix)} / ${toCDFString(prix)}`
                    : "Sur demande"}
                </p>
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
