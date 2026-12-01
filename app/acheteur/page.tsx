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

  // Un acheteur sans boutique n'apparaît jamais dans la recherche publique
  if (
    (role === "client" || role === "acheteur" || profilOuAnnonce?.estAcheteur === true) &&
    !profilOuAnnonce?.aBoutique
  ) {
    return false;
  }

  // Dès qu'un espace pro / boutique est créé, il est visible pour les acheteurs
  if (profilOuAnnonce?.aBoutique === true) {
    return true;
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
    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function AcheteurPage() {
  const [user, setUser] = useState<any>(null);
  const [tauxActif, setTauxActif] = useState<number>(() => getTauxCDFActif());
  const [grilleTarifs, setGrilleTarifs] = useState(() =>
    getGrilleTarifaireComplete()
  );
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [notificationsPerso, setNotificationsPerso] = useState<any[]>([]);

  const [inscriptionRapide, setInscriptionRapide] = useState({
    nom: "",
    telephone: "",
    quartier: "",
    commune: "Gombe",
    province: "Kinshasa",
    pays: "RD Congo",
  });
  const [messageStatut, setMessageStatut] = useState<string>("");

  // Création espace pro (boutique) : déclenche la visibilité aux autres acheteurs
  const [creationPro, setCreationPro] = useState({
    nomBoutique: "",
    typeEspace: "detail" as TypeEspacePro,
    descriptionOffre: "",
    prixUSD: "10",
  });
  const [messagePro, setMessagePro] = useState<string>("");

  // Moteur de recherche logistique (1. Quartier -> 2. Commune & Province -> Pays / International)
  const [requete, setRequete] = useState("");
  const [porteeLogistique, setPorteeLogistique] =
    useState<PorteeLogistique>("QUARTIER");
  const [filtreType, setFiltreType] = useState<TypeVisibleAcheteur>("TOUS");
  const [zoneQuartier, setZoneQuartier] = useState("");
  const [zoneCommune, setZoneCommune] = useState("Gombe");
  const [zoneProvince, setZoneProvince] = useState("Kinshasa");
  const [zonePays, setZonePays] = useState("RD Congo");

  const synchroniserTempsReel = useCallback(async () => {
    if (typeof window === "undefined") return;
    setTauxActif(getTauxCDFActif());
    setGrilleTarifs(getGrilleTarifaireComplete());

    const localU = lireUtilisateurLocal();
    setUser(localU);
    if (localU) {
      setZoneQuartier((prev) => prev || String(localU.quartier || ""));
      setZoneCommune((prev) => prev || String(localU.commune || "Gombe"));
      setZoneProvince((prev) => prev || String(localU.province || "Kinshasa"));
      setZonePays((prev) => prev || String(localU.pays || "RD Congo"));

      const owner = getOwnerKey(localU);
      if (owner) {
        setNotificationsPerso(
          safeParseList(`wenze_notifications_perso_${owner}`)
        );
      }
    }

    setAnnonces(safeParseList("wenze_annonces_list"));

    try {
      await hydraterDepuisSupabase();
      if (supabase) {
        await chargerConfigTarifsDepuisSupabase(supabase);
      }
      setTauxActif(getTauxCDFActif());
      setGrilleTarifs(getGrilleTarifaireComplete());
      setAnnonces(safeParseList("wenze_annonces_list"));
      const refreshedUser = lireUtilisateurLocal();
      if (refreshedUser) {
        setUser(refreshedUser);
        const owner = getOwnerKey(refreshedUser);
        if (owner) {
          setNotificationsPerso(
            safeParseList(`wenze_notifications_perso_${owner}`)
          );
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    void synchroniserTempsReel();
    if (typeof window === "undefined") return;
    const onSync = () => {
      void synchroniserTempsReel();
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
  }, [synchroniserTempsReel]);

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
      "Bienvenue sur Wenze Wenze",
      `Votre compte acheteur (${nouveauAcheteur.commune}, ${nouveauAcheteur.province}) est actif en temps réel.`,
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

    setUser(profilProMaj);
    setCreationPro({
      nomBoutique: "",
      typeEspace: "detail",
      descriptionOffre: "",
      prixUSD: "10",
    });
    setMessagePro(
      `Espace pro "${nomBoutiqueClean}" créé : votre boutique est désormais visible pour les autres acheteurs.`
    );

    pousserNotificationPersonnelle(
      profilProMaj,
      "Boutique / Espace Pro activé",
      `Votre espace "${nomBoutiqueClean}" (${roleCible}) est maintenant visible aux acheteurs.`,
      "/acheteur"
    );
    notifierFluxDG(
      "boutique",
      `Nouvel espace pro créé par un acheteur : ${nomBoutiqueClean} (${roleCible}) — visible aux acheteurs`,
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

  const acheteurPur = estAcheteurPur(user);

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
            // Maintient l'accès à l'international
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
      className="p-4 space-y-5 min-h-screen pb-24 max-w-4xl mx-auto"
      style={{ background: "var(--wenze-bg, #F9FAFB)" }}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-black">Espace Acheteur</h1>
          <p className="text-xs text-gray-500">
            {user?.nom ? `${user.nom} • ` : ""}
            {user?.aBoutique
              ? `Espace Pro actif : ${user.nomBoutique || user.nomEtablissement} (visible aux acheteurs)`
              : "Profil acheteur (masqué dans la recherche)"}
            {" • "}Taux 1 $ = {tauxActif.toLocaleString("fr-FR")} FC • 0 %
            commission
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/panier"
            className="text-xs font-black px-3 py-2 rounded-xl text-white"
            style={{ background: "var(--wenze-btn, #111111)" }}
          >
            🛒 Panier
          </Link>
          <Link
            href="/"
            className="text-xs font-bold px-3 py-2 rounded-xl bg-white border"
          >
            Vitrine
          </Link>
        </div>
      </header>

      {/* INSCRIPTION TEMPS RÉEL (EXCLUE DE LA RECHERCHE) */}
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
              setInscriptionRapide({ ...inscriptionRapide, nom: e.target.value })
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
          <p className="text-xs font-bold text-emerald-700">{messageStatut}</p>
        ) : null}
      </section>

      {/* CRÉATION D'ESPACE PRO / BOUTIQUE -> VISIBILITÉ POUR LES ACHETEURS */}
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

      {/* ABONNEMENT OCCASIONNEL UNIQUEMENT POUR ACHETEUR PUR */}
      <section
        className="p-4 rounded-2xl border shadow-sm space-y-3"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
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

      {/* MOTEUR DE RECHERCHE LOGISTIQUE : DETAIL + PRESTATAIRE UNIQUEMENT */}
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
              Aucune offre détail ou prestataire ne correspond à cette zone et à
              ce filtre.
            </p>
          ) : (
            resultatsRecherche.map((off: any) => {
              const pUsd = Number(off?.prixUSD ?? off?.prix ?? 0);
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
                  <div className="text-right">
                    <p className="font-black text-orange-600">
                      {pUsd > 0
                        ? `${usd(pUsd)} / ${toCDFString(pUsd)}`
                        : "Sur devis"}
                    </p>
                    <Link
                      href={`/produit/${encodeURIComponent(String(off.id))}`}
                      className="inline-block mt-1 text-[11px] font-bold underline"
                    >
                      Voir l&apos;offre
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* NOTIFICATION PERSONNELLE UNIQUEMENT (PAS DE JOURNAL PUBLIC) */}
      <section
        className="p-4 rounded-2xl border shadow-sm space-y-2"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h2 className="font-black text-sm">🔔 Notifications personnelles</h2>
        {notificationsPerso.length === 0 ? (
          <p className="text-xs text-gray-500">
            Aucune notification personnelle pour le moment.
          </p>
        ) : (
          notificationsPerso.slice(0, 8).map((n: any) => (
            <div
              key={n.id}
              className="border rounded-xl p-2.5 text-xs flex justify-between items-start gap-2"
            >
              <div>
                <b>{n.titre}</b>
                <p className="text-[11px] text-gray-600 mt-0.5">{n.message}</p>
              </div>
              <span className="text-[10px] text-gray-400 whitespace-nowrap">
                {n.date}
              </span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
