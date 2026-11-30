// lib/supabase.ts — Client singleton Supabase et noms de tables WENZE WENZE
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  "";

if (typeof window !== "undefined" && (!url || !key)) {
  console.error(
    "WENZE : variables NEXT_PUBLIC_SUPABASE_URL ou NEXT_PUBLIC_SUPABASE_ANON_KEY manquantes."
  );
}

declare global {
  // eslint-disable-next-line no-var
  var __wenze_supabase: SupabaseClient | undefined;
}

function getClient(): SupabaseClient | null {
  if (!url || !key) return null;
  if (typeof window === "undefined") {
    return createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  if (!globalThis.__wenze_supabase) {
    globalThis.__wenze_supabase = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: "wenze-auth",
      },
      realtime: { params: { eventsPerSecond: 10 } },
    });
  }
  return globalThis.__wenze_supabase;
}

export const supabase: SupabaseClient | null = getClient();

export const supabaseOK = (): boolean => Boolean(supabase && url && key);

export function assertSupabase(): boolean {
  if (!supabaseOK()) {
    console.error("Supabase non configuré : vérifiez les variables d'environnement.");
    return false;
  }
  return true;
}

// Noms de tables partagés entre l'application publique, l'auth OTP et l'espace privé
export const TABLES = {
  membres: "membres",
  boutiques: "boutiques",
  clients: "clients",
  paiements: "paiements",
  annonces: "annonces",
  problemes: "problemes",
  config: "config_publique",
  tombola: "tombola_config",
  notifs: "notifications_perso",
  journal: "wenze_journal",
  profiles: "profiles",
  otps: "otps",
  emailQueue: "email_queue",
} as const;

export const TYPES_PUBLIC = [
  "CLIENT",
  "BOUTIQUE",
  "PRESTATAIRE",
  "GROSSISTE",
] as const;

export const estPublic = (t: string): boolean =>
  TYPES_PUBLIC.includes(
    ((t || "").toUpperCase() as (typeof TYPES_PUBLIC)[number])
  );

export const estPaye = (p: any): boolean => {
  const s = String(p?.statut || "").toUpperCase();
  return s === "PAYÉ" || s === "PAYE" || s === "VALIDE" || s === "VALIDÉ";
};

export const estActif = (s: string): boolean => {
  const v = String(s || "").toUpperCase();
  return v === "ACTIF" || v === "VALIDEE" || v === "VALIDÉE" || v === "PAYE" || v === "PAYÉ";
};

export const typePaiement = (p: any): string =>
  String(p?.type_paiement || p?.type || "").toUpperCase();

export const getConfig = (row: any) => ({
  title: row?.title || "WENZE WENZE",
  slogan: row?.slogan || "",
  about: row?.about || "",
  whats: row?.whats || row?.whatsapp || "",
  main: row?.main || row?.main_color || "#FF6B00",
  btn: row?.btn || row?.btn_color || "#111111",
});

function montantValide(p: any): number {
  const n = Number(p?.montant ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Comptabilité alignée sur le modèle 0 % de commission par défaut
export function compta(paiements: any[], pctCommission = 0) {
  const liste = Array.isArray(paiements) ? paiements : [];
  const payes = liste.filter(estPaye);
  const premiers = payes.filter((p) => typePaiement(p) === "PREMIER");
  const occasionnels = payes.filter((p) => typePaiement(p) === "OCCASIONNELLE");
  const renouvellements = payes.filter(
    (p) => typePaiement(p) === "RENOUVELLEMENT"
  );
  const baseCommission = [...premiers, ...occasionnels].reduce(
    (s, p) => s + montantValide(p),
    0
  );
  const totalVentes = payes.reduce((s, p) => s + montantValide(p), 0);
  const taux = Number.isFinite(Number(pctCommission)) ? Number(pctCommission) : 0;
  const commission = Math.round((baseCommission * taux) / 100);
  return {
    totalVentes,
    baseCommission,
    commission,
    benefice: totalVentes - commission,
    premiers: premiers.length,
    occasionnels: occasionnels.length,
    renouvellements: renouvellements.length,
    payes: payes.length,
    enAttente: liste.filter((p) => !estPaye(p)).length,
  };
}

export function channelDG() {
  if (!supabase) return null;
  return supabase.channel("wenze-dg-v2");
}
