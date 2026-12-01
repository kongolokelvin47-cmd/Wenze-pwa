"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";
import {
  getTauxCDFActif,
  getGrilleTarifaireComplete,
  chargerConfigTarifsDepuisSupabase,
  usd,
  toCDFString,
} from "@/lib/paiement";

type PorteeLogistique = "QUARTIER" | "COMMUNE_PROVINCE" | "PAYS_INTERNATIONAL";
type TypeVisibleAcheteur = "TOUS" | "DETAIL" | "PRESTATAIRE";
type TypeEspacePro = "detail" | "grossiste" | "prestataire";
type OngletDashboard =
  | "APERCU"
  | "RECHERCHE"
  | "OCCASIONNEL"
  | "BOUTIQUE_PRO"
  | "NOTIFICATIONS";

interface CommandeAcheteur {
  id: string;
  titre: string;
  vendeur: string;
  whatsapp?: string;
  quartier?: string;
  commune?: string;
  province?: string;
  quantite: number;
  montantUSD: number;
  statut: string;
  date: string;
}

function cleanWa(n: unknown): string {
  return (n ?? "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");
}

function lireUtilisateurLocal(): any {
  try {
    if (typeof window === "undefined") return null;
    const s: any = lireSession();
    if (s && typeof s === "object") return s;
    const raw = window.localStorage.getItem("wenze_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getOwnerKey(user: any): string {
  if (!user) return "";
  const wa = cleanWa(
    user.ownerWhatsapp || user.whatsapp || user.phone_e164 || user.telephone
  );
  const id = String(user.id || user.uid || user.email || "").trim();
  return wa || id || "";
}

function safeParseList(key: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function estAcheteurPur(user: any): boolean {
  const role = String(user?.role || user?.user_type || "client")
    .trim()
    .toLowerCase();
  const aBoutique = Boolean(
    user?.aBoutique ||
      user?.boutique_id ||
      user?.nomBoutique ||
      user?.nomEtablissement ||
      ["vendeur", "grossiste", "prestataire", "boutique"].includes(role)
  );
  return !aBoutique && (role === "client" || role === "acheteur" || role === "");
}

function estVisibleDansRecherchePublique(profilOuAnnonce: any): boolean {
  const role = String(
    profilOuAnnonce?.role ||
      profilOuAnnonce?.user_type ||
      profilOuAnnonce?.typeCompte ||
      ""
  )
    .trim()
    .toLowerCase();

  // Un acheteur simple n'a jamais le droit d'apparaître dans la recherche publique
  if (
    (role === "client" ||
      role === "acheteur" ||
      profilOuAnnonce?.estAcheteur === true) &&
    !profilOuAnnonce?.aBoutique
  ) {
    return false;
  }

  return true;
}

function classifierOffreDetailOuPrestataire(
  item: any
): "DETAIL" | "PRESTATAIRE" | null {
  if (!estVisibleDansRecherchePublique(item)) return null;
  if (
    item?.is_visible === false ||
    item?.is_public === false ||
    item?.masque === true
  ) {
    return null;
  }

  const typeOffre = String(
    item?.typeAnnonce ||
      item?.typeOffre ||
      item?.typeEspacePro ||
      item?.categorie ||
      item?.type ||
      ""
  )
    .trim()
    .toLowerCase();

  if (
    typeOffre.includes("gros") ||
    typeOffre.includes("grossiste") ||
    typeOffre.includes("b2b")
  ) {
    return null;
  }

  if (
    typeOffre.includes("prestataire") ||
    typeOffre.includes("service") ||
    typeOffre.includes("prestation") ||
    String(item?.categorieId || "").toLowerCase().includes("service")
  ) {
    return "PRESTATAIRE";
  }

  return "DETAIL";
}

function pousserNotificationPersonnelle(
  user: any,
  titre: string,
  message: string,
  lien = "/acheteur"
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(user);
    if (!owner) return;

    const notifKey = `wenze_notifications_perso_${owner}`;
    const prev = safeParseList(notifKey);
    const entry = {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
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
      lien,
      lu: false,
    };

    window.localStorage.setItem(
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
          lien,
          lu: false,
        })
        .then(() => {});
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function AcheteurDashboard() {
  const [onglet, setOnglet] = useState<OngletDashboard>("APERCU");
  const [user, setUser] = useState<any>(null);
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const [grilleTarifs, setGrilleTarifs] = useState(() =>
    getGrilleTarifaireComplete()
  );
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [panierItems, setPanierItems] = useState<any[]>([]);
  const [commandes, setCommandes] = useState<CommandeAcheteur[]>([]);
  const [favoris, setFavoris] = useState<any[]>([]);
  const [notificationsPerso, setNotificationsPerso] = useState<any[]>([]);

  const [inscriptionRapide, setInscriptionRapide] = useState({
    nom: "",
    telephone: "",
    quartier: "",
    commune: "Gombe",
    province: "Kinshasa",
    pays: "RD Congo",
  });
  const [messageStatut, setMessageStatut] = useState("");

  const [creationPro, setCreationPro] = useState({
    nomBoutique: "",
    typeEspace: "detail" as TypeEspacePro,
    descriptionOffre: "",
    prixUSD: "10",
  });
  const [messagePro, setMessagePro] = useState("");

  // Recherche logistique : 1. Quartier -> 2. Commune & Province -> 3. Pays / International
  const [requete, setRequete] = useState("");
  const [porteeLogistique, setPorteeLogistique] =
    useState<PorteeLogistique>("QUARTIER");
  const [filtreType, setFiltreType] = useState<TypeVisibleAcheteur>("TOUS");
  const [zoneQuartier, setZoneQuartier] = useState("");
  const [zoneCommune, setZoneCommune] = useState("Gombe");
  const [zoneProvince, setZoneProvince] = useState("Kinshasa");
  const [zonePays, setZonePays] = useState("RD Congo");

  const chargerDonneesSupabase = useCallback(
    async (activeUser: any, owner: string, ownerWa9: string) => {
      if (!supabase?.from) return;

      try {
        // 1. Annonces publiques (vente détail & prestataires visibles)
        const { data: annRows } = await supabase
          .from("annonces")
          .select("*")
          .neq("is_visible", false)
          .order("created_at", { ascending: false })
          .limit(100);

        if (Array.isArray(annRows) && annRows.length > 0) {
          setAnnonces(annRows);
          window.localStorage.setItem(
            "wenze_annonces_list",
            JSON.stringify(annRows)
          );
        }
      } catch {}

      try {
        // 2. Commandes de l'acheteur
        let queryCmd = supabase
          .from("commandes")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(30);

        if (activeUser?.id) {
          queryCmd = queryCmd.eq("acheteur_id", String(activeUser.id));
        } else if (ownerWa9) {
          queryCmd = queryCmd.eq("acheteur_whatsapp", ownerWa9);
        }

        const { data: cmdRows } = await queryCmd;
        if (Array.isArray(cmdRows) && cmdRows.length > 0) {
          const mappedCmds: CommandeAcheteur[] = cmdRows.map((r: any) => ({
            id: String(r.id),
            titre: r.produit_nom || r.titre || "Commande",
            vendeur: r.vendeur_nom || r.boutique_nom || "Boutique RDC",
            whatsapp: r.vendeur_whatsapp || "",
            quartier: r.quartier || "",
            commune: r.commune || "Kinshasa",
            province: r.province || "Kinshasa",
            quantite: Math.max(1, Number(r.quantite || 1)),
            montantUSD: Number(r.totalUSD ?? r.total_usd ?? r.total ?? 0),
            statut: String(r.statut || "en_attente"),
            date: r.created_at
              ? new Date(r.created_at).toLocaleDateString("fr-FR")
              : "",
          }));
          setCommandes(mappedCmds);
        }
      } catch {}

      try {
        // 3. Favoris de l'acheteur
        if (owner || activeUser?.id) {
          const favOwner = String(activeUser?.id || owner);
          const { data: favRows } = await supabase
            .from("favoris")
            .select("*")
            .eq("owner_key", favOwner)
            .limit(50);

          if (Array.isArray(favRows) && favRows.length > 0) {
            setFavoris(favRows);
            window.localStorage.setItem("wenze_favoris", JSON.stringify(favRows));
          }
        }
      } catch {}

      try {
        // 4. Notifications personnelles
        if (owner) {
          const { data: notifRows } = await supabase
            .from("notifications_perso")
            .select("*")
            .eq("owner_key", owner)
            .order("created_at", { ascending: false })
            .limit(60);

          if (Array.isArray(notifRows) && notifRows.length > 0) {
            const localNotifs = safeParseList(
              `wenze_notifications_perso_${owner}`
            );
            const merged = [...notifRows, ...localNotifs];
            setNotificationsPerso(merged);
            window.localStorage.setItem(
              `wenze_notifications_perso_${owner}`,
              JSON.stringify(merged.slice(0, 60))
            );
          }
        }
      } catch {}
    },
    []
  );

  const synchroniserDashboard = useCallback(async () => {
    if (typeof window === "undefined") return;
    setTauxActif(getTauxCDFActif());
    setGrilleTarifs(getGrilleTarifaireComplete());

    const localU = lireUtilisateurLocal();
    let authUser: any = null;
    try {
      const { data } = await supabase.auth.getUser();
      authUser = data?.user || null;
    } catch {}

    const activeUser = localU || authUser;
    setUser(activeUser);

    const owner = getOwnerKey(activeUser);
    const ownerWa9 = cle9(owner);

    if (activeUser) {
      setZoneQuartier((prev) => prev || String(activeUser.quartier || ""));
      setZoneCommune((prev) => prev || String(activeUser.commune || "Gombe"));
      setZoneProvince(
        (prev) => prev || String(activeUser.province || "Kinshasa")
      );
      setZonePays((prev) => prev || String(activeUser.pays || "RD Congo"));

      if (owner) {
        setNotificationsPerso(
          safeParseList(`wenze_notifications_perso_${owner}`)
        );
      }
    }

    setPanierItems(safeParseList("wenze_panier"));
    setFavoris(safeParseList("wenze_favoris"));
    setAnnonces(safeParseList("wenze_annonces_list"));

    try {
      await hydraterDepuisSupabase();
      if (supabase) {
        await chargerConfigTarifsDepuisSupabase(supabase);
      }
      setTauxActif(getTauxCDFActif());
      setGrilleTarifs(getGrilleTarifaireComplete());
      await chargerDonneesSupabase(activeUser, owner, ownerWa9);
    } catch {}
  }, [chargerDonneesSupabase]);

  useEffect(() => {
    void synchroniserDashboard();
    if (typeof window === "undefined") return;
    const onSync = () => {
      void synchroniserDashboard();
    };
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-notifications-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-notifications-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
      window.removeEventListener("wenze_annonces_updated", onSync);
    };
  }, [synchroniserDashboard]);

  const inscrireAcheteurTempsReel = (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof window === "undefined") return;
    const nomClean = inscriptionRapide.nom.trim();
    const waClean = cleanWa(inscriptionRapide.telephone);
    if (!nomClean || !waClean) {
      setMessageStatut("Nom et numéro WhatsApp requis pour l'inscription.");
      return;
    }

    const nouveauAcheteur = {
      id: `ach_${waClean || Date.now()}`,
      nom: nomClean,
      telephone: inscriptionRapide.telephone.trim(),
      whatsapp: waClean,
      ownerWhatsapp: waClean,
      role: "acheteur",
      user_type: "client",
      estAcheteur: true,
      aBoutique: false,
      searchable: false,
      quartier: inscriptionRapide.quartier.trim(),
      commune: inscriptionRapide.commune.trim() || "Kinshasa",
      province: inscriptionRapide.province.trim() || "Kinshasa",
      pays: inscriptionRapide.pays.trim() || "RD Congo",
      inscritLe: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem("wenze_user", JSON.stringify(nouveauAcheteur));
      const allUsers = safeParseList("wenze_all_users").filter(
        (u: any) =>
          cleanWa(u?.ownerWhatsapp || u?.whatsapp || u?.telephone) !== waClean
      );
      window.localStorage.setItem(
        "wenze_all_users",
        JSON.stringify([nouveauAcheteur, ...allUsers])
      );
    } catch {}

    if (supabase?.from) {
      void supabase
        .from("profiles")
        .upsert(
          {
            id: nouveauAcheteur.id,
            nom: nouveauAcheteur.nom,
            whatsapp: nouveauAcheteur.whatsapp,
            role: "acheteur",
            a_boutique: false,
            searchable: false,
            quartier: nouveauAcheteur.quartier,
            commune: nouveauAcheteur.commune,
            province: nouveauAcheteur.province,
            pays: nouveauAcheteur.pays,
          },
          { onConflict: "id" }
        )
        .then(() => {});
    }

    setUser(nouveauAcheteur);
    setZoneQuartier(nouveauAcheteur.quartier);
    setZoneCommune(nouveauAcheteur.commune);
    setZoneProvince(nouveauAcheteur.province);
    setZonePays(nouveauAcheteur.pays);
    setMessageStatut(
      "Inscription active en temps réel (compte acheteur exclu de la recherche)."
    );

    pousserNotificationPersonnelle(
      nouveauAcheteur,
      "Dashboard Acheteur activé",
      `Votre compte acheteur (${nouveauAcheteur.commune}, ${nouveauAcheteur.province}) est prêt.`,
      "/acheteur"
    );
    notifierFluxDG(
      "compte",
      `Nouvel acheteur inscrit : ${nouveauAcheteur.nom} (${nouveauAcheteur.commune}) — non indexé recherche`,
      {
        role: "acheteur",
        searchable: false,
        commune: nouveauAcheteur.commune,
        province: nouveauAcheteur.province,
      }
    );
  };

  const creerEspaceProBoutique = (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof window === "undefined") return;

    const baseUser = user || lireUtilisateurLocal();
    const waClean = cleanWa(
      baseUser?.ownerWhatsapp ||
        baseUser?.whatsapp ||
        baseUser?.telephone ||
        inscriptionRapide.telephone
    );
    const nomBoutiqueClean = creationPro.nomBoutique.trim();

    if (!nomBoutiqueClean) {
      setMessagePro("Indique le nom de ta boutique ou espace pro.");
      return;
    }

    const roleCible =
      creationPro.typeEspace === "grossiste"
        ? "grossiste"
        : creationPro.typeEspace === "prestataire"
        ? "prestataire"
        : "vendeur";

    const typeAnnoncePro =
      creationPro.typeEspace === "grossiste"
        ? "gros"
        : creationPro.typeEspace === "prestataire"
        ? "prestataire"
        : "detail";

    const profilProMaj = {
      ...(baseUser || {}),
      id: baseUser?.id || `pro_${waClean || Date.now()}`,
      nom: baseUser?.nom || inscriptionRapide.nom.trim() || nomBoutiqueClean,
      nomBoutique: nomBoutiqueClean,
      nomEtablissement: nomBoutiqueClean,
      whatsapp: waClean || baseUser?.whatsapp || "",
      ownerWhatsapp: waClean || baseUser?.ownerWhatsapp || "",
      role: roleCible,
      user_type: roleCible,
      aBoutique: true,
      estAcheteur: false,
      searchable: true,
      quartier:
        baseUser?.quartier || inscriptionRapide.quartier.trim() || zoneQuartier,
      commune:
        baseUser?.commune ||
        inscriptionRapide.commune.trim() ||
        zoneCommune ||
        "Gombe",
      province:
        baseUser?.province ||
        inscriptionRapide.province.trim() ||
        zoneProvince ||
        "Kinshasa",
      pays:
        baseUser?.pays ||
        inscriptionRapide.pays.trim() ||
        zonePays ||
        "RD Congo",
      espaceProCreeLe: new Date().toISOString(),
    };

    const prixVal = Math.max(0, Number(creationPro.prixUSD || 0));
    const nouvelleVitrinePro = {
      id: `bout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      titre:
        creationPro.descriptionOffre.trim() ||
        `${nomBoutiqueClean} — Espace Pro`,
      nom: nomBoutiqueClean,
      vendeur: nomBoutiqueClean,
      nomBoutique: nomBoutiqueClean,
      whatsapp: profilProMaj.whatsapp,
      ownerWhatsapp: profilProMaj.ownerWhatsapp,
      role: roleCible,
      aBoutique: true,
      searchable: true,
      typeAnnonce: typeAnnoncePro,
      typeOffre: typeAnnoncePro,
      prixUSD: prixVal,
      prix: prixVal,
      quartier: profilProMaj.quartier,
      commune: profilProMaj.commune,
      province: profilProMaj.province,
      pays: profilProMaj.pays,
      is_visible: true,
      is_public: true,
      createdAt: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem("wenze_user", JSON.stringify(profilProMaj));
      const allUsers = safeParseList("wenze_all_users").filter(
        (u: any) =>
          cleanWa(u?.ownerWhatsapp || u?.whatsapp || u?.telephone) !== waClean
      );
      window.localStorage.setItem(
        "wenze_all_users",
        JSON.stringify([profilProMaj, ...allUsers])
      );

      const currentAnnonces = safeParseList("wenze_annonces_list");
      const nextAnnonces = [nouvelleVitrinePro, ...currentAnnonces];
      window.localStorage.setItem(
        "wenze_annonces_list",
        JSON.stringify(nextAnnonces)
      );
      setAnnonces(nextAnnonces);
    } catch {}

    if (supabase?.from) {
      void supabase
        .from("annonces")
        .insert({
          titre: nouvelleVitrinePro.titre,
          vendeur: nouvelleVitrinePro.vendeur,
          nom_boutique: nouvelleVitrinePro.nomBoutique,
          whatsapp: nouvelleVitrinePro.whatsapp,
          type_annonce: typeAnnoncePro,
          prix_usd: prixVal,
          quartier: nouvelleVitrinePro.quartier,
          commune: nouvelleVitrinePro.commune,
          province: nouvelleVitrinePro.province,
          pays: nouvelleVitrinePro.pays,
          is_visible: true,
        })
        .then(() => {});
    }

    setUser(profilProMaj);
    setCreationPro({
      nomBoutique: "",
      typeEspace: "detail",
      descriptionOffre: "",
      prixUSD: "10",
    });
    setMessagePro(
      `Boutique "${nomBoutiqueClean}" activée : elle est désormais visible pour les autres acheteurs.`
    );

    pousserNotificationPersonnelle(
      profilProMaj,
      "Boutique / Espace Pro visible",
      `Votre espace "${nomBoutiqueClean}" (${roleCible}) est maintenant visible aux acheteurs.`,
      "/acheteur"
    );
    notifierFluxDG(
      "boutique",
      `Espace pro activé : ${nomBoutiqueClean} (${roleCible}) — visible aux acheteurs`,
      {
        nomBoutique: nomBoutiqueClean,
        role: roleCible,
        searchable: true,
        commune: profilProMaj.commune,
      }
    );

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("wenze_annonces_updated"));
      window.dispatchEvent(new Event("wenze-update"));
    }
  };

  const toggleFavori = (off: any) => {
    if (typeof window === "undefined") return;
    const owner = String(user?.id || getOwnerKey(user) || "invite");
    const idOff = String(off?.id || off?.titre || "");
    const existe = favoris.some(
      (f: any) => String(f?.annonce_id || f?.id || "") === idOff
    );

    const nextFavs = existe
      ? favoris.filter(
          (f: any) => String(f?.annonce_id || f?.id || "") !== idOff
        )
      : [
          {
            id: `fav_${Date.now()}`,
            annonce_id: idOff,
            owner_key: owner,
            titre: off?.titre || off?.nom || "Offre",
            prixUSD: Number(off?.prixUSD ?? off?.prix ?? 0),
            commune: off?.commune || "Kinshasa",
            quartier: off?.quartier || "",
          },
          ...favoris,
        ];

    setFavoris(nextFavs);
    window.localStorage.setItem("wenze_favoris", JSON.stringify(nextFavs));

    if (supabase?.from && owner !== "invite") {
      if (existe) {
        void supabase
          .from("favoris")
          .delete()
          .eq("owner_key", owner)
          .eq("annonce_id", idOff)
          .then(() => {});
      } else {
        void supabase
          .from("favoris")
          .insert({
            owner_key: owner,
            annonce_id: idOff,
            titre: off?.titre || off?.nom || "Offre",
            prix_usd: Number(off?.prixUSD ?? off?.prix ?? 0),
            commune: off?.commune || "Kinshasa",
            quartier: off?.quartier || "",
          })
          .then(() => {});
      }
    }

    pousserNotificationPersonnelle(
      user,
      existe ? "Retiré des favoris" : "Ajouté aux favoris",
      `${off?.titre || off?.nom || "Offre"} (${off?.commune || "Kinshasa"})`,
      "/acheteur"
    );
  };

  const marquerNotificationsLues = () => {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(user);
    if (!owner) return;
    const key = `wenze_notifications_perso_${owner}`;
    const maj = notificationsPerso.map((n: any) => ({ ...n, lu: true }));
    window.localStorage.setItem(key, JSON.stringify(maj));
    setNotificationsPerso(maj);

    if (supabase?.from) {
      void supabase
        .from("notifications_perso")
        .update({ lu: true })
        .eq("owner_key", owner)
        .then(() => {});
    }

    window.dispatchEvent(new Event("wenze-notifications-update"));
  };

  const acheteurPur = estAcheteurPur(user);

  const panierCount = useMemo(
    () =>
      panierItems.reduce(
        (acc: number, it: any) =>
          acc + Math.max(1, Number(it?.quantite ?? it?.qty ?? 1)),
        0
      ),
    [panierItems]
  );

  const panierTotalUSD = useMemo(
    () =>
      panierItems.reduce((acc: number, it: any) => {
        const q = Math.max(1, Number(it?.quantite ?? it?.qty ?? 1));
        const p = Number(it?.prixUSD ?? it?.prix ?? it?.price ?? 0);
        return acc + p * q;
      }, 0),
    [panierItems]
  );

  const nonLuesCount = useMemo(
    () => notificationsPerso.filter((n: any) => !n?.lu).length,
    [notificationsPerso]
  );

  const resultatsRecherche = useMemo(() => {
    const q = requete.trim().toLowerCase();
    const qQuartier = zoneQuartier.trim().toLowerCase();
    const qCommune = zoneCommune.trim().toLowerCase();
    const qProvince = zoneProvince.trim().toLowerCase();
    const qPays = zonePays.trim().toLowerCase();

    return annonces
      .map((item) => {
        const typeClasse = classifierOffreDetailOuPrestataire(item);
        if (!typeClasse) return null;
        if (filtreType !== "TOUS" && typeClasse !== filtreType) return null;

        const titreStr = String(item?.titre || item?.nom || "").toLowerCase();
        const descStr = String(item?.description || "").toLowerCase();
        const vendeurStr = String(
          item?.vendeur || item?.nomBoutique || ""
        ).toLowerCase();
        const itemQuartier = String(item?.quartier || "").toLowerCase();
        const itemCommune = String(item?.commune || "").toLowerCase();
        const itemProvince = String(item?.province || "").toLowerCase();
        const itemPays = String(item?.pays || "rd congo").toLowerCase();

        if (
          q &&
          !titreStr.includes(q) &&
          !descStr.includes(q) &&
          !vendeurStr.includes(q) &&
          !itemQuartier.includes(q) &&
          !itemCommune.includes(q)
        ) {
          return null;
        }

        // Priorité logistique : 1. Quartier -> 2. Commune & Province -> 3. Pays / International
        let priorite = 3;
        if (qQuartier && itemQuartier.includes(qQuartier)) {
          priorite = 1;
        } else if (
          (qCommune && itemCommune.includes(qCommune)) ||
          (qProvince && itemProvince.includes(qProvince))
        ) {
          priorite = 2;
        }

        if (porteeLogistique === "QUARTIER") {
          if (qQuartier && !itemQuartier.includes(qQuartier)) return null;
        } else if (porteeLogistique === "COMMUNE_PROVINCE") {
          const okComm = !qCommune || itemCommune.includes(qCommune);
          const okProv = !qProvince || itemProvince.includes(qProvince);
          if (!okComm && !okProv) return null;
        } else if (porteeLogistique === "PAYS_INTERNATIONAL") {
          if (qPays && !itemPays.includes(qPays) && priorite === 3) {
            // Maintient l'accès international
          }
        }

        return {
          ...item,
          _typeClasse: typeClasse,
          _prioriteLogistique: priorite,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => a._prioriteLogistique - b._prioriteLogistique);
  }, [
    annonces,
    requete,
    filtreType,
    porteeLogistique,
    zoneQuartier,
    zoneCommune,
    zoneProvince,
    zonePays,
  ]);

  const offresOccasionnelles = useMemo(
    () =>
      Array.isArray(grilleTarifs?.occasionnel) ? grilleTarifs.occasionnel : [],
    [grilleTarifs]
  );

  return (
    <div
      className="p-4 space-y-5 min-h-screen pb-28 max-w-5xl mx-auto"
      style={{ background: "var(--wenze-bg, #F9FAFB)" }}
    >
      {/* EN-TÊTE DASHBOARD ACHETEUR */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">Dashboard Acheteur</h1>
          <p className="text-xs text-gray-500">
            {user?.nom ? `${user.nom} • ` : ""}
            {user?.aBoutique
              ? `Espace Pro actif : ${
                  user.nomBoutique || user.nomEtablissement
                } (visible aux acheteurs)`
              : "Compte acheteur (masqué dans la recherche)"}
            {" • "}Taux 1 $ = {tauxActif.toLocaleString("fr-FR")} FC • 0 %
            commission
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/panier"
            className="text-xs font-black px-3.5 py-2 rounded-xl text-white"
            style={{ background: "var(--wenze-btn, #111111)" }}
          >
            🛒 Panier ({panierCount})
          </Link>
          <Link
            href="/"
            className="text-xs font-bold px-3.5 py-2 rounded-xl bg-white border"
          >
            Vitrine
          </Link>
        </div>
      </header>

      {/* BARRE DE NAVIGATION ACHETEUR (ONGLETS) */}
      <nav
        aria-label="Navigation Dashboard Acheteur"
        className="flex flex-wrap gap-2 text-xs"
      >
        {(
          [
            { id: "APERCU", label: "📊 Aperçu & Commandes" },
            {
              id: "RECHERCHE",
              label: `🔎 Recherche Logistique (${resultatsRecherche.length})`,
            },
            { id: "OCCASIONNEL", label: "🎟️ Occasionnel" },
            { id: "BOUTIQUE_PRO", label: "🏪 Créer Boutique / Pro" },
            {
              id: "NOTIFICATIONS",
              label: `🔔 Notifications (${nonLuesCount})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setOnglet(tab.id)}
            className={`px-3.5 py-2 rounded-xl font-black border transition ${
              onglet === tab.id
                ? "text-white border-transparent"
                : "bg-white text-gray-800"
            }`}
            style={
              onglet === tab.id
                ? { background: "var(--wenze-btn, #111111)" }
                : undefined
            }
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* KPIs ACHETEUR */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div
          className="p-4 rounded-2xl border shadow-sm"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-xs text-gray-500">Panier actif</p>
          <p className="text-xl font-black mt-1">{panierCount} art.</p>
          <p className="text-[11px] font-bold text-orange-600">
            {usd(panierTotalUSD)} / {toCDFString(panierTotalUSD)}
          </p>
        </div>

        <div
          className="p-4 rounded-2xl border shadow-sm"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-xs text-gray-500">Commandes</p>
          <p className="text-xl font-black mt-1">{commandes.length}</p>
          <p className="text-[11px] text-gray-400">Suivi achats</p>
        </div>

        <div
          className="p-4 rounded-2xl border shadow-sm"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <p className="text-xs text-gray-500">Favoris</p>
          <p className="text-xl font-black mt-1">{favoris.length}</p>
          <p className="text-[11px] text-gray-400">
            {user?.aBoutique ? "Pro visible" : "Acheteur masqué"}
          </p>
        </div>

        <div
          className="p-4 rounded-2xl border shadow-sm text-white"
          style={{ background: "var(--wenze-btn, #111111)" }}
        >
          <p className="text-xs text-gray-300">Notifications perso</p>
          <p className="text-xl font-black mt-1">{notificationsPerso.length}</p>
          <p className="text-[11px] text-gray-300">
            {nonLuesCount} non lue(s)
          </p>
        </div>
      </div>

      {/* ONGLET 1 : APERÇU, INSCRIPTION TEMPS RÉEL & COMMANDES */}
      {onglet === "APERCU" ? (
        <div className="space-y-4">
          <section
            className="p-4 rounded-2xl border shadow-sm space-y-3"
            style={{ background: "var(--wenze-surface, #FFFFFF)" }}
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="font-black text-sm">
                ⚡ Inscription Acheteur en Temps Réel
              </h2>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gray-100">
                Non visible dans la recherche
              </span>
            </div>

            <form
              onSubmit={inscrireAcheteurTempsReel}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
            >
              <input
                value={inscriptionRapide.nom}
                onChange={(e) =>
                  setInscriptionRapide({
                    ...inscriptionRapide,
                    nom: e.target.value,
                  })
                }
                placeholder="Nom complet"
                className="border rounded-xl px-3 py-2 bg-white"
              />
              <input
                value={inscriptionRapide.telephone}
                onChange={(e) =>
                  setInscriptionRapide({
                    ...inscriptionRapide,
                    telephone: e.target.value,
                  })
                }
                placeholder="WhatsApp (+243...)"
                className="border rounded-xl px-3 py-2 bg-white"
              />
              <input
                value={inscriptionRapide.quartier}
                onChange={(e) =>
                  setInscriptionRapide({
                    ...inscriptionRapide,
                    quartier: e.target.value,
                  })
                }
                placeholder="1. Quartier"
                className="border rounded-xl px-3 py-2 bg-white"
              />
              <input
                value={inscriptionRapide.commune}
                onChange={(e) =>
                  setInscriptionRapide({
                    ...inscriptionRapide,
                    commune: e.target.value,
                  })
                }
                placeholder="2. Commune"
                className="border rounded-xl px-3 py-2 bg-white"
              />
              <input
                value={inscriptionRapide.province}
                onChange={(e) =>
                  setInscriptionRapide({
                    ...inscriptionRapide,
                    province: e.target.value,
                  })
                }
                placeholder="Province"
                className="border rounded-xl px-3 py-2 bg-white"
              />
              <div className="flex gap-2">
                <input
                  value={inscriptionRapide.pays}
                  onChange={(e) =>
                    setInscriptionRapide({
                      ...inscriptionRapide,
                      pays: e.target.value,
                    })
                  }
                  placeholder="Pays / International"
                  className="flex-1 border rounded-xl px-3 py-2 bg-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl font-black text-white shrink-0"
                  style={{ background: "var(--wenze-btn, #111111)" }}
                >
                  Valider
                </button>
              </div>
            </form>

            {messageStatut ? (
              <p className="text-xs font-bold text-emerald-700">
                {messageStatut}
              </p>
            ) : null}
          </section>

          <section
            className="p-4 rounded-2xl border shadow-sm space-y-2.5"
            style={{ background: "var(--wenze-surface, #FFFFFF)" }}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-black text-sm">📦 Mes commandes récentes</h2>
              <Link
                href="/panier"
                className="text-xs font-bold text-orange-600 underline"
              >
                Ouvrir le panier
              </Link>
            </div>

            {commandes.length === 0 ? (
              <p className="text-xs text-gray-500">
                Aucune commande enregistrée pour l&apos;instant.
              </p>
            ) : (
              commandes.map((cmd) => {
                const wa = cleanWa(cmd.whatsapp);
                return (
                  <div
                    key={cmd.id}
                    className="py-2 border-b last:border-0 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold">
                        {cmd.titre} (x{cmd.quantite})
                      </p>
                      <p className="text-[11px] text-gray-500">
                        {cmd.vendeur} • 📍{" "}
                        {cmd.quartier ? `Q/ ${cmd.quartier} • ` : ""}
                        {cmd.commune || "Kinshasa"}
                        {cmd.date ? ` • ${cmd.date}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {cmd.montantUSD > 0 ? (
                        <span className="font-black text-orange-600">
                          {usd(cmd.montantUSD)} / {toCDFString(cmd.montantUSD)}
                        </span>
                      ) : null}
                      {wa ? (
                        <a
                          href={`https://wa.me/${wa}`}
                          target="_blank"
                          rel="noreferrer"
                          className="bg-green-500 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold"
                        >
                          WhatsApp
                        </a>
                      ) : null}
                      <span className="bg-gray-100 px-2 py-1 rounded-lg text-[11px] font-semibold">
                        {cmd.statut}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </div>
      ) : null}

      {/* ONGLET 2 : RECHERCHE LOGISTIQUE (DÉTAIL & PRESTATAIRE UNIQUEMENT) */}
      {onglet === "RECHERCHE" ? (
        <section
          className="p-4 rounded-2xl border shadow-sm space-y-3"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-black text-sm">
              🔎 Moteur de Recherche Logistique (Vente au Détail &amp;
              Prestataires)
            </h2>
            <span className="text-[11px] font-bold text-orange-600">
              Seuls Détail et Prestataires sont affichés
            </span>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            {(
              [
                { id: "QUARTIER", label: "1. Quartier" },
                { id: "COMMUNE_PROVINCE", label: "2. Commune & Province" },
                { id: "PAYS_INTERNATIONAL", label: "3. Pays / International" },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPorteeLogistique(p.id)}
                className={`px-3 py-1.5 rounded-xl font-black border ${
                  porteeLogistique === p.id
                    ? "bg-black text-white border-black"
                    : "bg-gray-50 text-gray-800"
                }`}
              >
                {p.label}
              </button>
            ))}

            <div className="ml-auto flex gap-1.5">
              {(
                [
                  { id: "TOUS", label: "Détail + Prestataires" },
                  { id: "DETAIL", label: "Vente au détail" },
                  { id: "PRESTATAIRE", label: "Prestataires" },
                ] as const
              ).map((ft) => (
                <button
                  key={ft.id}
                  type="button"
                  onClick={() => setFiltreType(ft.id)}
                  className={`px-2.5 py-1.5 rounded-xl font-bold border ${
                    filtreType === ft.id
                      ? "bg-orange-500 text-white border-orange-500"
                      : "bg-white text-gray-700"
                  }`}
                >
                  {ft.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
            <input
              value={requete}
              onChange={(e) => setRequete(e.target.value)}
              placeholder="Mot-clé produit ou service..."
              className="sm:col-span-2 border rounded-xl px-3 py-2 bg-white"
            />
            <input
              value={zoneQuartier}
              onChange={(e) => setZoneQuartier(e.target.value)}
              placeholder="1. Quartier"
              className="border rounded-xl px-3 py-2 bg-white"
            />
            <input
              value={zoneCommune}
              onChange={(e) => setZoneCommune(e.target.value)}
              placeholder="2. Commune"
              className="border rounded-xl px-3 py-2 bg-white"
            />
            <input
              value={zoneProvince}
              onChange={(e) => setZoneProvince(e.target.value)}
              placeholder="Province"
              className="border rounded-xl px-3 py-2 bg-white"
            />
          </div>

          <div className="space-y-2 pt-1">
            {resultatsRecherche.length === 0 ? (
              <p className="text-xs text-gray-500">
                Aucune offre détail ou prestataire ne correspond à cette zone et
                à ce filtre.
              </p>
            ) : (
              resultatsRecherche.map((off: any) => {
                const pUsd = Number(off?.prixUSD ?? off?.prix ?? 0);
                const estFav = favoris.some(
                  (f: any) =>
                    String(f?.annonce_id || f?.id || "") === String(off.id)
                );
                return (
                  <div
                    key={off.id}
                    className="border rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-orange-100 text-orange-800">
                          {off._typeClasse === "PRESTATAIRE"
                            ? "PRESTATAIRE"
                            : "VENTE AU DÉTAIL"}
                        </span>
                        <b>{off.titre || off.nom || "Offre"}</b>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1">
                        📍 {off.quartier ? `Q/ ${off.quartier} • ` : ""}
                        {off.commune || "Kinshasa"} •{" "}
                        {off.province || "Kinshasa"} •{" "}
                        {off.pays || "RD Congo"}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="font-black text-orange-600">
                          {pUsd > 0
                            ? `${usd(pUsd)} / ${toCDFString(pUsd)}`
                            : "Sur devis"}
                        </p>
                        <Link
                          href={`/produit/${encodeURIComponent(String(off.id))}`}
                          className="inline-block mt-0.5 text-[11px] font-bold underline"
                        >
                          Voir l&apos;offre
                        </Link>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleFavori(off)}
                        className="px-2.5 py-1.5 rounded-lg border text-[11px] font-bold"
                      >
                        {estFav ? "★ Sauvé" : "☆ Favori"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      ) : null}

      {/* ONGLET 3 : ABONNEMENT OCCASIONNEL UNIQUEMENT POUR ACHETEUR PUR */}
      {onglet === "OCCASIONNEL" ? (
        <section
          className="p-4 rounded-2xl border shadow-sm space-y-3"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="font-black text-sm">
                🎟️ Formules Occasionnelles Acheteur
              </h2>
              <p className="text-xs text-gray-500">
                {acheteurPur
                  ? "En tant qu'acheteur sans boutique, seules les options occasionnelles sont accessibles (les abonnements ordinaires sont réservés aux espaces pro)."
                  : "Espace pro actif : accès complet aux formules et abonnements."}
              </p>
            </div>
            {acheteurPur ? (
              <button
                type="button"
                onClick={() => setOnglet("BOUTIQUE_PRO")}
                className="text-xs font-black px-3 py-2 rounded-xl bg-orange-500 text-white"
              >
                Créer une boutique (Détail / Gros / Prestataire)
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            {offresOccasionnelles.map((off: any) => {
              const pUsd = Number(off?.prixUSD ?? 0);
              return (
                <div key={off.id} className="border rounded-xl p-3 space-y-1">
                  <div className="flex justify-between items-center font-black">
                    <span>
                      {off.badge || "⚡"} {off.label}
                    </span>
                    <span className="text-orange-600">{usd(pUsd)}</span>
                  </div>
                  <p className="text-[11px] text-gray-600">
                    {toCDFString(pUsd)} • {off.usage || "Option occasionnelle"}
                  </p>
                  <Link
                    href={`/abonnement?mode=occasionnel&offre=${encodeURIComponent(
                      off.id
                    )}`}
                    className="inline-block mt-1 text-[11px] font-black underline"
                  >
                    Choisir cette option occasionnelle →
                  </Link>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* ONGLET 4 : CRÉATION ESPACE PRO / BOUTIQUE -> VISIBILITÉ ACHETEURS */}
      {onglet === "BOUTIQUE_PRO" ? (
        <section
          className="p-4 rounded-2xl border shadow-sm space-y-3"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="font-black text-sm">
                🏪 Créer un Espace Pro (Boutique)
              </h2>
              <p className="text-xs text-gray-500">
                Dès que tu crées ta boutique (vente en détail, grossiste ou
                prestataire), elle devient visible pour les autres acheteurs.
              </p>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800">
              Visibilité acheteurs activée à la création
            </span>
          </div>

          <form
            onSubmit={creerEspaceProBoutique}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
          >
            <input
              value={creationPro.nomBoutique}
              onChange={(e) =>
                setCreationPro({ ...creationPro, nomBoutique: e.target.value })
              }
              placeholder="Nom de la boutique / espace pro"
              className="border rounded-xl px-3 py-2 bg-white"
            />
            <select
              value={creationPro.typeEspace}
              onChange={(e) =>
                setCreationPro({
                  ...creationPro,
                  typeEspace: e.target.value as TypeEspacePro,
                })
              }
              className="border rounded-xl px-3 py-2 bg-white font-bold"
            >
              <option value="detail">Vente en détail</option>
              <option value="grossiste">Grossiste</option>
              <option value="prestataire">Prestataire de service</option>
            </select>
            <input
              value={creationPro.descriptionOffre}
              onChange={(e) =>
                setCreationPro({
                  ...creationPro,
                  descriptionOffre: e.target.value,
                })
              }
              placeholder="Produit ou service principal"
              className="border rounded-xl px-3 py-2 bg-white"
            />
            <div className="flex gap-2">
              <input
                type="number"
                step="0.5"
                value={creationPro.prixUSD}
                onChange={(e) =>
                  setCreationPro({ ...creationPro, prixUSD: e.target.value })
                }
                placeholder="Prix ($)"
                className="w-24 border rounded-xl px-2.5 py-2 bg-white font-bold"
              />
              <button
                type="submit"
                className="flex-1 px-3 py-2 rounded-xl font-black text-white bg-orange-500"
              >
                Créer boutique
              </button>
            </div>
          </form>

          {messagePro ? (
            <p className="text-xs font-bold text-emerald-700">{messagePro}</p>
          ) : null}
        </section>
      ) : null}

      {/* ONGLET 5 : NOTIFICATIONS PERSONNELLES UNIQUEMENT */}
      {onglet === "NOTIFICATIONS" ? (
        <section
          className="p-4 rounded-2xl border shadow-sm space-y-2"
          style={{ background: "var(--wenze-surface, #FFFFFF)" }}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-black text-sm">🔔 Notifications personnelles</h2>
            {notificationsPerso.length > 0 ? (
              <button
                type="button"
                onClick={marquerNotificationsLues}
                className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-gray-100"
              >
                Tout marquer comme lu
              </button>
            ) : null}
          </div>

          {notificationsPerso.length === 0 ? (
            <p className="text-xs text-gray-500">
              Aucune notification personnelle pour le moment.
            </p>
          ) : (
            notificationsPerso.map((n: any) => (
              <div
                key={n.id}
                className={`border rounded-xl p-2.5 text-xs flex justify-between items-start gap-2 ${
                  n?.lu ? "opacity-70" : "bg-orange-50/40"
                }`}
              >
                <div>
                  <b>{n.titre}</b>
                  <p className="text-[11px] text-gray-600 mt-0.5">
                    {n.message}
                  </p>
                </div>
                <span className="text-[10px] text-gray-400 whitespace-nowrap">
                  {n.date}
                </span>
              </div>
            ))
          )}
        </section>
      ) : null}

      {/* BARRE DE NAVIGATION BASSE ACHETEUR */}
      <div
        className="fixed bottom-0 inset-x-0 border-t px-3 py-2 z-30 backdrop-blur"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-1 text-[11px] font-black">
          <button
            type="button"
            onClick={() => setOnglet("APERCU")}
            className={`px-2.5 py-2 rounded-xl ${
              onglet === "APERCU" ? "bg-black text-white" : "text-gray-700"
            }`}
          >
            Aperçu
          </button>
          <button
            type="button"
            onClick={() => setOnglet("RECHERCHE")}
            className={`px-2.5 py-2 rounded-xl ${
              onglet === "RECHERCHE" ? "bg-black text-white" : "text-gray-700"
            }`}
          >
            Recherche
          </button>
          <button
            type="button"
            onClick={() => setOnglet("OCCASIONNEL")}
            className={`px-2.5 py-2 rounded-xl ${
              onglet === "OCCASIONNEL"
                ? "bg-black text-white"
                : "text-gray-700"
            }`}
          >
            Occasionnel
          </button>
          <button
            type="button"
            onClick={() => setOnglet("BOUTIQUE_PRO")}
            className={`px-2.5 py-2 rounded-xl ${
              onglet === "BOUTIQUE_PRO"
                ? "bg-orange-500 text-white"
                : "text-gray-700"
            }`}
          >
            + Boutique
          </button>
          <Link
            href="/panier"
            className="px-3 py-2 rounded-xl bg-black text-white"
          >
            Panier ({panierCount})
          </Link>
        </div>
      </div>
    </div>
  );
}
