"use client";

import { useRef } from "react";
import Link from "next/link";
import { FREEMIUM, toCDFString } from "@/lib/paiement";
import {
  MAX_PHOTOS,
  compressImage,
  appendJournalActivite,
  pousserVersDgPrive,
  getUser,
} from "./helpers";

export function StatusBanners({
  ab,
  isEditMode,
}: {
  ab: any;
  isEditMode: boolean;
}) {
  if (!ab || isEditMode) return null;

  if (ab.isCache) {
    return (
      <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-4 space-y-2">
        <p className="font-black text-[13px] text-red-800">
          🔒 Compte en cache / masqué
        </p>
        <p className="text-[11px] text-red-700 leading-relaxed">
          {ab.message ||
            "Votre compte ou quota est actuellement restreint. Activez un ticket pour reprendre la publication."}
        </p>
        <Link
          href="/abonnement?msg=cache"
          className="inline-block bg-black text-white px-4 py-2 rounded-full text-[11px] font-black"
        >
          Voir les tickets / abonnements →
        </Link>
      </div>
    );
  }

  if (!ab.peutPublier) {
    return (
      <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-2">
        <p className="font-black text-[13px] text-amber-900">
          ⚠️ Quota de publication atteint
        </p>
        <p className="text-[11px] text-amber-800 leading-relaxed">
          {ab.message ||
            `Offre gratuite : ${FREEMIUM?.maxImages || 3} images max / ${
              FREEMIUM?.dureeJours || 30
            } jours. Ticket dès 5$ (${toCDFString(5)}).`}
        </p>
        <Link
          href="/abonnement"
          className="inline-block bg-black text-white px-4 py-2 rounded-full text-[11px] font-black"
        >
          Recharger mes places →
        </Link>
      </div>
    );
  }

  return (
    <div
      className="border rounded-2xl p-3.5 flex items-center justify-between gap-2"
      style={{ background: "var(--wenze-surface, #FFFFFF)" }}
    >
      <div className="min-w-0">
        <p className="font-black text-[12px]">
          {ab.badge || "🆓"} {ab.palierId || "Freemium"} • 0 % commission
        </p>
        <p className="text-[10px] text-gray-600 truncate">
          {ab.message ||
            `${ab.placesRestantes ?? ""} place(s) disponible(s)`.trim()}
        </p>
      </div>
      <Link
        href="/abonnement"
        className="shrink-0 text-[10px] font-black underline text-gray-800"
      >
        Tickets
      </Link>
    </div>
  );
}

export function TicketPicker({
  tickets,
  selectedId,
  onSelect,
}: {
  tickets: any[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  if (!Array.isArray(tickets) || tickets.length === 0) return null;

  return (
    <div
      className="border rounded-2xl p-4 space-y-2.5"
      style={{ background: "var(--wenze-surface, #FFFFFF)" }}
    >
      <p className="font-black text-[13px]">🎫 Choisir le ticket actif</p>
      <div className="space-y-2">
        {tickets.map((t: any) => {
          const used = Number(t.imagesUsed || 0);
          const max = Number(t.imagesMax || 0);
          const plein = max > 0 && used >= max;
          const actif = String(t.ticketId) === String(selectedId);

          return (
            <button
              key={t.ticketId}
              type="button"
              disabled={plein}
              onClick={() => onSelect(t.ticketId)}
              className={`w-full text-left rounded-xl border-2 p-3 transition flex items-center justify-between gap-2 ${
                actif
                  ? "border-black bg-[#FFFBF0]"
                  : plein
                  ? "border-gray-200 bg-gray-50 opacity-50 cursor-not-allowed"
                  : "border-gray-200 bg-white hover:border-gray-400"
              }`}
            >
              <div className="min-w-0">
                <p className="font-black text-[12px] truncate">
                  {t.palierId || "Ticket"} #{String(t.ticketId).slice(-6)}
                </p>
                <p className="text-[10px] text-gray-500">
                  {plein
                    ? "Quota complet"
                    : `${Math.max(0, max - used)} place(s) restante(s) (${used}/${max})`}
                </p>
              </div>
              <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-black text-white shrink-0">
                {actif ? "Sélectionné ✓" : plein ? "Plein" : "Utiliser"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PhotoPicker({
  photos,
  setPhotos,
  disabled,
  notify,
}: {
  photos: string[];
  setPhotos: (next: string[] | ((prev: string[]) => string[])) => void;
  disabled: boolean;
  notify: (msg: string, type?: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;

    const restant = Math.max(0, MAX_PHOTOS - photos.length);
    if (restant <= 0) {
      notify(`Maximum ${MAX_PHOTOS} photos par annonce`, "error");
      return;
    }

    const selection = files.slice(0, restant);
    const ajoutees: string[] = [];

    for (const file of selection) {
      try {
        const compressed = await compressImage(file, 800);
        ajoutees.push(compressed);
      } catch (err: any) {
        notify(err?.message || "Photo ignorée", "error");
      }
    }

    if (ajoutees.length > 0) {
      setPhotos((prev: string[]) =>
        [...prev, ...ajoutees].slice(0, MAX_PHOTOS)
      );
      const u = getUser();
      appendJournalActivite(
        "annonce",
        `${ajoutees.length} photo(s) ajoutée(s) à la publication`,
        u?.role,
        u
      );
      pousserVersDgPrive(
        "publication",
        `${ajoutees.length} photo(s) préparée(s) pour une annonce`,
        { acteur: u?.ownerWhatsapp || u?.whatsapp || "" }
      );
      notify(`${ajoutees.length} photo(s) ajoutée(s)`);
    }
  };

  const retirerPhoto = (index: number) => {
    setPhotos((prev: string[]) => prev.filter((_, i) => i !== index));
  };

  return (
    <div
      className="border rounded-2xl p-4 space-y-3"
      style={{ background: "var(--wenze-surface, #FFFFFF)" }}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="font-black text-[13px]">
            📷 Photos ({photos.length}/{MAX_PHOTOS}) *
          </p>
          <p className="text-[10px] text-gray-500">
            Compressées automatiquement pour chargement rapide en RDC.
          </p>
        </div>
        <button
          type="button"
          disabled={disabled || photos.length >= MAX_PHOTOS}
          onClick={() => inputRef.current?.click()}
          className="rounded-full px-3.5 py-2 text-[11px] font-black text-white disabled:opacity-40"
          style={{ background: "var(--wenze-btn, #111111)" }}
        >
          + Ajouter
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleFiles(e)}
      />

      {photos.length > 0 && (
        <div className="grid grid-cols-4 gap-2">
          {photos.map((src, idx) => (
            <div
              key={idx}
              className="relative aspect-square rounded-xl overflow-hidden border bg-[#FFFBF0]"
            >
              <img
                src={src}
                alt={`Photo ${idx + 1}`}
                className="w-full h-full object-cover"
              />
              {idx === 0 && (
                <span className="absolute bottom-1 left-1 bg-black/80 text-white text-[8px] font-black px-1.5 py-0.5 rounded-full">
                  Principale
                </span>
              )}
              <button
                type="button"
                aria-label={`Supprimer la photo ${idx + 1}`}
                onClick={() => retirerPhoto(idx)}
                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
