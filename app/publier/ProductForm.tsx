"use client";

import { useState, useEffect } from "react";
import {
  CATEGORIES_BOUTIQUES,
  normalizeCategorieBoutique,
  normalizeTypeCompte,
} from "@/lib/categories";
import { toCDFString } from "@/lib/paiement";

const INPUT =
  "w-full border rounded-xl p-3.5 text-[13px] outline-none focus:ring-2 focus:ring-black";

function sanitizeDecimal(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length <= 2) return cleaned;
  return `${parts[0]}.${parts.slice(1).join("")}`;
}

function readDesignPerso(): any {
  try {
    if (typeof window === "undefined") return {};
    const rawCfg = localStorage.getItem("wenze_config_publique");
    const rawTheme = localStorage.getItem("wenze_theme_design");
    const rawPub = localStorage.getItem("wenze_design_pub");
    const cfg = rawCfg ? JSON.parse(rawCfg) : {};
    const theme = rawTheme ? JSON.parse(rawTheme) : {};
    const pub = rawPub ? JSON.parse(rawPub) : {};
    return {
      couleurFond:
        theme?.bg || pub?.couleurFond || cfg?.couleurFond || "#FFFBF0",
      couleurBouton:
        theme?.btn || pub?.couleurBouton || cfg?.couleurBouton || "#000000",
      rayonCarte: pub?.rayonCarte || theme?.radius || "16px",
    };
  } catch {
    return {};
  }
}

export default function ProductForm({
  form,
  setField,
  setForm,
  prixNum,
  activites,
  role,
  estGros,
}: {
  form: any;
  setField: (key: string, value: any) => void;
  setForm: (fn: (f: any) => any) => void;
  prixNum: number;
  activites: any[];
  role?: string;
  estGros?: boolean;
}) {
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [generatingGroq, setGeneratingGroq] = useState(false);
  const [groqError, setGroqError] = useState("");

  useEffect(() => {
    const syncAll = () => setDesign(readDesignPerso());
    syncAll();
    window.addEventListener("wenze-design-update", syncAll);
    window.addEventListener("storage", syncAll);
    return () => {
      window.removeEventListener("wenze-design-update", syncAll);
      window.removeEventListener("storage", syncAll);
    };
  }, []);

  const typeCompte = normalizeTypeCompte(role || form?.typeCompte || "detail");
  const estGrossiste = typeCompte === "grossiste";
  const modeGros = Boolean(estGros ?? form?.typeAnnonce === "gros");
  const catCourante = normalizeCategorieBoutique(
    form?.categorieBoutique || form?.categorieId || "vente-detail"
  );

  const categoriesVisibles = CATEGORIES_BOUTIQUES.filter((c) => {
    if (c.id === "prestataire-service") return false;
    if (estGrossiste && c.id === "vente-detail") return false;
    return true;
  });

  const bgFond = design.couleurFond || "#FFFBF0";
  const couleurBtn = design.couleurBouton || "#111111";
  const rayonCarte = design.rayonCarte || "16px";

  const handleGenerateWithGroq = async () => {
    if (generatingGroq) return;
    setGeneratingGroq(true);
    setGroqError("");

    try {
      const zoneLabel =
        [form?.commune, form?.quartier, form?.province]
          .filter(Boolean)
          .join(", ") || "Kinshasa";

      const res = await fetch("/api/groq-texte", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titre: form?.titre || form?.title || "",
          categorie: catCourante,
          zone: zoneLabel,
          prix: form?.prix || prixNum || "",
          typeCompte,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setGroqError(data?.error || "Génération impossible");
        return;
      }

      setForm((prev: any) => ({
        ...prev,
        ...(data?.titre ? { titre: data.titre } : {}),
        ...(data?.description ? { description: data.description } : {}),
      }));
    } catch {
      setGroqError("Erreur lors de la génération du texte");
    } finally {
      setGeneratingGroq(false);
    }
  };

  return (
    <div
      className="border p-4 space-y-3 shadow-sm"
      style={{
        background: "var(--wenze-surface, #FFFFFF)",
        borderRadius: rayonCarte,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-black text-[13px]">
          {modeGros ? "🏭 Détails du produit gros" : "Détails du produit"}
        </p>

        <button
          type="button"
          onClick={() => void handleGenerateWithGroq()}
          disabled={generatingGroq}
          className="px-3 py-1.5 rounded-full text-white text-[10px] font-black disabled:opacity-50 shrink-0"
          style={{ background: couleurBtn }}
        >
          {generatingGroq ? "Génération..." : "✨ Générer texte (Groq)"}
        </button>
      </div>

      {groqError ? (
        <p className="text-[10px] font-bold text-red-600">{groqError}</p>
      ) : null}

      <input
        value={form.titre}
        onChange={(e: any) => setField("titre", e.target.value)}
        placeholder={modeGros ? "Titre * (ex : Riz 25 kg)" : "Titre *"}
        className={INPUT}
      />

      <textarea
        value={form.description}
        onChange={(e: any) => setField("description", e.target.value)}
        placeholder="Description..."
        rows={4}
        className={INPUT + " resize-none"}
      />

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] font-bold">
            {modeGros ? "Prix détail / pièce ($) *" : "Prix ($) *"}
          </label>
          <input
            value={form.prix}
            onChange={(e: any) =>
              setField("prix", sanitizeDecimal(e.target.value))
            }
            placeholder="0"
            inputMode="decimal"
            className={INPUT + " mt-1 font-black"}
          />
          <p className="text-[10px] text-gray-500 mt-1">
            {prixNum > 0
              ? `${prixNum}$ = ${toCDFString(prixNum)}`
              : toCDFString(0)}
          </p>
        </div>

        <div>
          <label className="text-[10px] font-bold">
            {modeGros ? "Stock (cartons)" : "Stock"}
          </label>
          <input
            value={form.stock}
            onChange={(e: any) =>
              setField("stock", e.target.value.replace(/[^0-9]/g, ""))
            }
            placeholder="1"
            inputMode="numeric"
            className={INPUT + " mt-1"}
          />
        </div>
      </div>

      {categoriesVisibles.length > 0 ? (
        <div>
          <label className="text-[10px] font-bold">Catégorie de boutique</label>
          <div className="mt-2 grid grid-cols-1 gap-2">
            {categoriesVisibles.map((c) => {
              const selected = catCourante === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setForm((f: any) => ({
                      ...f,
                      categorieBoutique: c.id,
                      categorieId: c.id,
                      activiteId: c.activites?.[0]?.id || c.id,
                    }));
                  }}
                  className={
                    "text-left p-3 rounded-xl border-2 text-[11px] font-bold " +
                    (selected
                      ? "text-white border-black"
                      : "bg-white border-gray-200")
                  }
                  style={selected ? { background: couleurBtn } : undefined}
                >
                  {c.icon} {c.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {activites.length > 0 ? (
        <div>
          <label className="text-[10px] font-bold">Activité</label>
          <div className="mt-2 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {activites.map((a: any) => {
              const selected = form.activiteId === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setField("activiteId", a.id)}
                  style={
                    selected
                      ? { background: couleurBtn, borderColor: couleurBtn }
                      : { background: bgFond }
                  }
                  className={
                    "text-[10px] px-2.5 py-1.5 rounded-full font-bold border " +
                    (selected ? "text-white" : "")
                  }
                >
                  {a.label || a.titre}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div>
        <label className="text-[10px] font-bold">Livraison</label>
        {estGrossiste ? (
          <select
            value={form.livraison}
            onChange={(e: any) => setField("livraison", e.target.value)}
            className={INPUT + " mt-1 bg-white"}
          >
            <option value="Retrait / Livraison Kinshasa">
              Retrait / Livraison Kinshasa
            </option>
            <option value="Retrait à l'entrepôt">
              Retrait à l&apos;entrepôt
            </option>
            <option value="Livraison gros - Kinshasa">
              Livraison gros - Kinshasa
            </option>
            <option value="Livraison RDC">Livraison RDC</option>
          </select>
        ) : (
          <input
            value={form.livraison}
            onChange={(e: any) => setField("livraison", e.target.value)}
            className={INPUT + " mt-1"}
          />
        )}
      </div>
    </div>
  );
}
