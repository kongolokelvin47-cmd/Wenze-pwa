// lib/supabase.ts — Client singleton Supabase, tables et pont de synchronisation Public <-> DG Privé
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
  commissions: "wenze_commissions",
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
  return (
    s === "PAYÉ" ||
    s === "PAYE" ||
    s === "VALIDE" ||
    s === "VALIDÉ" ||
    s === "PAID"
  );
};

export const estActif = (s: string): boolean => {
  const v = String(s || "").toUpperCase();
  return (
    v === "ACTIF" ||
    v === "ACTIVE" ||
    v === "VALIDEE" ||
    v === "VALIDÉE" ||
    v === "PAYE" ||
    v === "PAYÉ"
  );
};

export const typePaiement = (p: any): string =>
  String(p?.type_paiement || p?.type || "").toUpperCase();

export const getConfig = (row: any) => ({
  title: row?.title || "WENZE WENZE",
  slogan: row?.slogan || "",
  about: row?.about || "",
  whats: row?.whats || row?.whatsapp || "",
  main: row?.main || row?.main_color || "#6C3CE0",
  btn: row?.btn || row?.btn_color || "#111111",
  titreFlashVente: row?.titre_flash_vente || "⚡ Ventes Flash • RDC",
  tauxCDF: Number(row?.taux_cdf || 2300),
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

// ========== PONT DE SYNCHRONISATION BIDIRECTIONNEL PUBLIC <-> DG PRIVÉ ==========

function hasBrowser(): boolean {
  return typeof window !== "undefined";
}

function cleanWa(val: unknown): string {
  return String(val || "").replace(/\D/g, "").replace(/^0+/, "");
}

function empilerFileHorsLigne(type: string, table: string, payload: any): void {
  if (!hasBrowser()) return;
  try {
    const raw = localStorage.getItem("wenze_file_attente") || "[]";
    const prev = JSON.parse(raw);
    const next = [
      {
        id: `queue-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        date: new Date().toISOString(),
        type,
        table,
        payload,
      },
      ...(Array.isArray(prev) ? prev : []),
    ].slice(0, 100);
    localStorage.setItem("wenze_file_attente", JSON.stringify(next));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

/** Trace immédiate dans wenze_dg_controle + notification en direct du Bureau DG */
export function notifierFluxDG(
  categorie: "compte" | "publication" | "boutique" | "paiement" | "moderation",
  resume: string,
  meta: Record<string, any> = {}
): void {
  if (!hasBrowser()) return;
  try {
    const raw = localStorage.getItem("wenze_dg_controle") || "[]";
    const prev = JSON.parse(raw);
    const entry = {
      id: `dg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      date: new Date().toISOString(),
      categorie,
      resume,
      ...meta,
    };
    const next = [entry, ...(Array.isArray(prev) ? prev : [])].slice(0, 200);
    localStorage.setItem("wenze_dg_controle", JSON.stringify(next));
    window.dispatchEvent(new Event("wenze-dg-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

/** Synchronise un compte (Boutique / Grossiste / Prestataire / Client) vers Supabase + DG */
export async function syncCompteVersSupabase(user: any): Promise<{ ok: boolean }> {
  if (!user) return { ok: false };
  const wa = cleanWa(user.ownerWhatsapp || user.whatsapp || user.telephone);
  const typeUpper = String(
    user.type_public || user.type || (user.nomEtablissement ? "BOUTIQUE" : "CLIENT")
  ).toUpperCase();
  const estClient =
    typeUpper === "CLIENT" && !user.nomEtablissement && !user.estVendeur;

  const table = estClient ? TABLES.clients : TABLES.boutiques;
  const id = String(user.id || (wa ? `${estClient ? "cli" : "btq"}-${wa}` : `usr-${Date.now()}`));

  const payload = estClient
    ? {
        id,
        nom: user.nom || user.prenom || "Client Wenze",
        telephone: wa || user.telephone || "",
        commune: user.commune || "Gombe",
        province: user.province || "Kinshasa",
        code_invitation: user.code_invitation || user.code_parrain || null,
        code_parrain: user.code_parrain || user.code_invitation || null,
        type_public: "CLIENT",
        statut: user.statut || "ACTIF",
      }
    : {
        id,
        nom: user.nom || user.proprietaire || "Vendeur Wenze",
        nomEtablissement: user.nomEtablissement || user.nomBoutique || user.nom || "Boutique",
        telephone: wa || user.telephone || "",
        whatsapp: wa || user.whatsapp || "",
        commune: user.commune || "Gombe",
        province: user.province || "Kinshasa",
        code_invitation: user.code_invitation || user.code_amb || null,
        code_amb: user.code_amb || user.code_invitation || null,
        type_public: estPublic(typeUpper) ? typeUpper : "BOUTIQUE",
        statut: user.statut || "EN_ATTENTE",
      };

  notifierFluxDG(
    estClient ? "compte" : "boutique",
    `${estClient ? "Nouveau client" : "Boutique enregistrée"} : ${
      (payload as any).nomEtablissement || payload.nom
    } (${payload.commune})`,
    { id, table, whatsapp: wa }
  );

  if (!supabase) {
    empilerFileHorsLigne("UPSERT_COMPTE", table, payload);
    return { ok: false };
  }

  const { error } = await supabase.from(table).upsert(payload, { onConflict: "id" });
  if (error) {
    empilerFileHorsLigne("UPSERT_COMPTE", table, payload);
    return { ok: false };
  }
  return { ok: true };
}

/** Synchronise une annonce / publication vers Supabase + DG */
export async function syncPublicationVersSupabase(annonce: any): Promise<{ ok: boolean }> {
  if (!annonce) return { ok: false };
  const wa = cleanWa(annonce.ownerWhatsapp || annonce.whatsapp);
  const id = String(annonce.id || `ann-${Date.now()}`);
  const estVisible =
    annonce.is_visible !== false && annonce.is_public !== false && !annonce.masque;

  const payload = {
    id,
    titre: annonce.titre || "Article Wenze",
    description: annonce.description || "",
    prix: Number(annonce.prixUSD ?? annonce.prix ?? 0),
    devise: annonce.devise || "USD",
    categorie: annonce.categorie || "Divers",
    commune: annonce.commune || "Gombe",
    province: annonce.province || "Kinshasa",
    whatsapp: wa,
    boutique_id: annonce.boutique_id || (wa ? `btq-${wa}` : null),
    image_url: Array.isArray(annonce.images) ? annonce.images[0] : annonce.image_url || "",
    vente_flash: Boolean(annonce.venteFlash || annonce.flashSale || annonce.isFlash),
    statut: estVisible ? "ACTIVE" : "MASQUEE",
  };

  notifierFluxDG(
    "publication",
    `Publication : ${payload.titre} (${payload.prix} ${payload.devise}) — ${payload.commune}`,
    { annonceId: id, whatsapp: wa, venteFlash: payload.vente_flash }
  );

  if (!supabase) {
    empilerFileHorsLigne("UPSERT_ANNONCE", TABLES.annonces, payload);
    return { ok: false };
  }

  const { error } = await supabase
    .from(TABLES.annonces)
    .upsert(payload, { onConflict: "id" });
  if (error) {
    empilerFileHorsLigne("UPSERT_ANNONCE", TABLES.annonces, payload);
    return { ok: false };
  }
  return { ok: true };
}

/** Synchronise un paiement / abonnement / boost vers Supabase + DG */
export async function syncPaiementVersSupabase(paiement: any): Promise<{ ok: boolean }> {
  if (!paiement) return { ok: false };
  const wa = cleanWa(paiement.ownerWhatsapp || paiement.whatsapp);
  const id = String(paiement.id || paiement.ticketId || `pay-${Date.now()}`);

  const payload = {
    id,
    boutique_id: paiement.boutique_id || (wa ? `btq-${wa}` : null),
    user_id: paiement.user_id || wa || null,
    montant: Number(paiement.montantCDF || paiement.prixCDF || paiement.montant || 0),
    montant_usd: Number(paiement.montantUSD || paiement.prixUSD || 0),
    type_paiement: String(paiement.type_paiement || paiement.type || "PREMIER").toUpperCase(),
    reference: paiement.reference || paiement.intentId || id,
    preuve_url: paiement.preuve_url || null,
    statut: String(paiement.statut || "EN_ATTENTE").toUpperCase(),
  };

  notifierFluxDG(
    "paiement",
    `Paiement ${payload.type_paiement} : ${payload.montant.toLocaleString("fr-FR")} CDF (${payload.statut})`,
    {
      paiementId: id,
      montantUSD: payload.montant_usd,
      montantCDF: `${payload.montant.toLocaleString("fr-FR")} CDF`,
      whatsapp: wa,
    }
  );

  if (!supabase) {
    empilerFileHorsLigne("UPSERT_PAIEMENT", TABLES.paiements, payload);
    return { ok: false };
  }

  const { error } = await supabase
    .from(TABLES.paiements)
    .upsert(payload, { onConflict: "id" });
  if (error) {
    empilerFileHorsLigne("UPSERT_PAIEMENT", TABLES.paiements, payload);
    return { ok: false };
  }
  return { ok: true };
}

/** Hydrate le cache public depuis Supabase (config DG, tombola, annonces actives) */
export async function hydraterDepuisSupabase(): Promise<void> {
  if (!supabase || !hasBrowser()) return;
  try {
    const [cfgRes, tombRes] = await Promise.all([
      supabase.from(TABLES.config).select("*").eq("id", 1).maybeSingle(),
      supabase.from(TABLES.tombola).select("*").eq("id", 1).maybeSingle(),
    ]);

    if (cfgRes.data) {
      localStorage.setItem("wenze_config_publique", JSON.stringify(cfgRes.data));
      if (cfgRes.data.taux_cdf) {
        localStorage.setItem("wenze_taux_cdf_actif", String(cfgRes.data.taux_cdf));
      }
      if (cfgRes.data.tarifs_json?.design) {
        localStorage.setItem(
          "wenze_theme_design",
          JSON.stringify(cfgRes.data.tarifs_json.design)
        );
      }
      window.dispatchEvent(new Event("wenze-design-update"));
      window.dispatchEvent(new Event("wenze-tarifs-update"));
    }

    if (tombRes.data) {
      localStorage.setItem("wenze_tombola_config", JSON.stringify(tombRes.data));
      window.dispatchEvent(new Event("wenze-update"));
    }
  } catch {}
}
