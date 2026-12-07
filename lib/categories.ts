// lib/categories.ts - WENZE WENZE BUSINESS

export type TypeCompteWenze =
  | "acheteur"
  | "detail"
  | "grossiste"
  | "prestataire";

export type CategorieBoutiqueId =
  | "vente-detail"
  | "vente-gros"
  | "prestataire-service";

export type MarcheWenzeId =
  | "marche-detail"
  | "marche-gros"
  | "marche-services";

export type TypeCompteMeta = {
  id: TypeCompteWenze;
  label: string;
  titreCourt: string;
  icon: string;
  categorieBoutique: CategorieBoutiqueId | null;
  aBoutiquePublique: boolean;
};

export type CategorieBoutique = {
  id: CategorieBoutiqueId;
  label: string;
  titreCourt: string;
  icon: string;
  typeCompte: Exclude<TypeCompteWenze, "acheteur">;
  marche: MarcheWenzeId;
  couleur: string;
};

export const TYPES_COMPTE_WENZE: Record<TypeCompteWenze, TypeCompteMeta> = {
  acheteur: {
    id: "acheteur",
    label: "Acheteur",
    titreCourt: "Acheteur",
    icon: "🛒",
    categorieBoutique: null,
    aBoutiquePublique: false,
  },
  detail: {
    id: "detail",
    label: "Vendeur en détail",
    titreCourt: "Détail",
    icon: "🛍️",
    categorieBoutique: "vente-detail",
    aBoutiquePublique: true,
  },
  grossiste: {
    id: "grossiste",
    label: "Vendeur en gros et autres",
    titreCourt: "Gros & Autres",
    icon: "🏭",
    categorieBoutique: "vente-gros",
    aBoutiquePublique: true,
  },
  prestataire: {
    id: "prestataire",
    label: "Prestataire de service",
    titreCourt: "Prestataire",
    icon: "🛠️",
    categorieBoutique: "prestataire-service",
    aBoutiquePublique: true,
  },
};

export const TYPES_COMPTE_LISTE: TypeCompteMeta[] = [
  TYPES_COMPTE_WENZE.acheteur,
  TYPES_COMPTE_WENZE.detail,
  TYPES_COMPTE_WENZE.grossiste,
  TYPES_COMPTE_WENZE.prestataire,
];

// Les 3 catégories officielles des boutiques (espace professionnel)
export const CATEGORIES_BOUTIQUES: CategorieBoutique[] = [
  {
    id: "vente-detail",
    label: "Vente en détail",
    titreCourt: "Vente en détail",
    icon: "🛍️",
    typeCompte: "detail",
    marche: "marche-detail",
    couleur: "#6C3CE0",
  },
  {
    id: "vente-gros",
    label: "Vente en gros et autres",
    titreCourt: "Gros et autres",
    icon: "🏭",
    typeCompte: "grossiste",
    marche: "marche-gros",
    couleur: "#111111",
  },
  {
    id: "prestataire-service",
    label: "Prestataire de service",
    titreCourt: "Prestataire de service",
    icon: "🛠️",
    typeCompte: "prestataire",
    marche: "marche-services",
    couleur: "#7C3AED",
  },
];

// Compatibilité avec l'ancien nom si importé ailleurs
export type Categorie = CategorieBoutique & {
  numero: string;
  titre: string;
  description: string;
  regime: string;
  activites: {
    id: string;
    label: string;
    slug: string;
    regime: string;
    typeCompte: TypeCompteWenze;
  }[];
};

export const CATEGORIES_WENZE: Categorie[] = CATEGORIES_BOUTIQUES.map(
  (b, idx) => ({
    ...b,
    numero: `0${idx + 1}`,
    titre: b.label,
    description: b.label,
    regime: b.id,
    activites: [
      {
        id: b.id,
        label: b.label,
        slug: b.id,
        regime: b.id,
        typeCompte: b.typeCompte,
      },
    ],
  })
);

export function normalizeTypeCompte(raw: any): TypeCompteWenze {
  if (!raw) return "acheteur";
  const v = String(raw).toLowerCase().trim();
  if (
    v.includes("prestataire") ||
    v.includes("service") ||
    v.includes("technicien")
  ) {
    return "prestataire";
  }
  if (
    v.includes("grossiste") ||
    v === "gros" ||
    v.includes("autre") ||
    v.includes("depot") ||
    v.includes("dépôt") ||
    v.includes("societe") ||
    v.includes("société") ||
    v.includes("industrie") ||
    v.includes("b2b")
  ) {
    return "grossiste";
  }
  if (
    v.includes("detail") ||
    v.includes("détail") ||
    v.includes("vendeur") ||
    v.includes("boutique") ||
    v.includes("commerce")
  ) {
    return "detail";
  }
  return "acheteur";
}

export function getTypeCompteMeta(raw: any): TypeCompteMeta {
  return TYPES_COMPTE_WENZE[normalizeTypeCompte(raw)];
}

export function normalizeCategorieBoutique(raw: any): CategorieBoutiqueId {
  if (!raw) return "vente-detail";
  const v = String(raw).toLowerCase().trim();
  if (v.includes("prestataire") || v.includes("service")) {
    return "prestataire-service";
  }
  if (
    v.includes("gros") ||
    v.includes("autre") ||
    v.includes("depot") ||
    v.includes("dépôt") ||
    v.includes("societe") ||
    v.includes("société") ||
    v.includes("industrie") ||
    v.includes("b2b")
  ) {
    return "vente-gros";
  }
  return "vente-detail";
}

export function getCategorieBoutiqueById(id: any): CategorieBoutique {
  const norm = normalizeCategorieBoutique(id);
  return (
    CATEGORIES_BOUTIQUES.find((c) => c.id === norm) || CATEGORIES_BOUTIQUES[0]
  );
}

// Alias de compatibilité pour les pages non encore migrées
export const normalizeCategorie = normalizeCategorieBoutique;
export const getCategorieById = getCategorieBoutiqueById;

// Règles d'accès aux 3 marchés :
// - marche-detail : vendeurs en détail <-> acheteurs (et visiteurs)
// - marche-gros : vendeurs en gros et autres <-> vendeurs en détail, grossistes/autres (et DG)
// - marche-services : prestataires de service <-> tout le monde
export function peutAccederAuMarche(
  typeCompteRaw: any,
  marche: MarcheWenzeId,
  estDG = false
): boolean {
  if (estDG) return true;
  const typeCompte = normalizeTypeCompte(typeCompteRaw);

  if (marche === "marche-services") {
    return true;
  }
  if (marche === "marche-gros") {
    return typeCompte === "detail" || typeCompte === "grossiste";
  }
  return typeCompte === "acheteur" || typeCompte === "detail";
}

export function isBoutiquePublique(compteOrBoutique: any): boolean {
  if (!compteOrBoutique || typeof compteOrBoutique !== "object") return false;
  if (
    compteOrBoutique.searchable === false ||
    compteOrBoutique.is_visible === false
  ) {
    return false;
  }
  const typeCompte = normalizeTypeCompte(
    compteOrBoutique.typeCompte ||
      compteOrBoutique.type_compte ||
      compteOrBoutique.role ||
      compteOrBoutique.categorieBoutique ||
      compteOrBoutique.categorie
  );
  return typeCompte !== "acheteur";
}

export const isComptePublicRecherche = isBoutiquePublique;

export const NOMBRE_METIERS = 4;
export const NOMBRE_CATEGORIES_BOUTIQUES = 3;
export const NOMBRE_CATEGORIES = 3;

export const CATEGORIES_BOUTIQUES_OPTIONS = CATEGORIES_BOUTIQUES.map((c) => ({
  value: c.id,
  label: `${c.icon} ${c.label}`,
  typeCompte: c.typeCompte,
  marche: c.marche,
  couleur: c.couleur,
}));

export const CATEGORIES_OPTIONS = CATEGORIES_BOUTIQUES_OPTIONS;
