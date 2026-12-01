import { createClient } from "@supabase/supabase-js";
import { cle9 } from "@/lib/connexion";
import { notifierFluxDG } from "@/lib/supabase";
import {
  TAUX_CDF,
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  toCDFString,
  usd,
} from "@/lib/paiement-base";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const MAX_FREE_IMAGES = Math.min(3, Number(FREEMIUM?.maxImages || 3));
const FREE_DAYS = Number(FREEMIUM?.dureeJours || 30);

const supabase: any =
  typeof process !== "undefined" &&
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ? createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      )
    : null;

export type BoutiqueDG = {
  id: string;
  nom: string;
  nomEtablissement: string;
  proprietaire: string;
  whatsapp: string;
  ownerWhatsapp: string;
  telephone: string;
  role: string;
  typeCompte: TypeCompteWenze;
  pays?: string;
  province?: string;
  commune: string;
  quartier: string;
  categorieId: string;
  activite: string;
  statut: "EN_ATTENTE" | "ACTIF" | "SUSPENDU" | "MASQUE";
  is_visible: boolean;
  isEssai: boolean;
  createdAt: string;
  code_amb?: string;
  resumeTarif: string;
};

function safeReadArray(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeReadObject(key: string): any | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function getOwnerKey(u: any): string {
  if (!u) return "";
  const wa = String(
    u.ownerWhatsapp || u.whatsapp || u.phone_e164 || u.telephone || ""
  )
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
  const id = String(u.id || u.uid || u.email || "").trim();
  return wa || id || "";
}

function estAcheteurSansBoutique(raw: any): boolean {
  if (!raw || typeof raw !== "object") return true;
  const role = String(raw.role || raw.user_type || raw.typeCompte || "")
    .trim()
    .toLowerCase();
  const aBoutique = Boolean(
    raw.aBoutique ||
      raw.boutique_id ||
      raw.nomBoutique ||
      raw.nomEtablissement ||
      ["vendeur", "grossiste", "prestataire", "boutique", "dg", "admin"].includes(
        role
      )
  );
  if (aBoutique) return false;
  return (
    raw.estAcheteur === true ||
    raw.searchable === false ||
    role === "client" ||
    role === "acheteur" ||
    role === ""
  );
}

function pousserNotificationPersoBoutique(
  userObj: any,
  titre: string,
  message: string
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(userObj);
    if (!owner) return;

    const notifKey = `wenze_notifications_perso_${owner}`;
    const prev = safeReadArray(notifKey);
    const entry = {
      id: `notif_btq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ownerKey: owner,
      ts: Date.now(),
      date: new Date().toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
      titre,
      message,
      lien: "/acheteur",
      lu: false,
    };

    localStorage.setItem(
      notifKey,
      JSON.stringify([entry, ...prev].slice(0, 60))
    );

    if (supabase?.from) {
      void supabase
        .from("notifications_perso")
        .insert({
          owner_key: owner,
          titre,
          message,
          lien: "/acheteur",
          lu: false,
        })
        .then(() => {});
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export function normaliserBoutiquePourDG(raw: any): BoutiqueDG | null {
  if (!raw || typeof raw !== "object") return null;
  if (estAcheteurSansBoutique(raw)) return null;

  const waClean = cle9(
    raw.ownerWhatsapp || raw.whatsapp || raw.telephone || raw.phone || ""
  );
  const nom = String(
    raw.nomEtablissement ||
      raw.nom ||
      raw.nomBoutique ||
      raw.vendor_name ||
      ""
  ).trim();

  if (!nom && !waClean) return null;

  const typeCompte = normalizeTypeCompte(
    raw.typeCompte ||
      raw.type_compte ||
      raw.role ||
      raw.activiteSlug ||
      raw.activite
  );
  if (typeCompte === "acheteur" && !raw.aBoutique && !raw.boutique_id) {
    return null;
  }

  const createdAt = String(
    raw.createdAt || raw.created_at || new Date().toISOString()
  );
  const ts = new Date(createdAt).getTime();
  const ageJours = ts > 0 ? (Date.now() - ts) / (1000 * 60 * 60 * 24) : 0;
  const palier = String(raw.palierId || "").toUpperCase();
  const estFreemiumExpire =
    ageJours > FREE_DAYS &&
    !raw.abonnementActif &&
    palier !== "STANDARD" &&
    palier !== "PRO" &&
    palier !== "PREMIUM";

  const isVisible =
    raw.is_visible === false || estFreemiumExpire ? false : true;

  const statutRaw = String(raw.statut || "").toUpperCase();
  const statut: BoutiqueDG["statut"] = !isVisible
    ? "MASQUE"
    : statutRaw === "SUSPENDU"
    ? "SUSPENDU"
    : statutRaw === "EN_ATTENTE"
    ? "EN_ATTENTE"
    : "ACTIF";

  const id = String(
    raw.id || (waClean ? `B-${waClean}` : `B-${Date.now()}`)
  );
  const tauxActif = Number(getTauxCDFActif() || TAUX_CDF || 2300);

  return {
    id,
    nom: nom || `Boutique ${waClean || id}`,
    nomEtablissement: nom || `Boutique ${waClean || id}`,
    proprietaire: String(raw.proprietaire || raw.nom || nom || "Propriétaire"),
    whatsapp: waClean,
    ownerWhatsapp: waClean,
    telephone: String(raw.telephone || raw.whatsapp || waClean || ""),
    role: String(raw.role || (typeCompte === "grossiste" ? "grossiste" : typeCompte === "prestataire" ? "prestataire" : "vendeur")),
    typeCompte,
    pays: String(raw.pays || "République Démocratique du Congo (RDC)"),
    province: String(raw.province || "Kinshasa"),
    commune: String(raw.commune || "Kinshasa"),
    quartier: String(raw.quartier || ""),
    categorieId: String(
      raw.categorieId || raw.categorie_id || "commerces-services"
    ),
    activite: String(raw.activite || raw.activiteId || typeCompte),
    statut,
    is_visible: isVisible,
    isEssai: Boolean(raw.isEssai || raw.essai || statutRaw === "ESSAI"),
    createdAt,
    code_amb: raw.code_amb || raw.codeAmb || undefined,
    resumeTarif: `0 % comm • Max ${MAX_FREE_IMAGES} img / ${FREE_DAYS}j • Min ${usd(
      1
    )} (${toCDFString(1)}) • Taux ${tauxActif} CDF/$`,
  };
}

export async function synchroniserEtChargerBoutiquesDG(): Promise<BoutiqueDG[]> {
  if (typeof window === "undefined") return [];

  const sources: any[] = [
    ...safeReadArray("wenze_dg_boutiques"),
    ...safeReadArray("wenze_all_users"),
    ...safeReadArray("wenze_boutiques_essai"),
    ...safeReadArray("wenze_boutiques"),
  ];

  const userCourant = safeReadObject("wenze_user");
  if (userCourant && !estAcheteurSansBoutique(userCourant)) {
    sources.push(userCourant);
  }

  if (supabase) {
    try {
      const { data } = await supabase
        .from("boutiques")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(PLAFOND_ACTIVES);
      if (Array.isArray(data)) {
        sources.push(...data);
      }
    } catch {}
  }

  const map = new Map<string, BoutiqueDG>();
  for (const item of sources) {
    const norm = normaliserBoutiquePourDG(item);
    if (!norm) continue;
    const cle = norm.ownerWhatsapp || norm.id;
    const existant = map.get(cle);
    if (!existant) {
      map.set(cle, norm);
    } else {
      map.set(cle, {
        ...existant,
        ...norm,
        nom: norm.nom || existant.nom,
        nomEtablissement: norm.nomEtablissement || existant.nomEtablissement,
        commune: norm.commune !== "Kinshasa" ? norm.commune : existant.commune,
        quartier: norm.quartier || existant.quartier,
        statut: norm.statut,
        is_visible: norm.is_visible,
      });
    }
  }

  const resultat = Array.from(map.values())
    .sort(
      (a, b) =>
        new Date(b.createdAt || 0).getTime() -
        new Date(a.createdAt || 0).getTime()
    )
    .slice(0, PLAFOND_ACTIVES);

  try {
    localStorage.setItem("wenze_dg_boutiques", JSON.stringify(resultat));
  } catch {}

  return resultat;
}

export async function enregistrerBoutiqueEtNotifierDG(
  boutiqueInput: Record<string, any>
): Promise<BoutiqueDG | null> {
  if (typeof window === "undefined") return null;

  const norm = normaliserBoutiquePourDG({
    ...boutiqueInput,
    aBoutique: true,
    searchable: true,
    createdAt: boutiqueInput?.createdAt || new Date().toISOString(),
  });
  if (!norm) return null;

  const actuelles = safeReadArray("wenze_dg_boutiques");
  const allUsers = safeReadArray("wenze_all_users");

  const filtrerSansDoublon = (arr: any[]) =>
    arr.filter((x: any) => {
      if (estAcheteurSansBoutique(x)) return false;
      const waX = cle9(x?.ownerWhatsapp || x?.whatsapp || x?.telephone || "");
      const cleX = waX || String(x?.id || "");
      const cleN = norm.ownerWhatsapp || norm.id;
      return cleX !== cleN;
    });

  const nextDG = [norm, ...filtrerSansDoublon(actuelles)].slice(
    0,
    PLAFOND_ACTIVES
  );
  const nextUsers = [norm, ...filtrerSansDoublon(allUsers)].slice(0, 500);

  try {
    localStorage.setItem("wenze_dg_boutiques", JSON.stringify(nextDG));
    localStorage.setItem("wenze_all_users", JSON.stringify(nextUsers));
  } catch {}

  if (supabase) {
    try {
      await supabase.from("boutiques").upsert({
        id: norm.id,
        nom: norm.nom,
        proprietaire: norm.proprietaire,
        telephone: norm.telephone,
        commune: norm.commune,
        quartier: norm.quartier,
        statut: norm.statut,
        is_visible: norm.is_visible,
        code_amb: norm.code_amb || null,
        created_at: norm.createdAt,
      });
    } catch {}
  }

  pousserNotificationPersoBoutique(
    { ...boutiqueInput, ownerWhatsapp: norm.ownerWhatsapp, id: norm.id },
    "Espace professionnel activé",
    `Votre espace "${norm.nom}" (${norm.typeCompte}) est actif et visible dans ${norm.commune}${norm.quartier ? ` • Q/ ${norm.quartier}` : ""}.`
  );

  notifierFluxDG("boutique", `Nouvel espace pro : ${norm.nom}`, {
    boutiqueId: norm.id,
    boutique: norm.nom,
    typeCompte: norm.typeCompte,
    ownerWhatsapp: norm.ownerWhatsapp,
    commune: norm.commune,
    quartier: norm.quartier,
    is_visible: norm.is_visible,
    searchable: true,
  });

  window.dispatchEvent(new Event("wenze_annonces_updated"));
  window.dispatchEvent(new Event("wenze-update"));

  return norm;
}
