"use client";

import { lireSession } from "@/lib/connexion";
import {
  FREEMIUM,
  TAUX_CDF,
  getTauxCDFActif,
  toCDFString,
} from "@/lib/paiement";
import {
  supabase,
  notifierFluxDG,
  syncPublicationVersSupabase,
} from "@/lib/supabase";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";

export const DAY_MS = 86400000;
export const MAX_ACTIVES = 50;
export const MAX_PHOTOS = 4;
export const MAX_PHOTOS_FREEMIUM = Number(FREEMIUM?.maxImages || 3);

export type TypeActiviteWenze =
  | "navigation"
  | "panier"
  | "annonce"
  | "contact"
  | "compte";

export type CategorieControleDg =
  | "compte"
  | "publication"
  | "boutique"
  | "paiement"
  | "moderation";

export function cleanWa(n: any): string {
  return (n || "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");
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
      merged.typeCompte ||
        merged.type_compte ||
        merged.role ||
        (merged.estGrossiste
          ? "grossiste"
          : merged.estPrestataire
          ? "prestataire"
          : merged.estVendeur
          ? "detail"
          : "acheteur")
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

export function getNotificationsPersoKey(userObj?: any): string {
  const owner = getOwnerKey(userObj);
  return owner ? `wenze_notifications_perso_${owner}` : "";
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
    localStorage.setItem(key, JSON.stringify(Array.isArray(value) ? value : []));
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

export function readNotificationsPerso(userObj?: any): any[] {
  const u = userObj || getUser();
  const owner = getOwnerKey(u);
  const key = getNotificationsPersoKey(u);
  if (!owner || !key) return [];
  return readList(key).filter(
    (entry: any) => !entry.ownerKey || entry.ownerKey === owner
  );
}

export function appendNotificationPerso(
  type: TypeActiviteWenze,
  message: string,
  typeCompte?: string,
  userObj?: any
): void {
  try {
    if (typeof window === "undefined") return;
    const sessionUser = userObj || getUser();
    const owner = getOwnerKey(sessionUser);
    const key = getNotificationsPersoKey(sessionUser);
    if (!owner || !key) return;

    const prev = readList(key);
    const last = prev[0];
    if (
      last &&
      last.type === type &&
      last.message === message &&
      Date.now() - Number(last.ts || 0) < 4000
    ) {
      return;
    }

    const compteNorm = normalizeTypeCompte(
      typeCompte || sessionUser?.typeCompte || sessionUser?.role || "detail"
    );

    const entry = {
      id: `notif_${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ownerKey: owner,
      ts: Date.now(),
      date: new Date().toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
      titre: "Activité WENZE",
      role: compteNorm,
      type,
      message,
      lu: false,
    };

    const next = [entry, ...prev].slice(0, 60);
    if (writeList(key, next)) {
      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre: "Activité WENZE",
            message,
            lu: false,
          })
          .then(() => {});
      }
      window.dispatchEvent(new Event("wenze-notifications-update"));
      window.dispatchEvent(new Event("wenze-update"));
    }
  } catch {}
}

export function pousserVersDgPrive(
  categorie: CategorieControleDg,
  resume: string,
  meta: Record<string, any> = {}
): void {
  notifierFluxDG(categorie, resume, meta);
}

export function synchroniserAnnonceBridge(annonce: any): void {
  if (!annonce) return;
  void syncPublicationVersSupabase(annonce);
}

export function notifierAcheteursPublication(annonce: any): void {
  try {
    if (typeof window === "undefined" || !annonce) return;
    const prixUsd = Number(annonce.prixUSD ?? annonce.prix ?? 0);
    const cdfLabel = annonce.prixCDFString || toCDFString(prixUsd);
    const prev = readList("wenze_notifications_list");
    const notif = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      read: false,
      type: annonce.venteFlash ? "vente_flash" : "nouvelle_publication",
      titre: annonce.venteFlash
        ? `⚡ Vente Flash : ${annonce.titre}`
        : `🆕 Nouvelle publication : ${annonce.titre}`,
      message: `${annonce.titre} • ${prixUsd}$ / ${cdfLabel} (${
        annonce.province || "Kinshasa"
      }${annonce.commune ? ` - ${annonce.commune}` : ""})`,
      annonceId: annonce.id,
      categorieId: annonce.categorieId,
      province: annonce.province || "Kinshasa",
      commune: annonce.commune || "",
    };
    if (writeList("wenze_notifications_list", [notif, ...prev].slice(0, 120))) {
      window.dispatchEvent(new Event("wenze-notif"));
    }
  } catch {}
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
