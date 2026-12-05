"use client";

import { lireSession } from "@/lib/connexion";
import {
  FREEMIUM,
  TAUX_CDF,
  getTauxCDFActif,
} from "@/lib/paiement";
import { syncPublicationVersSupabase } from "@/lib/supabase";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";

export const DAY_MS = 86400000;
export const MAX_ACTIVES = 50;
export const MAX_PHOTOS = 4;
export const MAX_PHOTOS_FREEMIUM = Number(FREEMIUM?.maxImages || 3);

export function cleanWa(n: any): string {
  return (n || "")
    .toString()
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
}

export function getUser(): any {
  try {
    if (typeof window === "undefined") return null;
    const session: any = lireSession();
    const r = localStorage.getItem("wenze_user");
    const local = r ? JSON.parse(r) : null;
    if (!session && !local) return null;
    const merged = { ...(local || {}), ...(session || {}) };
    const typeCompte: TypeCompteWenze = normalizeTypeCompte(
      merged.typeCompte || merged.type_compte || merged.role
    );
    return {
      ...merged,
      typeCompte,
      type_compte: typeCompte,
      role:
        typeCompte === "acheteur"
          ? "client"
          : typeCompte === "detail"
          ? "vendeur"
          : typeCompte,
    };
  } catch {
    return null;
  }
}

export function getOwnerKey(userObj?: any): string {
  const u = userObj || getUser();
  if (!u) return "";
  const wa = cleanWa(
    u.ownerWhatsapp || u.whatsapp || u.phone_e164 || u.telephone
  );
  const id = String(u.id || u.uid || u.email || "")
    .trim()
    .toLowerCase();
  return wa || id || "";
}

export function readList(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function writeList(key: string, value: any[]): boolean {
  try {
    if (typeof window === "undefined") return false;
    localStorage.setItem(
      key,
      JSON.stringify(Array.isArray(value) ? value.slice(0, 200) : [])
    );
    return true;
  } catch {
    return false;
  }
}

export function getTauxCdfActif(): number {
  try {
    const actif = Number(getTauxCDFActif());
    if (actif > 0) return actif;
  } catch {}
  return Number(TAUX_CDF || 2300);
}

export function synchroniserAnnonceBridge(annonce: any): void {
  if (!annonce) return;
  void syncPublicationVersSupabase(annonce);
}

/** Réduit une photo à 800 px en JPEG 65 % pour économiser le stockage du téléphone. */
export function compressImage(file: File, max: number = 800): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      reject(new Error("Compression d'image indisponible hors navigateur"));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Lecture de la photo impossible"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Fichier image illisible"));
      img.onload = () => {
        let w = img.width || max;
        let h = img.height || max;
        if (w > h && w > max) {
          h = Math.round((h * max) / w);
          w = max;
        } else if (h >= w && h > max) {
          w = Math.round((w * max) / h);
          h = max;
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(w));
        canvas.height = Math.max(1, Math.round(h));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Contexte graphique indisponible"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.65));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
