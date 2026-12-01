import {
  supabase,
  TABLES,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";

export const TAUX_CDF_DEFAUT = 2300;
export let TAUX_CDF = TAUX_CDF_DEFAUT;
export const MAX_ANNONCES_ACTIVES = 50;
export const COMMISSION_POURCENT = 0;

export const FREEMIUM = {
  maxImages: 3,
  dureeJours: 30,
  masquageAuto: "is_visible = false",
} as const;

export interface PalierBaseConfig {
  id: string;
  label: string;
  prixUSD: number;
  places: number;
  dureeJours: number;
  videoSecondes: number;
}

const PALIERS_DEFAUT: Record<string, PalierBaseConfig> = {
  STANDARD: {
    id: "STANDARD",
    label: "Standard",
    prixUSD: 5,
    places: 4,
    dureeJours: 7,
    videoSecondes: 15,
  },
  PRO: {
    id: "PRO",
    label: "Pro",
    prixUSD: 10,
    places: 10,
    dureeJours: 30,
    videoSecondes: 30,
  },
  PREMIUM: {
    id: "PREMIUM",
    label: "Premium",
    prixUSD: 20,
    places: 30,
    dureeJours: 30,
    videoSecondes: 60,
  },
};

export let PALIERS: Record<string, PalierBaseConfig> = {
  STANDARD: { ...PALIERS_DEFAUT.STANDARD },
  PRO: { ...PALIERS_DEFAUT.PRO },
  PREMIUM: { ...PALIERS_DEFAUT.PREMIUM },
};

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export function getTauxCDFActif(): number {
  if (hasWindow()) {
    try {
      const t = Number(window.localStorage.getItem("wenze_taux_cdf_actif") || 0);
      if (Number.isFinite(t) && t > 0) {
        TAUX_CDF = t;
        return t;
      }
      const cfgRaw = window.localStorage.getItem("wenze_config_publique");
      if (cfgRaw) {
        const cfg = JSON.parse(cfgRaw);
        const cfgTaux = Number(cfg?.taux_cdf || 0);
        if (Number.isFinite(cfgTaux) && cfgTaux > 0) {
          TAUX_CDF = cfgTaux;
          return cfgTaux;
        }
      }
    } catch {}
  }
  return TAUX_CDF > 0 ? TAUX_CDF : TAUX_CDF_DEFAUT;
}

export function appliquerPaliersDepuisBridge(): void {
  getTauxCDFActif();
  if (!hasWindow()) return;
  try {
    const raw = window.localStorage.getItem("wenze_tarifs_dg_override");
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const pSrc = parsed?.paliers;
    if (!pSrc || typeof pSrc !== "object") return;

    (["STANDARD", "PRO", "PREMIUM"] as const).forEach((pid) => {
      const item = pSrc[pid];
      if (!item) return;
      PALIERS[pid] = {
        ...PALIERS_DEFAUT[pid],
        prixUSD: Number(item.prix30j ?? item.prixUSD ?? PALIERS_DEFAUT[pid].prixUSD),
        places: Number(item.imagesMax ?? item.places ?? PALIERS_DEFAUT[pid].places),
        dureeJours: Number(item.dureeJours ?? PALIERS_DEFAUT[pid].dureeJours),
        videoSecondes: Number(
          item.videoSecondes ?? PALIERS_DEFAUT[pid].videoSecondes
        ),
      };
    });
  } catch {}
}

appliquerPaliersDepuisBridge();

export function usd(montant: number): string {
  const n = Number(montant || 0);
  if (!Number.isFinite(n)) return "$0";
  const formatted = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return `$${formatted}`;
}

export function toCDF(montantUSD: number, taux = getTauxCDFActif()): number {
  const n = Number(montantUSD || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * taux);
}

export function toCDFString(
  montantUSD: number,
  taux = getTauxCDFActif()
): string {
  return `${toCDF(montantUSD, taux).toLocaleString("fr-FR")} CDF`;
}

export function peutVoirPrixGros(role?: string | null, estDG?: boolean): boolean {
  if (estDG) return true;
  const r = String(role || "").toLowerCase();
  return r === "grossiste" || r === "dg";
}

export async function synchroniserBasePaiementDG(
  nouveauTaux?: number,
  client: any = supabase
): Promise<void> {
  if (typeof nouveauTaux === "number" && Number.isFinite(nouveauTaux) && nouveauTaux > 0) {
    TAUX_CDF = nouveauTaux;
    if (hasWindow()) {
      try {
        window.localStorage.setItem("wenze_taux_cdf_actif", String(nouveauTaux));
        window.dispatchEvent(new Event("wenze-tarifs-update"));
        window.dispatchEvent(new Event("wenze-update"));
      } catch {}
    }
    notifierFluxDG(
      "moderation",
      `Mise à jour taux de référence (paiement base) : 1 $ = ${nouveauTaux} CDF`,
      { tauxCDF: nouveauTaux }
    );
  }

  await hydraterDepuisSupabase();
  appliquerPaliersDepuisBridge();

  try {
    const db = client?.from ? client : supabase;
    if (db?.from && typeof nouveauTaux === "number" && nouveauTaux > 0) {
      await db
        .from(TABLES.config)
        .upsert({ id: 1, taux_cdf: nouveauTaux }, { onConflict: "id" });
    }
  } catch {}
    }
    
