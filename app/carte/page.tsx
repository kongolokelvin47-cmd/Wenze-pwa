"use client";

import React, { useEffect, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { lireSession, cle9 } from "@/lib/connexion";
import { checkFreemiumWenze, TAUX_CDF, toCDFString, usd } from "@/lib/paiement";
import { LieuCarteWenze } from "@/lib/geolocalisation-wenze";
import {
  ProfilActeurCarte,
  StatutConsentementClient,
} from "@/lib/acces-carte-wenze";

const CarteWenzeOSM = dynamic(() => import("@/components/CarteWenzeOSM"), {
  ssr: false,
});

function lireTableauLocal(cle: string): any[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = localStorage.getItem(cle);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normaliserProfilActeur(roleBrut: unknown): ProfilActeurCarte {
  const r = String(roleBrut || "").toLowerCase();
  if (r === "grossiste") return "grossiste";
  if (r === "prestataire") return "prestataire";
  if (r === "client") return "client";
  return "boutique";
}

function tracerCarteActivite(
  roleActuel: string,
  acteurWa: string,
  message: string
) {
  try {
    if (typeof window === "undefined") return;
    const jrnArr = lireTableauLocal("wenze_journal");
    jrnArr.push({
      id: "jrn_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      action: "CARTE_ACTIVITE",
      acteurWhatsapp: acteurWa,
      detail: message,
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem("wenze_journal", JSON.stringify(jrnArr.slice(-500)));

    const prevAct = lireTableauLocal("wenze_journal_activite");
    const last = prevAct[0];
    if (
      !last ||
      last.message !== message ||
      Date.now() - Number(last.ts || 0) >= 4000
    ) {
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        role: roleActuel || "client",
        type: "carte",
        message,
      };
      localStorage.setItem(
        "wenze_journal_activite",
        JSON.stringify([entry, ...prevAct].slice(0, 60))
      );
      window.dispatchEvent(new Event("wenze-update"));
    }
  } catch {}
}

export default function PageCarteWenze() {
  const [lieux, setLieux] = useState<LieuCarteWenze[]>([]);
  const [profilActeur, setProfilActeur] =
    useState<ProfilActeurCarte>("boutique");
  const [abonnementActif, setAbonnementActif] = useState<boolean>(false);
  const [dateExpiration, setDateExpiration] = useState<string | null>(null);
  const [venteOccasionnelleActive, setVenteOccasionnelleActive] =
    useState<boolean>(false);
  const [abonnementPubliciteActif, setAbonnementPubliciteActif] =
    useState<boolean>(false);
  const [consentementClient, setConsentementClient] =
    useState<StatutConsentementClient>("en_attente");
  const [zoneSession, setZoneSession] = useState<string>("RDC");
  const [roleSession, setRoleSession] = useState<string>("client");
  const [waSession, setWaSession] = useState<string>("");

  const synchroniserEtatUtilisateur = useCallback(() => {
    if (typeof window === "undefined") return;
    const session: any = lireSession();
    let utilisateur = session;
    if (!utilisateur) {
      try {
        const rawUser = localStorage.getItem("wenze_user");
        utilisateur = rawUser ? JSON.parse(rawUser) : null;
      } catch {
        utilisateur = null;
      }
    }

    const roleStr = String(utilisateur?.role || "client").toLowerCase();
    const waStr = cle9(
      utilisateur?.ownerWhatsapp ||
        utilisateur?.whatsapp ||
        utilisateur?.telephone ||
        ""
    );
    setRoleSession(roleStr);
    setWaSession(waStr);
    setProfilActeur(normaliserProfilActeur(roleStr));

    const zoneStr =
      [utilisateur?.commune, utilisateur?.province].filter(Boolean).join(" • ") ||
      "RDC";
    setZoneSession(zoneStr);

    try {
      const ab = utilisateur ? checkFreemiumWenze?.(utilisateur, 0) : null;
      if (ab) {
        setAbonnementActif(Boolean(ab.isPaye));
        setDateExpiration(ab.dateExpiration || ab.expiresAt || null);
      }
    } catch {}

    setVenteOccasionnelleActive(
      Boolean(utilisateur?.venteOccasionnelleActive || utilisateur?.vente_flash)
    );
    setAbonnementPubliciteActif(
      Boolean(utilisateur?.abonnementPubliciteActif || utilisateur?.pub_actif)
    );

    const consentRaw = localStorage.getItem("wenze_consentement_carte");
    if (
      consentRaw === "accepte" ||
      consentRaw === "refuse" ||
      consentRaw === "en_attente"
    ) {
      setConsentementClient(consentRaw);
    }
  }, []);

  const chargerDonneesCarte = useCallback(async () => {
    synchroniserEtatUtilisateur();

    const lieuxLocal: LieuCarteWenze[] = lireTableauLocal("wenze_annonces_list")
      .filter(
        (a: any) =>
          a &&
          a.is_visible !== false &&
          a.statut !== "masque" &&
          a.statut !== "expire" &&
          Number.isFinite(Number(a?.latitude)) &&
          Number.isFinite(Number(a?.longitude))
      )
      .map((a: any) => ({
        id: `local-${a.id || a.annonceId || Math.random()}`,
        titre: a.titre || a.title || "Annonce Wenze",
        categorie: a.is_publicite || a.isPub ? "publicite" : "produit",
        avenue: a.avenue,
        numeroParcelle: a.numeroParcelle || a.numero_parcelle,
        quartier: a.quartier,
        commune: a.commune,
        province: a.province || "RDC",
        pays: a.pays || "RDC",
        latitude: Number(a.latitude),
        longitude: Number(a.longitude),
        prixUsd:
          typeof (a.prixUSD ?? a.prix_usd ?? a.prix) === "number"
            ? Number(a.prixUSD ?? a.prix_usd ?? a.prix)
            : null,
      }));

    if (!supabase) {
      setLieux(lieuxLocal);
      return;
    }

    try {
      // 1. Boutiques / Prestataires / Grossistes
      const { data: boutiques } = await supabase
        .from("boutiques")
        .select(
          "id, nom, type_acteur, abonnement_actif, abonnement_expire_at, avenue, numero_parcelle, quartier, commune, province, pays, latitude, longitude, telephone"
        )
        .not("latitude", "is", null)
        .not("longitude", "is", null);

      // 2. Produits visibles et actifs
      const { data: produits } = await supabase
        .from("produits")
        .select(
          "id, name_fr, prix_usd, avenue, numero_parcelle, quartier, commune, province, pays, latitude, longitude"
        )
        .eq("is_visible", true)
        .not("latitude", "is", null)
        .not("longitude", "is", null);

      // 3. Publicités et annonces géolocalisées
      const { data: annonces } = await supabase
        .from("annonces")
        .select(
          "id, titre, is_publicite, prix_usd, avenue, numero_parcelle, quartier, commune, province, pays, latitude, longitude"
        )
        .eq("is_visible", true)
        .not("latitude", "is", null)
        .not("longitude", "is", null);

      const lieuxBoutiques: LieuCarteWenze[] = (boutiques || []).map(
        (b: any) => ({
          id: `boutique-${b.id}`,
          titre: b.nom || "Boutique Wenze",
          categorie: "boutique",
          avenue: b.avenue,
          numeroParcelle: b.numero_parcelle,
          quartier: b.quartier,
          commune: b.commune,
          province: b.province || "RDC",
          pays: b.pays || "RDC",
          latitude: Number(b.latitude),
          longitude: Number(b.longitude),
          telephone: b.telephone || null,
        })
      );

      const lieuxProduits: LieuCarteWenze[] = (produits || []).map(
        (p: any) => ({
          id: `produit-${p.id}`,
          titre: p.name_fr || "Produit Wenze",
          categorie: "produit",
          avenue: p.avenue,
          numeroParcelle: p.numero_parcelle,
          quartier: p.quartier,
          commune: p.commune,
          province: p.province || "RDC",
          pays: p.pays || "RDC",
          latitude: Number(p.latitude),
          longitude: Number(p.longitude),
          prixUsd: typeof p.prix_usd === "number" ? p.prix_usd : null,
        })
      );

      const lieuxAnnonces: LieuCarteWenze[] = (annonces || []).map(
        (a: any) => ({
          id: `annonce-${a.id}`,
          titre: a.titre || "Annonce Wenze",
          categorie: a.is_publicite ? "publicite" : "produit",
          avenue: a.avenue,
          numeroParcelle: a.numero_parcelle,
          quartier: a.quartier,
          commune: a.commune,
          province: a.province || "RDC",
          pays: a.pays || "RDC",
          latitude: Number(a.latitude),
          longitude: Number(a.longitude),
          prixUsd: typeof a.prix_usd === "number" ? a.prix_usd : null,
        })
      );

      const fusion = [...lieuxBoutiques, ...lieuxProduits, ...lieuxAnnonces];
      setLieux(fusion.length > 0 ? fusion : lieuxLocal);
    } catch {
      setLieux(lieuxLocal);
    }
  }, [synchroniserEtatUtilisateur]);

  useEffect(() => {
    chargerDonneesCarte();
    tracerCarteActivite(
      roleSession,
      waSession,
      `Consultation de la carte Wenze (${zoneSession})`
    );

    if (typeof window === "undefined") return;
    const onSync = () => chargerDonneesCarte();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze_annonces_updated", onSync);
    window.addEventListener("wenze_abonnements_updated", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze_annonces_updated", onSync);
      window.removeEventListener("wenze_abonnements_updated", onSync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chargerDonneesCarte]);

  const handleConsentement = (accepte: boolean) => {
    const nextStatut: StatutConsentementClient = accepte ? "accepte" : "refuse";
    setConsentementClient(nextStatut);
    if (typeof window !== "undefined") {
      localStorage.setItem("wenze_consentement_carte", nextStatut);
    }
    tracerCarteActivite(
      roleSession,
      waSession,
      accepte
        ? "Géolocalisation carte acceptée"
        : "Géolocalisation carte refusée"
    );
  };

  return (
    <main className="mx-auto max-w-5xl p-4 pb-24 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl font-black text-gray-900">
            Carte Wenze Wenze — Boutiques, Publicités &amp; Livraison
          </h1>
          <p className="text-xs text-gray-500">
            {zoneSession} • 0 % commission • Taux {TAUX_CDF} CDF/$ ({usd(1)} ={" "}
            {toCDFString(1)}) • {lieux.length} point(s)
          </p>
        </div>
        <Link
          href="/"
          className="text-xs font-bold px-3 py-1.5 rounded-full bg-gray-100 text-gray-800"
        >
          ← Accueil
        </Link>
      </div>

      <CarteWenzeOSM
        lieux={lieux}
        hauteurPx={500}
        profilActeur={profilActeur}
        abonnementActif={abonnementActif}
        dateExpirationAbonnement={dateExpiration}
        venteOccasionnelleActive={venteOccasionnelleActive}
        abonnementPubliciteActif={abonnementPubliciteActif}
        consentementClient={consentementClient}
        onRepondreConsentementClient={handleConsentement}
      />
    </main>
  );
 }
        
