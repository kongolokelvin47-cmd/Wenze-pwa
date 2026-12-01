// lib/categories.ts - WENZE WENZE BUSINESS
// Catégories, activités et 4 sortes de comptes = classement, filtrage & cohérence métier.
// Source unique des tarifs, paliers et taux CDF = lib/paiement.ts (synchronisé avec config_publique).

export type TypeCompteWenze =
  | "acheteur"
  | "detail"
  | "grossiste"
  | "prestataire";

export type TypeCompteMeta = {
  id: TypeCompteWenze;
  label: string;
  titreCourt: string;
  icon: string;
  description: string;
  categorieId: string;
  regime: string;
  estRechercheableSansBoutique: boolean;
  visibleAcheteurSimple: boolean;
};

export const TYPES_COMPTE_WENZE: Record<TypeCompteWenze, TypeCompteMeta> = {
  acheteur: {
    id: "acheteur",
    label: "Acheteur",
    titreCourt: "Acheteur",
    icon: "🛒",
    description:
      "Compte acheteur — achats, abonnements occasionnels uniquement sans espace pro, exclu des recherches publiques sans boutique",
    categorieId: "client",
    regime: "client-occasionnel",
    estRechercheableSansBoutique: false,
    visibleAcheteurSimple: false,
  },
  detail: {
    id: "detail",
    label: "Vente en détail",
    titreCourt: "Détail",
    icon: "🛍️",
    description:
      "Boutique de vente au détail — visible dès création et accessible aux acheteurs",
    categorieId: "commerces-services",
    regime: "petites-activites",
    estRechercheableSansBoutique: true,
    visibleAcheteurSimple: true,
  },
  grossiste: {
    id: "grossiste",
    label: "Grossiste et autres",
    titreCourt: "Gros & Autres",
    icon: "🏭",
    description:
      "Espace grossiste, dépôt, production, import et autres activités — soumis aux règles d'accès gros / DG",
    categorieId: "gros-autres",
    regime: "grossiste",
    estRechercheableSansBoutique: true,
    visibleAcheteurSimple: false,
  },
  prestataire: {
    id: "prestataire",
    label: "Prestataire de service",
    titreCourt: "Prestataire",
    icon: "🛠️",
    description:
      "Espace prestataire de service — visible dès création et accessible aux acheteurs",
    categorieId: "commerces-services",
    regime: "prestataire",
    estRechercheableSansBoutique: true,
    visibleAcheteurSimple: true,
  },
};

export const TYPES_COMPTE_LISTE: TypeCompteMeta[] = [
  TYPES_COMPTE_WENZE.acheteur,
  TYPES_COMPTE_WENZE.detail,
  TYPES_COMPTE_WENZE.grossiste,
  TYPES_COMPTE_WENZE.prestataire,
];

export type Activite = {
  id: string;
  label: string;
  slug: string;
  regime: string;
  typeCompte?: TypeCompteWenze;
};

export type Categorie = {
  id: string;
  numero: string;
  titre: string;
  titreCourt: string;
  icon: string;
  description: string;
  activites: Activite[];
  regime: string;
  couleur: string;
  typeCompte?: TypeCompteWenze;
};

export const CATEGORIES_WENZE: Categorie[] = [
  {
    id: "commerces-services",
    numero: "01",
    titre: "Vente en détail & Prestataires de service",
    titreCourt: "Détail & Services",
    icon: "🛍️",
    description:
      "Vente en détail, prestataires de service, technique, alimentation, beauté — filtre catalogue",
    regime: "petites-activites",
    couleur: "#6C3CE0",
    typeCompte: "detail",
    activites: [
      {
        id: "cs1",
        label: "Vente en détail",
        slug: "detail",
        regime: "petites-activites",
        typeCompte: "detail",
      },
      {
        id: "cs2",
        label: "Prestataire de service",
        slug: "prestataire",
        regime: "prestataire",
        typeCompte: "prestataire",
      },
      {
        id: "cs3",
        label: "Services & Technique",
        slug: "service",
        regime: "petites-activites",
        typeCompte: "prestataire",
      },
      {
        id: "cs4",
        label: "Alimentation & Restauration",
        slug: "alimentation",
        regime: "petites-activites",
        typeCompte: "detail",
      },
      {
        id: "cs5",
        label: "Beauté & Mode",
        slug: "beaute",
        regime: "petites-activites",
        typeCompte: "detail",
      },
    ],
  },
  {
    id: "gros-autres",
    numero: "02",
    titre: "Grossiste et autres activités",
    titreCourt: "Grossiste & Autres",
    icon: "🏭",
    description:
      "Grossistes, dépôts, production, import, autres activités — filtre catalogue",
    regime: "grossiste",
    couleur: "#111111",
    typeCompte: "grossiste",
    activites: [
      {
        id: "ga1",
        label: "Grossiste",
        slug: "gros",
        regime: "grossiste",
        typeCompte: "grossiste",
      },
      {
        id: "ga2",
        label: "Autres activités & Production",
        slug: "autres",
        regime: "grossiste",
        typeCompte: "grossiste",
      },
    ],
  },
  {
    id: "client",
    numero: "03",
    titre: "Acheteur — Occasionnel",
    titreCourt: "Acheteur / Occasionnel",
    icon: "🛒",
    description:
      "Compte acheteur — abonnements occasionnels uniquement sans boutique",
    regime: "client-occasionnel",
    couleur: "#FF8C00",
    typeCompte: "acheteur",
    activites: [
      {
        id: "cl1",
        label: "Achat & Occasionnel",
        slug: "occasionnel",
        regime: "client-occasionnel",
        typeCompte: "acheteur",
      },
      {
        id: "cl2",
        label: "Vidéo occasionnelle",
        slug: "video-occ",
        regime: "client-occasionnel",
        typeCompte: "acheteur",
      },
    ],
  },
];

export const CATEGORIES_ALIAS: Record<string, string> = {
  commerce: "commerces-services",
  detail: "commerces-services",
  "vente-en-detail": "commerces-services",
  "vente en détail": "commerces-services",
  prestataire: "commerces-services",
  "prestataire-de-service": "commerces-services",
  "prestataire de service": "commerces-services",
  beaute: "commerces-services",
  technique: "commerces-services",
  alimentation: "commerces-services",
  menage: "commerces-services",
  evenement: "commerces-services",
  evenementiel: "commerces-services",
  "commerce-general": "commerces-services",
  "beaute-mode": "commerces-services",
  "technique-btp": "commerces-services",
  grossiste: "gros-autres",
  "grossiste-et-autres": "gros-autres",
  "grossiste et autres": "gros-autres",
  production: "gros-autres",
  autres: "gros-autres",
  occasionnelle: "client",
  occasionnel: "client",
  "client-occasionnel": "client",
  acheteur: "client",
  client: "client",
};

export function normalizeTypeCompte(raw: any): TypeCompteWenze {
  if (!raw) return "acheteur";
  const v = String(raw).toLowerCase().trim();
  if (
    v.includes("prestataire") ||
    v.includes("service") ||
    v.includes("technicien") ||
    v.includes("tout-travaux")
  ) {
    return "prestataire";
  }
  if (
    v.includes("grossiste") ||
    v === "gros" ||
    v.includes("autre") ||
    v.includes("production") ||
    v.includes("import") ||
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

export function isComptePublicRecherche(compte: any): boolean {
  if (!compte || typeof compte !== "object") return false;
  const typeCompte = normalizeTypeCompte(
    compte.typeCompte ||
      compte.type_compte ||
      compte.role ||
      compte.activiteSlug ||
      compte.activite
  );
  const aBoutique = Boolean(
    compte.aBoutique ||
      compte.boutique_id ||
      compte.nomBoutique ||
      compte.nomEtablissement
  );
  if (typeCompte === "acheteur" && !aBoutique) {
    return false;
  }
  return compte.searchable !== false && compte.is_visible !== false;
}

export function normalizeCategorie(raw: string): string {
  if (!raw) return "commerces-services";
  const lower = raw.toLowerCase().trim();
  if (CATEGORIES_ALIAS[lower]) return CATEGORIES_ALIAS[lower];
  if (
    lower.includes("client") ||
    lower.includes("acheteur") ||
    lower.includes("occasion")
  ) {
    return "client";
  }
  if (
    lower.includes("gros") ||
    lower.includes("production") ||
    lower.includes("import") ||
    lower.includes("autre")
  ) {
    return "gros-autres";
  }
  return "commerces-services";
}

export function getCategorieById(id: string): Categorie {
  if (!id) return CATEGORIES_WENZE[0];
  const normalized = normalizeCategorie(id);
  return (
    CATEGORIES_WENZE.find((c) => c.id === normalized) || CATEGORIES_WENZE[0]
  );
}

export function getActiviteById(catId: string, actSlug: string): Activite {
  const cat = getCategorieById(catId);
  if (!actSlug) return cat.activites[0];
  const lower = actSlug.toLowerCase();
  return (
    cat.activites.find(
      (a) => a.slug === lower || a.label.toLowerCase().includes(lower)
    ) || cat.activites[0]
  );
}

export function getAllActivites() {
  return CATEGORIES_WENZE.flatMap((c) =>
    c.activites.map((a) => ({
      id: a.id,
      label: a.label,
      slug: a.slug,
      regime: a.regime,
      typeCompte: a.typeCompte || c.typeCompte || "detail",
      categorieId: c.id,
      categorieTitre: c.titreCourt,
    }))
  );
}

export function normalizeActivite(raw: string): string {
  if (!raw) return "detail";
  const lower = raw.toLowerCase().trim();
  if (lower.includes("gros")) return "gros";
  if (lower.includes("autre")) return "autres";
  if (lower.includes("prestataire")) return "prestataire";
  if (lower.includes("service")) return "service";
  if (lower.includes("occasion") || lower.includes("acheteur")) {
    return "occasionnel";
  }
  return "detail";
}

export function isCategorieValide(id: string): boolean {
  if (!id) return false;
  const norm = normalizeCategorie(id);
  return CATEGORIES_WENZE.some((c) => c.id === norm);
}

export function getCategorieByActiviteSlug(actSlug: string): Categorie {
  const norm = normalizeActivite(actSlug);
  if (norm === "gros" || norm === "autres") return CATEGORIES_WENZE[1];
  if (norm === "occasionnel") return CATEGORIES_WENZE[2];
  return CATEGORIES_WENZE[0];
}

export const NOMBRE_METIERS = 4;
export const NOMBRE_CATEGORIES = 3;

export const CATEGORIES_OPTIONS = CATEGORIES_WENZE.map((c) => ({
  value: c.id,
  label: `${c.icon} ${c.titreCourt}`,
  fullLabel: `${c.icon} ${c.titre}`,
  regime: c.regime,
  numero: c.numero,
  couleur: c.couleur,
  typeCompte: c.typeCompte || "detail",
}));

export function getAllSousCategoriesLabels(): string[] {
  return CATEGORIES_WENZE.flatMap((c) => c.activites.map((a) => a.label));
}

export function getCategorieCouleur(id: string) {
  return getCategorieById(id).couleur;
}
export function getCategorieIcon(id: string) {
  return getCategorieById(id).icon;
}
export function isSoudeurOrToutTravaux(slug: string) {
  return normalizeCategorie(slug) === "commerces-services";
}
