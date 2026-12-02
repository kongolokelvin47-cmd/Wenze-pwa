"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  lireSession,
  majCompte,
  deconnecter,
  cle9,
  niveauDe,
} from "@/lib/connexion";
import { compresserImage } from "@/lib/images";
import {
  toCDFString,
  usd,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  verifierAbonnement,
  libererPlace,
  MAX_ANNONCES_ACTIVES,
} from "@/lib/paiement";
import {
  supabase,
  TABLES,
  syncCompteVersSupabase,
  syncPublicationVersSupabase,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";
import {
  normalizeTypeCompte,
  getTypeCompteMeta,
  type TypeCompteWenze,
} from "@/lib/categories";
import { EditForm, CartesEtat, InvitationsCard } from "./profil-parts";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

interface EntreeNotificationPerso {
  id: string;
  ownerKey?: string;
  ts?: number;
  date: string;
  titre?: string;
  role: string;
  type: "navigation" | "panier" | "annonce" | "contact" | "compte";
  message: string;
  lu?: boolean;
}

function lireListe(cle: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const v = JSON.parse(localStorage.getItem(cle) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function ecrireListe(cle: string, val: any[]): boolean {
  try {
    if (typeof window === "undefined") return false;
    localStorage.setItem(cle, JSON.stringify(val));
    return true;
  } catch {
    return false;
  }
}

function getOwnerKey(userObj: any): string {
  if (!userObj) return "";
  const wa = String(
    userObj?.ownerWhatsapp ||
      userObj?.whatsapp ||
      userObj?.phone_e164 ||
      userObj?.telephone ||
      ""
  )
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
  const id = String(userObj?.id || userObj?.uid || userObj?.email || "")
    .trim()
    .toLowerCase();
  return wa || id || "";
}

function notifPersoStorageKey(userObj: any): string {
  const owner = getOwnerKey(userObj);
  return owner ? `wenze_notifications_perso_${owner}` : "";
}

function readDesignPerso(): any {
  try {
    if (typeof window === "undefined") return {};
    const rawCfg = localStorage.getItem("wenze_config_publique");
    const rawTheme = localStorage.getItem("wenze_theme_design");
    const rawPub = localStorage.getItem("wenze_design_pub");
    const cfg = rawCfg ? JSON.parse(rawCfg) : {};
    const theme = rawTheme ? JSON.parse(rawTheme) : {};
    const pub = rawPub ? JSON.parse(rawPub) : {};
    return {
      couleurFond:
        theme?.bg || pub?.couleurFond || cfg?.couleurFond || "#FFFBF0",
      couleur: theme?.main || pub?.couleur || cfg?.couleur || "#6C3CE0",
      couleurBouton:
        theme?.btn || pub?.couleurBouton || cfg?.couleurBouton || "#000000",
      rayonCarte: pub?.rayonCarte || theme?.radius || "24px",
    };
  } catch {
    return {};
  }
}

function formaterWa(wa: any): string {
  const d = (wa || "").toString().replace(/[^0-9]/g, "");
  return d.length === 12
    ? "+243 " + d.slice(3, 5) + " " + d.slice(5, 8) + " " + d.slice(8)
    : d
    ? "+" + d
    : "";
}

function temps(a: any): number {
  return (
    new Date(a.createdAt || a.created_at || a.updatedAt || 0).getTime() || 0
  );
}

export default function ProfilPage() {
  const router = useRouter();
  const fichier = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [compte, setCompte] = useState<any>(null);
  const [ab, setAb] = useState<any>(null);
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [demandes, setDemandes] = useState<any[]>([]);
  const [mesServices, setMesServices] = useState<any[]>([]);
  const [panierCount, setPanierCount] = useState(0);
  const [notifsPerso, setNotifsPerso] = useState<EntreeNotificationPerso[]>([]);
  const [filtreNotif, setFiltreNotif] = useState<string>("tous");
  const [edition, setEdition] = useState(false);
  const [toast, setToast] = useState("");
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2300)
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const afficher = useCallback((m: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(m);
    toastTimerRef.current = setTimeout(() => setToast(""), 3000);
  }, []);

  const pousserNotificationPerso = useCallback(
    (
      type: EntreeNotificationPerso["type"],
      message: string,
      roleActuel?: string,
      userOverride?: any
    ) => {
      const targetUser = userOverride || compte || lireSession();
      const key = notifPersoStorageKey(targetUser);
      const owner = getOwnerKey(targetUser);
      if (!key || !owner) return;

      const prev = lireListe(key) as EntreeNotificationPerso[];
      const titreMap: Record<EntreeNotificationPerso["type"], string> = {
        navigation: "Navigation WENZE",
        panier: "Panier WENZE",
        annonce: "Annonce & Catalogue",
        contact: "Contact WENZE",
        compte: "Mise à jour compte",
      };

      const entry: EntreeNotificationPerso = {
        id: `notif_${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ownerKey: owner,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        titre: titreMap[type],
        role: roleActuel || String(targetUser?.typeCompte || targetUser?.role || "acheteur"),
        type,
        message,
        lu: false,
      };

      const next = [entry, ...prev].slice(0, 60);
      ecrireListe(key, next);
      setNotifsPerso(next);

      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre: entry.titre,
            message,
            lu: false,
          })
          .then(() => {});
      }
      window.dispatchEvent(new Event("wenze-notifications-update"));
    },
    [compte]
  );

  const chargerTout = useCallback((sessionCourante?: any) => {
    setDesign(readDesignPerso());
    setTauxActif(Number(getTauxCDFActif() || 2300));
    const s: any = sessionCourante || lireSession();
    if (!s) return null;
    setCompte(s);
    try {
      setAb(verifierAbonnement());
    } catch {}

    const k = cle9(s.ownerWhatsapp || s.whatsapp || s.telephone);
    setAnnonces(
      lireListe("wenze_annonces_list")
        .filter(
          (a: any) =>
            k && cle9(a.ownerWhatsapp || a.whatsapp || a.userId) === k
        )
        .sort((a: any, b: any) => temps(b) - temps(a))
    );
    setDemandes(
      lireListe("wenze_demandes_list")
        .filter(
          (d: any) =>
            k && cle9(d.prestataireWa || d.prestataireWhatsapp) === k
        )
        .sort((a: any, b: any) => temps(b) - temps(a))
    );
    setMesServices(
      lireListe("wenze_services_list")
        .filter(
          (sv: any) =>
            k && cle9(sv.ownerWhatsapp || sv.whatsapp || sv.userId) === k
        )
        .sort((a: any, b: any) => temps(b) - temps(a))
    );
    setPanierCount(lireListe("wenze_panier").length);

    const key = notifPersoStorageKey(s);
    const owner = getOwnerKey(s);
    if (key && owner) {
      const items = (lireListe(key) as EntreeNotificationPerso[]).filter(
        (item) => !item.ownerKey || item.ownerKey === owner
      );
      setNotifsPerso(items);
    } else {
      setNotifsPerso([]);
    }
    return s;
  }, []);

  useEffect(() => {
    const s = chargerTout();
    if (!s) {
      router.replace("/connexion?raison=action&next=%2Fprofil");
      return;
    }

    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) {
          await chargerConfigTarifsDepuisSupabase(supabase);
        }
        chargerTout();
      } catch {}
    })();

    const sync = () => {
      chargerTout();
    };
    window.addEventListener("storage", sync);
    window.addEventListener("wenze-update", sync);
    window.addEventListener("wenze-design-update", sync);
    window.addEventListener("wenze-tarifs-update", sync);
    window.addEventListener("wenze-notifications-update", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("wenze-update", sync);
      window.removeEventListener("wenze-design-update", sync);
      window.removeEventListener("wenze-tarifs-update", sync);
      window.removeEventListener("wenze-notifications-update", sync);
    };
  }, [chargerTout, router]);

  useEffect(() => {
    if (!supabase || !compte) return;
    const ch = supabase
      .channel("wenze-profil-bridge")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: TABLES.annonces },
        () => chargerTout()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: TABLES.boutiques },
        () => chargerTout()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: TABLES.paiements },
        () => chargerTout()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [compte, chargerTout]);

  const changerPhoto = async (e: any) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const data = await compresserImage(f, 400);
      const r: any = majCompte({ photo: data, avatar: data });
      if (r?.ok) {
        setCompte(r.compte);
        void syncCompteVersSupabase(r.compte);
        pousserNotificationPerso(
          "compte",
          "Photo de profil mise à jour",
          r.compte?.typeCompte || r.compte?.role,
          r.compte
        );
        afficher("Photo mise à jour");
      } else {
        afficher(r?.erreur || "Photo non enregistrée");
      }
    } catch (err: any) {
      afficher(err?.message || "Photo illisible");
    }
  };

  const supprimer = async (id: string) => {
    if (!window.confirm("Supprimer cette annonce ? Sa place sera libérée.")) {
      return;
    }
    try {
      const cible = annonces.find((a: any) => String(a.id) === String(id));
      const reste = lireListe("wenze_annonces_list").filter(
        (a: any) => String(a.id) !== String(id)
      );
      localStorage.setItem("wenze_annonces_list", JSON.stringify(reste));
      try {
        libererPlace(id);
      } catch {}

      if (cible) {
        void syncPublicationVersSupabase({
          ...cible,
          is_visible: false,
          is_public: false,
          masque: true,
          statut: "SUPPRIMEE",
        });
      }
      if (supabase) {
        void supabase.from(TABLES.annonces).delete().eq("id", String(id));
      }
      notifierFluxDG(
        "publication",
        `Annonce supprimée depuis le profil : "${cible?.titre || `#${id}`}"`,
        { annonceId: id }
      );

      setAnnonces((prev: any[]) =>
        prev.filter((a: any) => String(a.id) !== String(id))
      );
      try {
        setAb(verifierAbonnement());
      } catch {}
      pousserNotificationPerso(
        "annonce",
        `Annonce supprimée : "${cible?.titre || `#${id}`}"`
      );
      window.dispatchEvent(new Event("wenze-update"));
      afficher("Annonce supprimée, place libérée");
    } catch {
      afficher("Suppression impossible");
    }
  };

  const supprimerService = (id: string) => {
    if (!window.confirm("Supprimer ce service ?")) return;
    try {
      const cible = mesServices.find((s: any) => String(s.id) === String(id));
      const reste = lireListe("wenze_services_list").filter(
        (s: any) => String(s.id) !== String(id)
      );
      localStorage.setItem("wenze_services_list", JSON.stringify(reste));
      setMesServices((prev: any[]) =>
        prev.filter((s: any) => String(s.id) !== String(id))
      );
      notifierFluxDG(
        "boutique",
        `Service supprimé : "${cible?.titre || cible?.activite || `#${id}`}"`,
        { serviceId: id }
      );
      pousserNotificationPerso(
        "annonce",
        `Service supprimé : "${cible?.titre || cible?.activite || `#${id}`}"`
      );
      window.dispatchEvent(new Event("wenze-update"));
      afficher("Service supprimé");
    } catch {
      afficher("Suppression impossible");
    }
  };

  const viderNotifsPerso = () => {
    const key = notifPersoStorageKey(compte);
    if (!key) return;
    ecrireListe(key, []);
    setNotifsPerso([]);
    afficher("Notifications personnelles effacées");
  };

  const sortir = () => {
    deconnecter();
    router.push("/connexion");
  };

  const statsActivite = useMemo(() => {
    const valeurCatalogueUsd = annonces.reduce(
      (sum: number, a: any) => sum + Number(a.prixUSD || a.prix || 0),
      0
    );
    const recommandeesCount = annonces.filter(
      (a: any) => a.recommandeParDG === true
    ).length;
    const evenementsNotifs = notifsPerso.length;

    return {
      valeurCatalogueUsd,
      recommandeesCount,
      evenementsNotifs,
      servicesCount: mesServices.length,
      demandesCount: demandes.length,
      panierCount,
    };
  }, [
    annonces,
    mesServices.length,
    demandes.length,
    panierCount,
    notifsPerso.length,
  ]);

  const notifsFiltrees = useMemo(() => {
    if (filtreNotif === "tous") return notifsPerso;
    return notifsPerso.filter((e) => e.type === filtreNotif);
  }, [notifsPerso, filtreNotif]);

  if (!compte) {
    return (
      <div
        className="max-w-[430px] mx-auto min-h-screen p-6"
        style={{ background: design.couleurFond || "#FFFBF0" }}
      >
        <div className="h-28 bg-white border rounded-2xl animate-pulse" />
      </div>
    );
  }

  const niveau: any = niveauDe(compte);
  const nomAffiche = compte.nomEtablissement || compte.nom || "Mon compte";
  const depuis = compte.createdAt
    ? new Date(compte.createdAt).toLocaleDateString("fr-FR", {
        month: "long",
        year: "numeric",
      })
    : "";
  const photo = compte.photo || compte.avatar || "";
  const libres =
    ab && ab.placesRestantes !== undefined ? ab.placesRestantes : null;

  const typeCompte: TypeCompteWenze = normalizeTypeCompte(
    compte.typeCompte || compte.type_compte || compte.role
  );
  const metaCompte = getTypeCompteMeta(typeCompte);
  const roleBrut = String(compte.role || "").toLowerCase();

  const estAcheteur = typeCompte === "acheteur";
  const estDetail = typeCompte === "detail";
  const estGrossiste = typeCompte === "grossiste";
  const estPrestataire = typeCompte === "prestataire";
  const estVendeurOuGrossiste = estDetail || estGrossiste;
  const estDG = compte.roleAdmin === "dg" || roleBrut === "dg";
  const peutInviter =
    !estDG && ["acheteur", "detail", "grossiste", "prestataire"].includes(typeCompte);

  const bgCouleur = design.couleurFond || "#FFFBF0";
  const couleurBtn = design.couleurBouton || "#000000";
  const rayonCarte = design.rayonCarte || "24px";

  return (
    <div
      className="max-w-[430px] mx-auto min-h-screen pb-24"
      style={{ background: bgCouleur }}
    >
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
        <Link
          href="/"
          className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
        >
          ←
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-black text-[16px] truncate">Mon profil</h1>
          <p className="text-[9px] text-gray-500">
            0 % commission • Taux {tauxActif} CDF/$
          </p>
        </div>
        {estDG ? (
          <span className="text-[10px] px-3 py-1 rounded-full font-bold bg-red-600 text-white">
            DG
          </span>
        ) : null}
        {ab && ab.badge ? (
          <span className="text-[10px] px-3 py-1 rounded-full font-bold bg-black text-white">
            {ab.badge}
          </span>
        ) : null}
      </header>

      <div className="p-4 space-y-4">
        {toast ? (
          <div
            role="status"
            className="bg-black text-white p-3 rounded-xl text-[11px] font-bold text-center"
          >
            {toast}
          </div>
        ) : null}

        {/* ===== CARTE PROFIL ===== */}
        <div
          style={{ borderRadius: rayonCarte }}
          className="bg-white border-2 border-black p-5"
        >
          <div className="flex gap-4 items-center">
            <div className="relative shrink-0">
              <div className="w-20 h-20 bg-black text-white rounded-[20px] flex items-center justify-center font-black text-[28px] overflow-hidden">
                {photo ? (
                  <img
                    src={photo}
                    alt="Ma photo"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  nomAffiche.slice(0, 1).toUpperCase()
                )}
              </div>
              <button
                type="button"
                aria-label="Changer la photo"
                onClick={() => fichier.current && fichier.current.click()}
                className="absolute -bottom-2 -right-2 bg-white border-2 border-black w-8 h-8 rounded-full flex items-center justify-center text-[13px]"
              >
                📷
              </button>
              <input
                ref={fichier}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={changerPhoto}
              />
            </div>

            <div className="flex-1 min-w-0">
              <h2 className="font-black text-[18px] leading-tight truncate">
                {nomAffiche}
              </h2>
              <p className="text-[11px] text-gray-500 truncate">
                {compte.email ||
                  formaterWa(compte.ownerWhatsapp || compte.whatsapp)}
              </p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <span
                  className={
                    "text-[9px] font-black px-2 py-0.5 rounded-full border " +
                    (estAcheteur
                      ? "bg-blue-50 text-blue-700"
                      : estGrossiste
                      ? "bg-orange-100 text-orange-800"
                      : estPrestataire
                      ? "bg-purple-100 text-purple-800"
                      : "bg-[#FFFBF0]")
                  }
                >
                  {metaCompte.icon} {metaCompte.label.toUpperCase()}
                </span>
                <span
                  className={
                    "text-[9px] font-black px-2 py-0.5 rounded-full " +
                    (niveau.niveau >= 2
                      ? "bg-green-100 text-green-800"
                      : "bg-gray-100 text-gray-600")
                  }
                >
                  {niveau.niveau >= 2 ? "✔ " : ""}
                  {niveau.titre}
                </span>
                {compte.recommandeParDG ? (
                  <span className="text-[9px] font-black bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded-full">
                    ⭐ RECOMMANDÉ
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <p className="text-[10px] text-gray-400 mt-3">
            {compte.province ? `${compte.province} • ` : ""}
            {compte.commune || "Kinshasa"}
            {compte.quartier ? ` • Q/ ${compte.quartier}` : ""}
            {compte.avenue ? ` • Av/ ${compte.avenue}` : ""}
            {depuis ? " • membre depuis " + depuis : ""}
          </p>

          <div className="grid grid-cols-3 gap-2 mt-4 text-center">
            {estAcheteur ? (
              <>
                <Link
                  href="/mes-commandes"
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">🛒</p>
                  <p className="text-[9px] text-gray-500">Mes achats</p>
                </Link>
                <Link
                  href="/favoris"
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">❤️</p>
                  <p className="text-[9px] text-gray-500">Favoris</p>
                </Link>
                <Link
                  href="/portefeuille"
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">💼</p>
                  <p className="text-[9px] text-gray-500">Portefeuille</p>
                </Link>
              </>
            ) : estPrestataire ? (
              <>
                <div
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5"
                >
                  <p className="font-black text-[16px]">{demandes.length}</p>
                  <p className="text-[9px] text-gray-500">Demandes</p>
                </div>
                <div
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5"
                >
                  <p className="font-black text-[16px]">{mesServices.length}</p>
                  <p className="text-[9px] text-gray-500">Services</p>
                </div>
                <Link
                  href="/portefeuille"
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">💼</p>
                  <p className="text-[9px] text-gray-500">Portefeuille</p>
                </Link>
              </>
            ) : (
              <>
                <div
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5"
                >
                  <p className="font-black text-[16px]">{annonces.length}</p>
                  <p className="text-[9px] text-gray-500">
                    {estGrossiste ? "Produits gros" : "Annonces"} /{" "}
                    {PLAFOND_ACTIVES}
                  </p>
                </div>
                <div
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5"
                >
                  <p className="font-black text-[16px]">
                    {libres !== null ? libres : "–"}
                  </p>
                  <p className="text-[9px] text-gray-500">Places libres</p>
                </div>
                <Link
                  href="/portefeuille"
                  style={{ background: bgCouleur }}
                  className="rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">💼</p>
                  <p className="text-[9px] text-gray-500">Portefeuille</p>
                </Link>
              </>
            )}
          </div>

          {estAcheteur ? (
            <Link
              href="/acheteur"
              style={{ background: couleurBtn }}
              className="mt-4 block w-full text-white rounded-full py-2.5 text-[12px] font-black text-center"
            >
              🛍️ Ouvrir mon espace professionnel
            </Link>
          ) : estPrestataire ? (
            <Link
              href="/publier-service"
              style={{ background: couleurBtn }}
              className="mt-4 block w-full text-white rounded-full py-2.5 text-[12px] font-black text-center"
            >
              + Ajouter un service
            </Link>
          ) : estGrossiste ? (
            <Link
              href="/publier?gros=1"
              style={{ background: couleurBtn }}
              className="mt-4 block w-full text-white rounded-full py-2.5 text-[12px] font-black text-center"
            >
              + Publier un produit gros
            </Link>
          ) : estDetail ? (
            <Link
              href="/publier"
              style={{ background: couleurBtn }}
              className="mt-4 block w-full text-white rounded-full py-2.5 text-[12px] font-black text-center"
            >
              + Publier une annonce
            </Link>
          ) : null}

          <button
            type="button"
            onClick={() => setEdition(!edition)}
            className="mt-2 w-full bg-white border-2 border-black rounded-full py-2.5 text-[12px] font-black"
          >
            {edition ? "Fermer" : "Modifier mes informations"}
          </button>

          {edition ? (
            <EditForm
              compte={compte}
              onCancel={() => setEdition(false)}
              onSaved={(c: any) => {
                setCompte(c);
                setEdition(false);
                void syncCompteVersSupabase(c);
                pousserNotificationPerso(
                  "compte",
                  "Informations du profil enregistrées",
                  c?.typeCompte || c?.role,
                  c
                );
                window.dispatchEvent(new Event("wenze-update"));
                afficher("Profil enregistré");
              }}
            />
          ) : null}
        </div>

        {/* ===== STATISTIQUES SUR LE DÉROULEMENT DES ACTIVITÉS ===== */}
        <div className="bg-white border rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="font-black text-[13px]">
              📊 Statistiques d&apos;activité
            </p>
            <span className="text-[10px] font-bold text-gray-500">
              {statsActivite.evenementsNotifs} notif(s)
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div
              style={{ background: bgCouleur }}
              className="border rounded-xl p-3"
            >
              <p className="text-[9px] font-bold text-gray-500">
                {estAcheteur
                  ? "Articles au panier"
                  : estPrestataire
                  ? "Services & demandes"
                  : "Annonces recommandées"}
              </p>
              <p className="font-black text-[16px] mt-0.5">
                {estAcheteur
                  ? statsActivite.panierCount
                  : estPrestataire
                  ? `${statsActivite.servicesCount} / ${statsActivite.demandesCount}`
                  : `${statsActivite.recommandeesCount} / ${annonces.length}`}
              </p>
            </div>

            <div
              style={{ background: bgCouleur }}
              className="border rounded-xl p-3"
            >
              <p className="text-[9px] font-bold text-gray-500">
                Valeur catalogue
              </p>
              <p className="font-black text-[13px] mt-1">
                {usd(statsActivite.valeurCatalogueUsd)} /{" "}
                {toCDFString(statsActivite.valeurCatalogueUsd)}
              </p>
            </div>
          </div>
        </div>

        {/* ===== DG : ACCÈS RAPIDE ===== */}
        {estDG ? (
          <div className="bg-black text-white rounded-2xl p-4">
            <p className="font-black text-[13px]">👑 Espace DG</p>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <Link
                href="/dg-prive"
                className="bg-white text-black py-2.5 rounded-full text-[11px] font-black text-center"
              >
                Bureau DG
              </Link>
              <Link
                href="/"
                className="bg-yellow-400 text-black py-2.5 rounded-full text-[11px] font-black text-center"
              >
                ★ Recommander
              </Link>
            </div>
          </div>
        ) : null}

        {estGrossiste ? (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4">
            <p className="font-black text-[13px]">
              🏭 Mon espace Grossiste et autres
            </p>
            <p className="text-[11px] text-gray-600 mt-1">
              Minimum de commande :{" "}
              <b>{compte.minimumCommande || 10} pièces</b>
            </p>
            <p className="text-[11px] text-gray-600">
              Unité : <b>{compte.uniteGros || "Carton"}</b>
            </p>
            <p className="text-[11px] text-gray-600">
              Prix gros : visible seulement par les Grossistes + DG
            </p>
            <Link
              href="/profil/gros"
              className="block text-center bg-orange-500 text-white py-2.5 rounded-full text-[11px] font-black mt-3"
            >
              Gérer mes prix gros
            </Link>
          </div>
        ) : null}

        {estPrestataire ? (
          <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4">
            <p className="font-black text-[13px]">🔧 Mon service</p>
            <p className="text-[11px] text-gray-600 mt-1">
              Service :{" "}
              <b>{compte.activiteId || mesServices[0]?.activite || "—"}</b>
            </p>
            <p className="text-[11px] text-gray-600">
              Zone : <b>{compte.zone || compte.commune || "—"}</b>
            </p>
            <p className="text-[11px] text-gray-600">
              À partir de :{" "}
              <b>
                {mesServices[0]?.prixADiscuter ||
                !mesServices[0]?.prixPrestation
                  ? "💬 Prix à discuter"
                  : `${usd(Number(mesServices[0]?.prixPrestation))} / ${toCDFString(Number(mesServices[0]?.prixPrestation))}`}
              </b>
            </p>
          </div>
        ) : null}

        {estAcheteur ? (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
            <p className="font-black text-[13px]">
              👀 Vente en détail &amp; Prestataires à{" "}
              {compte.commune || "Kinshasa"}
            </p>
            <p className="text-[11px] text-gray-600 mt-1">
              Votre compte acheteur n&apos;apparaît pas dans les recherches
              publiques. Vous pouvez ouvrir un espace professionnel à tout
              moment.
            </p>
            <Link
              href="/boutiques"
              className="block text-center bg-blue-600 text-white py-2.5 rounded-full text-[11px] font-black mt-3"
            >
              Explorer les boutiques &amp; prestataires
            </Link>
          </div>
        ) : null}

        {estVendeurOuGrossiste ? <CartesEtat compte={compte} ab={ab} /> : null}
        {peutInviter ? (
          <InvitationsCard compte={compte} onToast={afficher} />
        ) : null}

        {estVendeurOuGrossiste ? (
          <div className="bg-white border rounded-2xl overflow-hidden">
            <div className="p-4 flex justify-between items-center border-b">
              <p className="font-black text-[13px]">
                {estGrossiste ? "Mes produits gros" : "Mes annonces"} (
                {annonces.length}/{PLAFOND_ACTIVES})
              </p>
              <Link
                href={estGrossiste ? "/publier?gros=1" : "/publier"}
                className="bg-black text-white px-3 py-1.5 rounded-full text-[10px] font-black"
              >
                + Publier
              </Link>
            </div>
            {annonces.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-3xl">📦</p>
                <p className="text-[12px] mt-2 font-bold">
                  Aucune annonce pour le moment
                </p>
                <p className="text-[10px] text-gray-500 mt-1">
                  Publiez votre premier produit en quelques secondes (0 %
                  commission).
                </p>
              </div>
            ) : (
              <div className="divide-y">
                {annonces.map((a: any) => {
                  const pUsd = Number(a.prixUSD || a.prix || 0);
                  const gUsd = Number(a.prixGrosUSD || a.prixGros || 0);
                  return (
                    <div key={a.id} className="p-3 flex gap-3 items-center">
                      <div
                        style={{ background: bgCouleur }}
                        className="w-14 h-14 rounded-xl overflow-hidden flex items-center justify-center shrink-0 border"
                      >
                        {a.photo ? (
                          <img
                            src={a.photo}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>📦</span>
                        )}
                      </div>
                      <Link href={"/produit/" + a.id} className="flex-1 min-w-0">
                        <p className="font-bold text-[12px] truncate">
                          {a.titre}
                        </p>
                        <p className="text-[10px] text-gray-500">
                          {usd(pUsd)} / {toCDFString(pUsd)}
                        </p>
                        {a.typeAnnonce === "gros" ? (
                          <p className="text-[9px] font-black text-orange-600">
                            🏭 GROS
                          </p>
                        ) : null}
                        {a.recommandeParDG ? (
                          <p className="text-[9px] font-black text-yellow-600">
                            ⭐ RECOMMANDÉ
                          </p>
                        ) : null}
                        {estGrossiste && gUsd > 0 ? (
                          <p className="text-[10px] font-bold text-orange-600">
                            Gros : {usd(gUsd)} / {toCDFString(gUsd)} /{" "}
                            {a.uniteGros || "carton"}
                          </p>
                        ) : null}
                      </Link>
                      <div className="flex flex-col gap-1 shrink-0">
                        <Link
                          href={"/publier?edit=" + a.id}
                          className="bg-black text-white px-3 py-1 rounded-full text-[10px] font-bold text-center"
                        >
                          Modifier
                        </Link>
                        <button
                          type="button"
                          onClick={() => supprimer(a.id)}
                          className="bg-red-50 border border-red-200 text-red-600 px-3 py-1 rounded-full text-[10px] font-bold"
                        >
                          Supprimer
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {estPrestataire ? (
          <>
            <div className="bg-white border rounded-2xl overflow-hidden">
              <div className="p-4 flex justify-between items-center border-b">
                <p className="font-black text-[13px]">
                  Mes services ({mesServices.length})
                </p>
                <Link
                  href="/publier-service"
                  className="bg-black text-white px-3 py-1.5 rounded-full text-[10px] font-black"
                >
                  + Service
                </Link>
              </div>
              {mesServices.length === 0 ? (
                <div className="p-6 text-center">
                  <p className="text-2xl">🔧</p>
                  <p className="text-[12px] mt-1.5 font-bold">
                    Aucun service publié
                  </p>
                </div>
              ) : (
                <div className="divide-y">
                  {mesServices.map((sv: any) => (
                    <div key={sv.id} className="p-3 flex gap-3 items-center">
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-[12px] truncate">
                          {sv.titre || sv.activite || "Service"}
                        </p>
                        <p className="text-[10px] text-gray-500">
                          {sv.commune || sv.zone || "Kinshasa"} •{" "}
                          {sv.prixADiscuter || !sv.prixPrestation
                            ? "Prix à discuter"
                            : `${usd(Number(sv.prixPrestation))} / ${toCDFString(Number(sv.prixPrestation))}`}
                        </p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Link
                          href={"/publier-service?edit=" + sv.id}
                          className="bg-black text-white px-3 py-1 rounded-full text-[10px] font-bold"
                        >
                          Modifier
                        </Link>
                        <button
                          type="button"
                          onClick={() => supprimerService(sv.id)}
                          className="bg-red-50 border border-red-200 text-red-600 px-3 py-1 rounded-full text-[10px] font-bold"
                        >
                          Supprimer
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border rounded-2xl overflow-hidden">
              <div className="p-4 flex justify-between items-center border-b">
                <p className="font-black text-[13px]">
                  Mes demandes ({demandes.length})
                </p>
              </div>
              {demandes.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-3xl">📩</p>
                  <p className="text-[12px] mt-2 font-bold">
                    Aucune demande pour le moment
                  </p>
                  <p className="text-[10px] text-gray-500 mt-1">
                    Quand un acheteur te demandera, ça apparaîtra ici.
                  </p>
                </div>
              ) : (
                <div className="divide-y">
                  {demandes.map((d: any) => (
                    <div key={d.id} className="p-3 flex gap-3 items-center">
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-[12px] truncate">
                          {d.titre || d.service || "Demande"}
                        </p>
                        <p className="text-[10px] text-gray-500">
                          {d.commune || d.zone || ""} •{" "}
                          {d.nomClient || d.client || ""}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* ===== NOTIFICATIONS PERSONNELLES UNIQUEMENT ===== */}
        <div className="bg-white border rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="font-black text-[13px]">
              🔔 Mes notifications personnelles ({notifsFiltrees.length})
            </p>
            {notifsPerso.length > 0 ? (
              <button
                type="button"
                onClick={viderNotifsPerso}
                className="text-[10px] font-black text-red-600 underline"
              >
                Effacer
              </button>
            ) : null}
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(
              [
                ["tous", "Tout"],
                ["panier", "Panier"],
                ["contact", "WhatsApp"],
                ["annonce", "Annonces"],
                ["navigation", "Navigation"],
                ["compte", "Compte"],
              ] as const
            ).map(([cle, libelle]) => (
              <button
                key={cle}
                type="button"
                onClick={() => setFiltreNotif(cle)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black border ${
                  filtreNotif === cle
                    ? "bg-black text-white border-black"
                    : "text-gray-700 border-gray-200"
                }`}
                style={filtreNotif === cle ? undefined : { background: bgCouleur }}
              >
                {libelle}
              </button>
            ))}
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {notifsFiltrees.length === 0 ? (
              <p className="text-[11px] text-gray-500 py-4 text-center">
                Aucune notification personnelle pour ce filtre.
              </p>
            ) : (
              notifsFiltrees.map((item) => (
                <div
                  key={item.id}
                  style={{ background: bgCouleur }}
                  className="rounded-xl border border-gray-100 px-3 py-2 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-gray-900 leading-snug">
                      {item.message}
                    </p>
                    <p className="text-[9px] text-gray-500 mt-0.5">
                      {item.date} • Type : {metaCompte.label}
                    </p>
                  </div>
                  <span className="shrink-0 text-[9px] font-black uppercase bg-white border px-2 py-0.5 rounded-full text-gray-700">
                    {item.type}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={sortir}
          className="w-full bg-gray-100 rounded-full py-3 text-[12px] font-bold"
        >
          Se déconnecter
        </button>
      </div>
    </div>
  );
}
