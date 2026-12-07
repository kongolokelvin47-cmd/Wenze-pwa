"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { cle9 } from "@/lib/connexion";
import {
  normalizeTypeCompte,
  type TypeCompteWenze,
} from "@/lib/categories";
import { enregistrerBoutiqueEtNotifierDG } from "@/lib/boutiques-dg";

export const dynamic = "force-dynamic";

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
  Exclude<TypeCompteWenze, "acheteur">,
  string[]
> = {
  detail: [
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

function getDestinationAccueil(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/";
  }
  if (rawNext === "/connexion" || rawNext === "/inscription") {
    return "/";
  }
  return rawNext;
}

function InscriptionContent() {
  const router = useRouter();
  const sp = useSearchParams();

  const initialTypeParam = sp.get("type") || sp.get("role") || "acheteur";
  const destinationFinale = getDestinationAccueil(sp.get("next"));

  const [etape, setEtape] = useState<"coordonnees" | "authentification">(
    "coordonnees"
  );

  const [typeCompte, setTypeCompte] = useState<TypeCompteWenze>(() =>
    normalizeTypeCompte(initialTypeParam)
  );
  const [nomPrenom, setNomPrenom] = useState("");
  const [nomProfilPublic, setNomProfilPublic] = useState("");
  const [activite, setActivite] = useState(() => {
    const t = normalizeTypeCompte(initialTypeParam);
    return t !== "acheteur" ? ACTIVITES_PAR_TYPE[t][0] || "" : "";
  });

  const [pays, setPays] = useState("République Démocratique du Congo (RDC)");
  const [province, setProvince] = useState("Kinshasa");
  const [communeKin, setCommuneKin] = useState("Gombe");
  const [communeOuVillage, setCommuneOuVillage] = useState("");
  const [quartier, setQuartier] = useState("");

  const [telephone, setTelephone] = useState(sp.get("tel") || "");
  const [gmail, setGmail] = useState(sp.get("email") || "");
  const [codeAmbassadeur, setCodeAmbassadeur] = useState(
    sp.get("amb") || sp.get("invite") || sp.get("code") || ""
  );

  const [otpEnvoye, setOtpEnvoye] = useState(false);
  const [otp, setOtp] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [bienvenueVisible, setBienvenueVisible] = useState(false);

  const [erreur, setErreur] = useState("");
  const [chargement, setChargement] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const estRDC = pays === "République Démocratique du Congo (RDC)";
  const estKinshasa = estRDC && province === "Kinshasa";

  const choisirTypeCompte = (nouveauType: TypeCompteWenze) => {
    setTypeCompte(nouveauType);
    setErreur("");
    if (nouveauType !== "acheteur") {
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
      setErreur("Indiquez votre nom et prénom.");
      return;
    }

    if (typeCompte !== "acheteur" && !nomProfilPublic.trim()) {
      setErreur(
        typeCompte === "detail"
          ? "Indiquez le nom de votre espace ou boutique."
          : typeCompte === "grossiste"
          ? "Indiquez le nom de votre établissement."
          : "Indiquez le nom de votre service."
      );
      return;
    }

    if (typeCompte !== "acheteur" && !activite.trim()) {
      setErreur("Choisissez votre domaine d'activité.");
      return;
    }

    const communeFinale = estKinshasa ? communeKin : communeOuVillage.trim();
    if (!communeFinale) {
      setErreur(
        estKinshasa
          ? "Sélectionnez votre commune."
          : "Indiquez votre commune, ville ou localité."
      );
      return;
    }

    if (!quartier.trim()) {
      setErreur("Indiquez votre quartier.");
      return;
    }

    const telClean = cle9(telephone);
    if (telClean.length !== 9) {
      setErreur("Numéro WhatsApp invalide (ex. : +243810000000 ou 0810000000).");
      return;
    }

    const emailPropre = gmail.trim().toLowerCase();
    if (!emailPropre || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPropre)) {
      setErreur("Indiquez une adresse Gmail valide.");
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
      setErreur("Numéro WhatsApp invalide.");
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
        throw new Error(payload?.error || "Impossible d'envoyer le code.");
      }

      setOtpEnvoye(true);
      setCooldown(60);
      setMaskedEmail(payload?.maskedEmail || emailPropre);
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
      setErreur("Numéro WhatsApp invalide.");
      return;
    }
    if (codeClean.length !== 6) {
      setErreur("Saisissez le code à 6 chiffres.");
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
          role: typeCompte === "acheteur" ? "customer" : "vendor",
        }),
      });
      const verifyPayload = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || verifyPayload?.ok === false) {
        throw new Error(verifyPayload?.error || "Code invalide.");
      }

      if (verifyPayload?.tokenHash && supabase?.auth) {
        try {
          await supabase.auth.verifyOtp({
            token_hash: verifyPayload.tokenHash,
            type: "magiclink",
          });
        } catch {}
      }

      const nowIso = new Date().toISOString();
      const nomAfficheProfil =
        typeCompte === "acheteur"
          ? nomPrenom.trim()
          : nomProfilPublic.trim();
      const codeAmbPropre = codeAmbassadeur.trim().toUpperCase();
      const provinceFinale = estRDC ? province : pays;
      const communeFinale = estKinshasa ? communeKin : communeOuVillage.trim();

      const roleCompat =
        typeCompte === "acheteur"
          ? "client"
          : typeCompte === "detail"
          ? "vendeur"
          : typeCompte;

      const nouveauMembre = {
        id: verifyPayload?.userId || `usr_${telClean}_${Date.now()}`,
        typeCompte,
        role: roleCompat,
        nom: nomPrenom.trim(),
        nomPrenom: nomPrenom.trim(),
        nomEtablissement:
          typeCompte !== "acheteur" ? nomProfilPublic.trim() : undefined,
        activite: typeCompte !== "acheteur" ? activite.trim() : undefined,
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
        window.dispatchEvent(new Event("wenze-update"));
      }

      if (typeCompte !== "acheteur") {
        await enregistrerBoutiqueEtNotifierDG({
          id: `B-${telClean}`,
          nom: nomAfficheProfil,
          nomEtablissement: nomAfficheProfil,
          proprietaire: nomPrenom.trim(),
          telephone: telClean,
          whatsapp: telClean,
          ownerWhatsapp: telClean,
          typeCompte,
          role: roleCompat,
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

      setBienvenueVisible(true);
      setTimeout(() => {
        router.push(destinationFinale);
      }, 900);
    } catch (err: any) {
      setErreur(err?.message || "Erreur lors de la création du compte.");
    } finally {
      setChargement(false);
    }
  };

  if (bienvenueVisible) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-4 flex items-center justify-center">
        <div className="w-full rounded-3xl bg-black p-6 text-center text-white space-y-3">
          <h1 className="text-xl font-black">Bienvenue chez Wenze Wenze</h1>
          <p className="text-xs text-white/75">Votre compte est prêt.</p>
          <button
            type="button"
            onClick={() => router.push(destinationFinale)}
            className="w-full rounded-full bg-white py-3 text-xs font-black text-black"
          >
            Continuer →
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-4 pb-20">
      <div className="flex items-center justify-between text-xs mb-3">
        <Link href="/connexion" className="font-bold text-[#6C3CE0]">
          ← Connexion
        </Link>
      </div>

      <div className="rounded-3xl bg-black p-5 text-white">
        <h1 className="text-xl font-black">
          {etape === "coordonnees" ? "Créer un compte" : "Vérification"}
        </h1>
        <p className="mt-1 text-xs text-white/75">
          {etape === "coordonnees"
            ? "Renseignez vos informations de base."
            : "Entrez le code à 6 chiffres envoyé par e-mail."}
        </p>
      </div>

      {etape === "coordonnees" && (
        <form
          onSubmit={handlePasserAuthentification}
          className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 space-y-4"
        >
          <div>
            <p className="text-[11px] font-bold uppercase text-gray-600">
              Type de compte *
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => choisirTypeCompte("acheteur")}
                className={`rounded-2xl border p-3 text-left transition ${
                  typeCompte === "acheteur"
                    ? "border-black bg-black text-white"
                    : "border-gray-200 bg-[#FAFAFA] text-black"
                }`}
              >
                <div className="text-xs font-black">🛍️ Acheteur</div>
              </button>

              <button
                type="button"
                onClick={() => choisirTypeCompte("detail")}
                className={`rounded-2xl border p-3 text-left transition ${
                  typeCompte === "detail"
                    ? "border-black bg-black text-white"
                    : "border-gray-200 bg-[#FAFAFA] text-black"
                }`}
              >
                <div className="text-xs font-black">🏪 Vente en détail</div>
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
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="nom-prenom"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Nom et prénom *
            </label>
            <input
              id="nom-prenom"
              type="text"
              value={nomPrenom}
              onChange={(e) => setNomPrenom(e.target.value)}
              placeholder="Ex : Kelvin Kongolo"
              className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
            />
          </div>

          {typeCompte !== "acheteur" && (
            <>
              <div>
                <label
                  htmlFor="nom-profil-public"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Nom de l&apos;espace / établissement *
                </label>
                <input
                  id="nom-profil-public"
                  type="text"
                  value={nomProfilPublic}
                  onChange={(e) => setNomProfilPublic(e.target.value)}
                  placeholder="Ex : Espace Gombe"
                  className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
                />
              </div>

              <div>
                <label
                  htmlFor="activite-select"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Activité *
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

          <div className="rounded-2xl border border-gray-200 bg-[#FFFBF0] p-3.5 space-y-3">
            <p className="text-[11px] font-black uppercase text-black">
              Localisation
            </p>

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

            {estRDC && (
              <div>
                <label
                  htmlFor="province-select"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Province *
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

            {estKinshasa ? (
              <div>
                <label
                  htmlFor="commune-kin-24"
                  className="block text-[11px] font-bold uppercase text-gray-600"
                >
                  Commune *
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
                  Commune, ville ou localité *
                </label>
                <input
                  id="commune-village-input"
                  type="text"
                  value={communeOuVillage}
                  onChange={(e) => setCommuneOuVillage(e.target.value)}
                  placeholder="Ex : Lubumbashi, Matadi..."
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-black outline-none focus:border-black"
                />
              </div>
            )}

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
                placeholder="Ex : Gombe, Matonge..."
                className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-black outline-none focus:border-black"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-tel"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Numéro WhatsApp *
            </label>
            <input
              id="reg-tel"
              type="tel"
              value={telephone}
              onChange={(e) => setTelephone(e.target.value)}
              placeholder="+243810000000"
              className="mt-1.5 w-full rounded-2xl border border-gray-200 bg-[#FAFAFA] px-3.5 py-2.5 text-sm text-black outline-none focus:border-black"
            />
          </div>

          <div>
            <label
              htmlFor="gmail-opt"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Adresse Gmail *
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

          <div>
            <label
              htmlFor="code-amb-opt"
              className="block text-[11px] font-bold uppercase text-gray-600"
            >
              Code d&apos;invitation (facultatif)
            </label>
            <input
              id="code-amb-opt"
              type="text"
              value={codeAmbassadeur}
              onChange={(e) => setCodeAmbassadeur(e.target.value.toUpperCase())}
              placeholder="Ex : INV-KIN-01"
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
            Continuer →
          </button>
        </form>
      )}

      {etape === "authentification" && (
        <form
          onSubmit={(e) => void handleValiderEtTerminer(e)}
          className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 space-y-4"
        >
          <div className="rounded-2xl border border-gray-200 bg-[#FFFBF0] p-3 text-xs text-gray-700 space-y-1">
            <div>
              <b>Nom :</b> {nomPrenom.trim()}
            </div>
            <div>
              <b>WhatsApp :</b> +243{cle9(telephone)} • <b>Gmail :</b>{" "}
              {gmail.trim().toLowerCase()}
            </div>
          </div>

          <p className="text-xs text-gray-600">
            Envoyez le code à 6 chiffres sur{" "}
            <b>{maskedEmail || gmail.trim().toLowerCase()}</b>.
          </p>

          <button
            type="button"
            onClick={() => void handleEnvoyerOtp()}
            disabled={chargement || cooldown > 0}
            className="w-full rounded-full bg-black py-3 text-[12px] font-black text-white disabled:opacity-50"
          >
            {chargement && !otpEnvoye
              ? "Envoi..."
              : cooldown > 0
              ? `Renvoyer dans ${cooldown}s`
              : otpEnvoye
              ? "Renvoyer le code"
              : "Envoyer le code"}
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
            {chargement ? "Validation..." : "Terminer l'inscription"}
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
            ← Modifier mes informations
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
