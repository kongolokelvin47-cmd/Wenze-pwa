"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { cle9 } from "@/lib/connexion";
import {
  TAUX_CDF,
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  toCDFString,
  usd,
} from "@/lib/paiement-base";
import { enregistrerBoutiqueEtNotifierDG } from "@/lib/boutiques-dg";

export const dynamic = "force-dynamic";

type TypeComptePublic = "client" | "vendeur" | "grossiste" | "prestataire";

const PAYS_LISTE = [
  "République Démocratique du Congo (RDC)",
  "République du Congo (Brazzaville)",
  "Angola",
  "Rwanda",
  "Burundi",
  "Ouganda",
  "Zambie",
  "Tanzanie",
  "Kenya",
  "Afrique du Sud",
  "Autre pays",
];

const PROVINCES_RDC_26 = [
  "Kinshasa",
  "Bas-Uele",
  "Équateur",
  "Haut-Katanga",
  "Haut-Lomami",
  "Haut-Uele",
  "Ituri",
  "Kasaï",
  "Kasaï-Central",
  "Kasaï-Oriental",
  "Kongo-Central",
  "Kwango",
  "Kwilu",
  "Lomami",
  "Lualaba",
  "Mai-Ndombe",
  "Maniema",
  "Mongala",
  "Nord-Kivu",
  "Nord-Ubangi",
  "Sankuru",
  "Sud-Kivu",
  "Sud-Ubangi",
  "Tanganyika",
  "Tshopo",
  "Tshuapa",
];

const COMMUNES_KINSHASA_24 = [
  "Bandalungwa",
  "Barumbu",
  "Bumbu",
  "Gombe",
  "Kalamu",
  "Kasa-Vubu",
  "Kimbanseke",
  "Kinshasa",
  "Kintambo",
  "Kisenso",
  "Lemba",
  "Limete",
  "Lingwala",
  "Makala",
  "Maluku",
  "Masina",
  "Matete",
  "Mont-Ngafula",
  "Ndjili",
  "Ngaba",
  "Ngaliema",
  "Ngiri-Ngiri",
  "Nsele",
  "Selembao",
];

const ACTIVITES_PAR_TYPE: Record<
  Exclude<TypeComptePublic, "client">,
  string[]
> = {
  vendeur: [
    "Habillement & Mode",
    "Alimentation générale",
    "Téléphones & Électronique",
    "Beauté & Cosmétique",
    "Maison & Décoration",
    "Quincaillerie",
    "Autre commerce",
  ],
  grossiste: [
    "Alimentation en gros",
    "Habillement & Friperie en gros",
    "Boissons & Vivres frais",
    "Cosmétiques en gros",
    "Matériaux & Quincaillerie en gros",
    "Électronique en gros",
    "Autre gros",
  ],
  prestataire: [
    "Coiffure & Esthétique",
    "Couture & Retouches",
    "Réparation & Dépannage",
    "Transport & Livraison",
    "Restauration & Traiteur",
    "Informatique & Graphisme",
    "Autre prestation",
  ],
};

function lireTauxActifLocal(): number {
  try {
    if (typeof window === "undefined") return Number(TAUX_CDF) || 2300;
    const raw = localStorage.getItem("wenze_config_publique");
    if (!raw) return Number(TAUX_CDF) || 2300;
    const cfg = JSON.parse(raw);
    const t = Number(cfg?.taux_cdf);
    return Number.isFinite(t) && t > 0 ? t : Number(TAUX_CDF) || 2300;
  } catch {
    return Number(TAUX_CDF) || 2300;
  }
}

function journaliserInscription(
  action:
    | "INSCRIPTION_OTP_ENVOYE"
    | "INSCRIPTION_OTP_VALIDE"
    | "INSCRIPTION_TERMINEE",
  wa: string,
  roleActuel?: string,
  detail?: string
) {
  try {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem("wenze_journal");
    const list = raw ? JSON.parse(raw) : [];
    const arr = Array.isArray(list) ? list : [];
    arr.push({
      id: "jrn_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      action,
      acteurWhatsapp: cle9(wa),
      detail: detail || "",
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem("wenze_journal", JSON.stringify(arr.slice(-500)));

    const actRaw = localStorage.getItem("wenze_journal_activite");
    const actParsed = actRaw ? JSON.parse(actRaw) : [];
    const prevAct = Array.isArray(actParsed) ? actParsed : [];
    const msg =
      action === "INSCRIPTION_OTP_ENVOYE"
        ? `Code OTP envoyé pour inscription (+243${cle9(wa).slice(-9)})`
        : action === "INSCRIPTION_OTP_VALIDE"
        ? `Numéro validé par OTP (+243${cle9(wa).slice(-9)})`
        : `Compte créé (${roleActuel || "client"}) • ${detail || ""}`.trim();
    const last = prevAct[0];
    if (
      !last ||
      last.message !== msg ||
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
        type: "inscription",
        message: msg,
      };
      localStorage.setItem(
        "wenze_journal_activite",
        JSON.stringify([entry, ...prevAct].slice(0, 60))
      );
      window.dispatchEvent(new Event("wenze-update"));
    }
  } catch {}
}

function InscriptionContent() {
  const router = useRouter();
  const sp = useSearchParams();

  // Étape 1 : toutes les coordonnées d'abord • Étape 2 : authentification finale
  const [etape, setEtape] = useState<"coordonnees" | "authentification">(
    "coordonnees"
  );

  // Coordonnées & activité
  const [typeCompte, setTypeCompte] = useState<TypeComptePublic>("client");
  const [nomPrenom, setNomPrenom] = useState("");
  const [nomProfilPublic, setNomProfilPublic] = useState("");
  const [activite, setActivite] = useState("");

  // Localisation détaillée
  const [pays, setPays] = useState("République Démocratique du Congo (RDC)");
  const [province, setProvince] = useState("Kinshasa");
  const [communeKin, setCommuneKin] = useState("Gombe");
  const [communeOuVillage, setCommuneOuVillage] = useState("");
  const [quartier, setQuartier] = useState("");

  // Identifiants & parrainage
  const [telephone, setTelephone] = useState(sp.get("tel") || "");
  const [gmail, setGmail] = useState(sp.get("email") || "");
  const [codeAmbassadeur, setCodeAmbassadeur] = useState(
    sp.get("amb") || sp.get("invite") || ""
  );

  // Authentification OTP finale (envoyé par Gmail)
  const [otpEnvoye, setOtpEnvoye] = useState(false);
  const [otp, setOtp] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [bienvenueVisible, setBienvenueVisible] = useState(false);
  const [tauxActif, setTauxActif] = useState<number>(() => lireTauxActifLocal());

  const [toast, setToast] = useState("");
  const [erreur, setErreur] = useState("");
  const [chargement, setChargement] = useState(false);

  useEffect(() => {
    setTauxActif(lireTauxActifLocal());
    if (!supabase) return;
    void supabase
      .from("config_publique")
      .select("taux_cdf")
      .eq("id", 1)
      .maybeSingle()
      .then(({ data }) => {
        const t = Number(data?.taux_cdf);
        if (Number.isFinite(t) && t > 0) setTauxActif(t);
      });
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const plafondActives = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
  const maxFreeImages = Math.min(3, Number(FREEMIUM?.maxImages || 3));
  const freeDays = Number(FREEMIUM?.dureeJours || 30);

  const estRDC = pays === "République Démocratique du Congo (RDC)";
  const estKinshasa = estRDC && province === "Kinshasa";

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 4000);
  };

  const choisirTypeCompte = (nouveauType: TypeComptePublic) => {
    setTypeCompte(nouveauType);
    setErreur("");
    if (nouveauType !== "client") {
      const liste = ACTIVITES_PAR_TYPE[nouveauType];
      setActivite(liste[0] || "");
    } else {
      setActivite("");
    }
  };

  const handlePasserAuthentification = (e: React.FormEvent) => {
    e.preventDefault();
    setErreur("");

    if (!nomPrenom.trim()) {
      setErreur("Indique ton nom et prénom.");
      return;
    }

    if (typeCompte !== "client" && !nomProfilPublic.trim()) {
      setErreur(
        typeCompte === "vendeur"
          ? "Indique le nom de ta boutique."
          : typeCompte === "grossiste"
          ? "Indique le nom de ton établissement grossiste."
          : "Indique le nom de ton service / enseigne."
      );
      return;
    }

    if (typeCompte !== "client" && !activite.trim()) {
      setErreur("Choisis ton domaine d'activité.");
      return;
    }

    const communeFinale = estKinshasa ? communeKin : communeOuVillage.trim();
    if (!communeFinale) {
      setErreur(
        estKinshasa
          ? "Sélectionne ta commune à Kinshasa."
          : "Indique ta commune, ville, territoire ou village."
      );
      return;
    }

    if (!quartier.trim()) {
      setErreur("Indique ton quartier.");
      return;
    }

    const telClean = cle9(telephone);
    if (telClean.length !== 9) {
      setErreur(
        "Saisis un numéro WhatsApp RDC valide (ex. : +243810000000 ou 0810000000)."
      );
      return;
    }

    const emailPropre = gmail.trim().toLowerCase();
    if (!emailPropre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPropre)) {
      setErreur(
        "Indique une adresse Gmail valide pour recevoir ton code de vérification à 6 chiffres."
      );
      return;
    }

    setOtpEnvoye(false);
    setOtp("");
    setEtape("authentification");
  };

  const handleEnvoyerOtp = async () => {
    if (chargement || cooldown > 0) return;
    setErreur("");

    const telClean = cle9(telephone);
    const emailPropre = gmail.trim().toLowerCase();

    if (telClean.length !== 9) {
      setErreur("Numéro WhatsApp RDC invalide.");
      return;
    }
    if (!emailPropre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPropre)) {
      setErreur("Adresse Gmail invalide.");
      return;
    }

    setChargement(true);
    try {
      const res = await fetch("/api/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: `+243${telClean}`,
          email: emailPropre,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) {
        throw new Error(payload?.error || "Impossible d'envoyer le code OTP.");
      }

      setOtpEnvoye(true);
      setCooldown(60);
      setMaskedEmail(payload?.maskedEmail || emailPropre);
      journaliserInscription("INSCRIPTION_OTP_ENVOYE", telClean, typeCompte);
      showToast(
        `Code à 6 chiffres envoyé sur ${payload?.maskedEmail || emailPropre}.`
      );
    } catch (err: any) {
      setErreur(err?.message || "Erreur lors de l'envoi du code.");
    } finally {
      setChargement(false);
    }
  };

  const handleValiderEtTerminer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (chargement) return;
    setErreur("");

    const telClean = cle9(telephone);
    const codeClean = otp.replace(/\D/g, "").slice(0, 6);
    const emailPropre = gmail.trim().toLowerCase();

    if (telClean.length !== 9) {
      setErreur("Numéro WhatsApp RDC invalide.");
      return;
    }
    if (codeClean.length !== 6) {
      setErreur("Saisis le code à 6 chiffres reçu par Gmail.");
      return;
    }

    setChargement(true);
    try {
      const verifyRes = await fetch("/api/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: `+243${telClean}`,
          code: codeClean,
          role: typeCompte === "client" ? "customer" : "vendor",
        }),
      });
      const verifyPayload = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || verifyPayload?.ok === false) {
        throw new Error(verifyPayload?.error || "Code OTP invalide.");
      }

      if (verifyPayload?.tokenHash && supabase?.auth) {
        try {
          await supabase.auth.verifyOtp({
            token_hash: verifyPayload.tokenHash,
            type: "magiclink",
          });
        } catch {}
      }

      journaliserInscription("INSCRIPTION_OTP_VALIDE", telClean, typeCompte);

      const nowIso = new Date().toISOString();
      const nomAfficheProfil =
        typeCompte === "client" ? nomPrenom.trim() : nomProfilPublic.trim();
      const codeAmbPropre = codeAmbassadeur.trim().toUpperCase();
      const provinceFinale = estRDC ? province : pays;
      const communeFinale = estKinshasa ? communeKin : communeOuVillage.trim();

      const nouveauMembre = {
        id: verifyPayload?.userId || `usr_${telClean}_${Date.now()}`,
        role: typeCompte,
        nom: nomPrenom.trim(),
        nomPrenom: nomPrenom.trim(),
        nomEtablissement:
          typeCompte !== "client" ? nomProfilPublic.trim() : undefined,
        activite: typeCompte !== "client" ? activite.trim() : undefined,
        telephone: telClean,
        whatsapp: telClean,
        ownerWhatsapp: telClean,
        phone_e164: `+243${telClean}`,
        email: verifyPayload?.email || emailPropre,
        code_amb: codeAmbPropre || undefined,
        pays,
        province: provinceFinale,
        commune: communeFinale,
        quartier: quartier.trim(),
        whatsappVerified: true,
        whatsapp_verified: true,
        is_visible: true,
        createdAt: nowIso,
      };

      if (typeof window !== "undefined") {
        localStorage.setItem("wenze_user", JSON.stringify(nouveauMembre));

        const rawAll = localStorage.getItem("wenze_all_users");
        const allUsers = rawAll ? JSON.parse(rawAll) : [];
        const nextUsers = [
          nouveauMembre,
          ...(Array.isArray(allUsers) ? allUsers : []).filter(
            (u: any) =>
              cle9(u?.ownerWhatsapp || u?.whatsapp || u?.telephone || "") !==
              telClean
          ),
        ].slice(0, 500);
        localStorage.setItem("wenze_all_users", JSON.stringify(nextUsers));
      }

      if (typeCompte !== "client") {
        await enregistrerBoutiqueEtNotifierDG({
          id: `B-${telClean}`,
          nom: nomAfficheProfil,
          nomEtablissement: nomAfficheProfil,
          proprietaire: nomPrenom.trim(),
          telephone: telClean,
          whatsapp: telClean,
          ownerWhatsapp: telClean,
          role: typeCompte,
          activite: activite.trim(),
          pays,
          province: provinceFinale,
          commune: communeFinale,
          quartier: quartier.trim(),
          code_amb: codeAmbPropre || undefined,
          statut: "ACTIF",
          is_visible: true,
          createdAt: nowIso,
        });
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze-update"));
      }

      journaliserInscription(
        "INSCRIPTION_TERMINEE",
        telClean,
        typeCompte,
        `${provinceFinale} • ${communeFinale} • ${quartier.trim()}`
      );

      setBienvenueVisible(true);
      setTimeout(() => {
        router.push("/");
      }, 1100);
    } catch (err: any) {
      setErreur(
        err?.message || "Erreur lors de la validation et de la création du compte."
      );
    } finally {
      setChargement(false);
    }
  };

  if (bienvenueVisible) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-4 flex items-center justify-center">
        <div className="w-full rounded-3xl bg-black p-6 text-center text-white space-y-3 shadow-xl">
          <span className="inline-block rounded-full bg-orange-500/20 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-orange-300">
            Compte activé
          </span>
          <h1 className="text-xl font-black leading-snug">
            Bienvenue chez Wenze Wenze Business
          </h1>
          <p className="text-xs text-white/75">
            Redirection directe vers le menu d&apos;accueil...
          </p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-2 w-full rounded-full bg-white py-3 text-xs font-black text-black"
          >
            Aller à l&apos;accueil maintenant →
          </button>
        </div>
      </div>
    );
  }

  const minCdfLabel =
    tauxActif > 0 && tauxActif !== Number(TAUX_CDF)
      ? `${(Math.round(tauxActif / 100) * 100).toLocaleString("fr-FR")} FC`
      : toCDFString(1);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-4 pb-24">
      {toast && (
        <div className="bg-black text-white p-3 rounded-xl text-[12px] font-bold text-center fixed top-4 left-4 right-4 z-50 max-w-[400px] mx-auto shadow-lg">
          {toast}
        </div>
      )}

      <div className="flex items-center justify-between text-xs mb-3">
        <Link href="/auth" className="font-bold text-[#6C3CE0]">
          ← Retour connexion
        </Link>
        <span className="text-[11px] font-semibold text-gray-600">
          {usd(1)} = {minCdfLabel} • Taux {tauxActif.toLocaleString("fr-FR")}
        </span>
      </div>

      {/* INDICATEUR DES 2 ÉTAPES : COORDONNÉES D'ABORD, AUTHENTIFICATION EN DERNIER */}
      <div className="rounded-3xl bg-black p-5 text-white">
        <span className="text-[10px] font-black uppercase tracking-wider text-orange-300">
          Inscription Wenze Wenze Business • Étape{" "}
          {etape === "coordonnees" ? "1/2" : "2/2 (Dernière étape)"}
        </span>
        <h1 className="mt-1 text-xl font-black">
          {etape === "coordonnees"
            ? "Tes coordonnées & localisation"
            : "Authentification finale"}
        </h1>
        <p className="mt-1 text-[11px] text-white/75">
          0 % commission • {maxFreeImages} images max / {freeDays}j puis{" "}
          <code>is_visible = false</code> • Max {plafondActives} actives
        </p>
      </div>

      {/* ÉTAPE 1/2 : TOUTES LES COORDONNÉES D'ABORD */}
      {etape === "coordonnees" && (
        <form
          onSubmit={handlePasserAuthentification}
          className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 space-y-4"
        >
          {/* TYPE DE COMPTE */}
          <div>
            <p className="text-[11px] font-bold uppercase text-gray-600">
              Précise ton activité *
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => choisirTypeCompte("client")}
                className={`rounded-2xl border p-3 text-left transition ${
                  typeCompte === "client"
                    ? "border-black bg-black text-white"
                    : "border-gray-200 bg-[#FAFAFA] text-black"
                }`}
              >
                <div className="text-xs font-black">🛍️ Compte Client</div>
                <div
                  className={`text-[10px] ${
                    typeCompte === "client" ? "text-white/75" : "text-gray-500"
                  }`}
                >
                  Acheter sur Wenze
                </div>
              </button>

              <button
                type="button"
                onClick={() => choisirTypeCompte("vendeur")}
                className={`rounded-2xl border p-3 text-left transition ${
                  typeCompte === "vendeur"
                    ? "border-black bg-black text-white"
                    : "border-gray-200 bg-[#FAFAFA] text-black"
                }`}
              >
                <div className="text-xs font-black">🏪 Boutique</div>
                <div
                  className={`text-[10px] ${
                    typeCompte === "vendeur"
                      ? "text-white/75"
                      : "text-gray-500"
                  }`}
                >
                  Vendre mes produits
                </div>
              </button>

              <button
                type="button"
                onClick={() => choisirTypeCompte("grossiste")}
                className={`rounded-2xl border p-3 text-left transition ${
                  typeCompte === "grossiste"
                    ? "border-black bg-black text-white"
                    : "border-gray-200 bg-[#FAFAFA] text-black"
                }`}
              >
                <div className="text-xs font-black">📦 Grossiste</div>
                <div
                  className={`text-[10px] ${
                    typeCompte === "grossiste"
                      ? "text-white/75"
                      : "text-gray-500"
                  }`}
                >
                  Vente & prix gros
                </div>
              </button>

              <button
                type="button"
                onClick={() => choisirTypeCompte("prestataire")}
                className={`rounded-2xl border p-3 text-left transition ${
                  typeCompte === "prestataire"
                    ? "border-black bg-black text-white"
                    : "border-gray-200 bg-[#FAFAFA] text-black"
                }`}
              >
                <div className="text-xs font-black">🛠️ Prestataire</div>
                <div
                  className={`text-[10px] ${
                    typeCompte === "prestataire"
                      ? "text-white/75"
                      : "text-gray-500"
                  }`}
                >
                  Proposer un service
                </div>
              </button>
            </div>
          </div>

          {/* NOM & PRÉNOM */}
          <div>
            <label
              htmlFor="nom-prenom"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Nom et prénom {typeCompte !== "client" ? "personnel" : ""} *
            </label>
            <input
              id="nom-prenom"
              type="text"
              value={nomPrenom}
              onChange={(e) => setNomPrenom(e.target.value)}
              placeholder="Ex: Kelvin Kongolo"
              className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
            />
          </div>

          {/* CHAMPS SPÉCIFIQUES BOUTIQUE / GROSSISTE / PRESTATAIRE */}
          {typeCompte !== "client" && (
            <>
              <div>
                <label
                  htmlFor="nom-profil-public"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  {typeCompte === "vendeur"
                    ? "Nom de la boutique (affiché sur ton profil) *"
                    : typeCompte === "grossiste"
                    ? "Nom de l'établissement grossiste (affiché sur ton profil) *"
                    : "Nom du service / enseigne (affiché sur ton profil) *"}
                </label>
                <input
                  id="nom-profil-public"
                  type="text"
                  value={nomProfilPublic}
                  onChange={(e) => setNomProfilPublic(e.target.value)}
                  placeholder={
                    typeCompte === "vendeur"
                      ? "Ex: Boutique Bilamba Gombe"
                      : typeCompte === "grossiste"
                      ? "Ex: Dépôt Central Kinshasa"
                      : "Ex: Salon Éclat Lemba"
                  }
                  className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
                />
              </div>

              <div>
                <label
                  htmlFor="activite-select"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Domaine d&apos;activité *
                </label>
                <select
                  id="activite-select"
                  value={activite}
                  onChange={(e) => setActivite(e.target.value)}
                  className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
                >
                  {ACTIVITES_PAR_TYPE[typeCompte].map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {/* BLOC LOCALISATION PRÉCISE */}
          <div className="rounded-2xl border border-gray-200 bg-[#FFFBF0] p-3.5 space-y-3">
            <p className="text-[11px] font-black uppercase text-black">
              📍 Localisation précise
            </p>

            {/* 1. PAYS */}
            <div>
              <label
                htmlFor="pays-select"
                className="block text-[11px] font-bold uppercase text-gray-600"
              >
                Pays *
              </label>
              <select
                id="pays-select"
                value={pays}
                onChange={(e) => {
                  setPays(e.target.value);
                  setErreur("");
                }}
                className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-black outline-none focus:border-black"
              >
                {PAYS_LISTE.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. PROVINCE (26 PROVINCES RDC) */}
            {estRDC && (
              <div>
                <label
                  htmlFor="province-select"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Province (26 provinces RDC) *
                </label>
                <select
                  id="province-select"
                  value={province}
                  onChange={(e) => {
                    setProvince(e.target.value);
                    setErreur("");
                  }}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-black outline-none focus:border-black"
                >
                  {PROVINCES_RDC_26.map((prov) => (
                    <option key={prov} value={prov}>
                      {prov}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* 3. COMMUNE (24 COMMUNES DE KINSHASA) OU VILLAGE/VILLE */}
            {estKinshasa ? (
              <div>
                <label
                  htmlFor="commune-kin-24"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Commune de Kinshasa (24 communes) *
                </label>
                <select
                  id="commune-kin-24"
                  value={communeKin}
                  onChange={(e) => setCommuneKin(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-black outline-none focus:border-black"
                >
                  {COMMUNES_KINSHASA_24.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="commune-village-input"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Commune, ville, territoire ou village *
                </label>
                <input
                  id="commune-village-input"
                  type="text"
                  value={communeOuVillage}
                  onChange={(e) => setCommuneOuVillage(e.target.value)}
                  placeholder="Ex: Matadi, Lubumbashi, Mbanza-Ngungu, village..."
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-black outline-none focus:border-black"
                />
              </div>
            )}

            {/* 4. QUARTIER */}
            <div>
              <label
                htmlFor="quartier-input"
                className="block text-[11px] font-bold uppercase text-gray-600"
              >
                Quartier *
              </label>
              <input
                id="quartier-input"
                type="text"
                value={quartier}
                onChange={(e) => setQuartier(e.target.value)}
                placeholder="Ex: Quartier Salongo, Matonge, GB, Binza..."
                className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-black outline-none focus:border-black"
              />
            </div>
          </div>

          {/* NUMÉRO WHATSAPP RDC */}
          <div>
            <label
              htmlFor="reg-tel"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Numéro WhatsApp RDC *
            </label>
            <input
              id="reg-tel"
              type="tel"
              value={telephone}
              onChange={(e) => setTelephone(e.target.value)}
              placeholder="Ex: +243810000000 ou 0810000000"
              className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
            />
          </div>

          {/* GMAIL POUR RÉCEPTION DU CODE OTP */}
          <div>
            <label
              htmlFor="gmail-opt"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Adresse Gmail (réception du code à 6 chiffres) *
            </label>
            <input
              id="gmail-opt"
              type="email"
              value={gmail}
              onChange={(e) => setGmail(e.target.value)}
              placeholder="exemple@gmail.com"
              className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
            />
          </div>

          {/* CODE AMBASSADEUR FACULTATIF */}
          <div>
            <label
              htmlFor="code-amb-opt"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Code d&apos;ambassadeur (facultatif)
            </label>
            <input
              id="code-amb-opt"
              type="text"
              value={codeAmbassadeur}
              onChange={(e) => setCodeAmbassadeur(e.target.value.toUpperCase())}
              placeholder="Ex: AMB-KIN-01"
              className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
            />
          </div>

          {erreur ? (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {erreur}
            </p>
          ) : null}

          <button
            type="submit"
            className="w-full rounded-full bg-black py-3.5 text-[13px] font-black text-white"
          >
            Continuer vers l&apos;authentification →
          </button>
        </form>
      )}

      {/* ÉTAPE 2/2 (DERNIÈRE POSITION) : AUTHENTIFICATION WHATSAPP + OTP GMAIL */}
      {etape === "authentification" && (
        <form
          onSubmit={handleValiderEtTerminer}
          className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 space-y-4"
        >
          <div className="rounded-2xl bg-[#FFFBF0] border border-gray-200 p-3 text-xs text-gray-700 space-y-1">
            <div>
              <b>Profil :</b> {nomPrenom.trim()} ({typeCompte})
            </div>
            <div>
              <b>WhatsApp :</b> +243{cle9(telephone)} • <b>Gmail :</b>{" "}
              {gmail.trim().toLowerCase()}
            </div>
          </div>

          <p className="text-xs text-gray-600">
            Dernière étape : envoie ton code à 6 chiffres sur{" "}
            <b>{maskedEmail || gmail.trim().toLowerCase()}</b> pour valider ton
            numéro WhatsApp et finaliser l&apos;inscription.
          </p>

          <button
            type="button"
            onClick={() => void handleEnvoyerOtp()}
            disabled={chargement || cooldown > 0}
            className="w-full rounded-full bg-black py-3 text-[12px] font-black text-white disabled:opacity-50"
          >
            {chargement && !otpEnvoye
              ? "Envoi du code..."
              : cooldown > 0
              ? `Renvoyer le code dans ${cooldown}s`
              : otpEnvoye
              ? "Renvoyer le code sur Gmail"
              : "Envoyer le code à 6 chiffres sur Gmail"}
          </button>

          <div>
            <label
              htmlFor="otp-final"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Code à 6 chiffres *
            </label>
            <input
              id="otp-final"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otp}
              onChange={(e) =>
                setOtp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
              }
              placeholder="000000"
              className="mt-1.5 w-full rounded-2xl border-2 border-black bg-[#FAFAFA] py-3.5 text-center text-[22px] font-black tracking-[8px] text-black outline-none"
            />
          </div>

          {erreur ? (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {erreur}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={
              chargement || !otpEnvoye || otp.replace(/\D/g, "").length !== 6
            }
            className="w-full rounded-full bg-black py-3.5 text-[13px] font-black text-white disabled:opacity-50"
          >
            {chargement
              ? "Validation & création..."
              : "Valider et terminer l'inscription"}
          </button>

          <button
            type="button"
            onClick={() => {
              setEtape("coordonnees");
              setOtpEnvoye(false);
              setOtp("");
              setErreur("");
            }}
            className="w-full text-[11px] text-gray-500 underline"
          >
            ← Modifier mes coordonnées
          </button>
        </form>
      )}
    </div>
  );
}

export default function InscriptionPage() {
  return (
    <Suspense
      fallback={<div className="max-w-[430px] mx-auto p-6">Chargement...</div>}
    >
      <InscriptionContent />
    </Suspense>
  );
}
