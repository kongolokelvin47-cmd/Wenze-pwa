"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";
import {
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  usd,
} from "@/lib/paiement";
import {
  supabase,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const MAX_FREE_IMAGES = Math.min(3, Number(FREEMIUM?.maxImages || 3));
const FREE_DAYS = Number(FREEMIUM?.dureeJours || 30);

const TYPES_INVITATION_AUTORISES = new Set<TypeCompteWenze>([
  "acheteur",
  "detail",
  "grossiste",
  "prestataire",
]);

function readJsonArray(key: string): any[] {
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

function readConfigPublique(): Record<string, any> {
  try {
    if (typeof window === "undefined") return {};
    const raw = localStorage.getItem("wenze_config_publique");
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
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
      couleurBouton:
        theme?.btn || pub?.couleurBouton || cfg?.couleurBouton || "#000000",
      rayonCarte: pub?.rayonCarte || theme?.radius || "24px",
    };
  } catch {
    return {};
  }
}

function normalizeOwnerKey(raw: string): string {
  const digits = String(raw || "")
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
  return digits || String(raw || "").trim().toLowerCase();
}

function pousserNotificationInvitation(
  code: string,
  valide: boolean,
  detail: string,
  parrainWa?: string
) {
  try {
    if (typeof window === "undefined") return;
    const msg = valide
      ? `Lien d'invitation ${code} ouvert (${detail})`
      : `Lien d'invitation ${code} refusé (${detail})`;

    const owner = normalizeOwnerKey(parrainWa || "");
    if (owner) {
      const key = `wenze_notifications_perso_${owner}`;
      const prev = readJsonArray(key);
      const last = prev[0];
      if (
        !last ||
        last.message !== msg ||
        Date.now() - Number(last.ts || 0) >= 4000
      ) {
        const entry = {
          id: `notif_inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ownerKey: owner,
          ts: Date.now(),
          date: new Date().toLocaleString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }),
          titre: "Invitation WENZE",
          role: "prestataire",
          type: "compte",
          message: msg,
          lu: false,
        };
        localStorage.setItem(key, JSON.stringify([entry, ...prev].slice(0, 60)));

        if (supabase?.from) {
          void supabase
            .from("notifications_perso")
            .insert({
              owner_key: owner,
              titre: "Invitation WENZE",
              message: msg,
              lu: false,
            })
            .then(() => {});
        }
      }
    }

    notifierFluxDG("compte", msg, {
      codeInvitation: code,
      valide,
      parrainWa: parrainWa || "",
    });
    window.dispatchEvent(new Event("wenze-notifications-update"));
  } catch {}
}

export default function PageInvitationPublique() {
  const params = useParams();
  const code = String((params as any)?.code || "")
    .trim()
    .toUpperCase();

  const [inv, setInv] = useState<{
    parrain_nom: string;
    parrain_type: TypeCompteWenze;
    parrain_wa: string;
    code: string;
  } | null>(null);
  const [charge, setCharge] = useState(true);
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2300)
  );

  useEffect(() => {
    let active = true;

    const evalCode = () => {
      setDesign(readDesignPerso());
      setTauxActif(Number(getTauxCDFActif() || 2300));

      if (!code) {
        if (active) {
          setInv(null);
          setCharge(false);
        }
        return;
      }

      const cfg = readConfigPublique();
      const codesBloques: string[] = Array.isArray(cfg?.codesInvitationBloques)
        ? cfg.codesInvitationBloques.map((c: any) =>
            String(c || "").toUpperCase()
          )
        : Array.isArray(cfg?.codesBloques)
        ? cfg.codesBloques.map((c: any) => String(c || "").toUpperCase())
        : [];

      if (codesBloques.includes(code) || cfg?.invitationsActives === false) {
        pousserNotificationInvitation(
          code,
          false,
          "Code bloqué ou invitations suspendues via config_publique"
        );
        if (active) {
          setInv(null);
          setCharge(false);
        }
        return;
      }

      const allUsers = readJsonArray("wenze_all_users");
      const parrain = allUsers.find((u: any) => {
        const uCode = String(
          u?.myInviteCode || u?.inviteCode || u?.code_invitation || ""
        ).toUpperCase();
        return uCode === code;
      });

      const invitations = readJsonArray("wenze_invitations");
      const invData = invitations.find((x: any) => {
        const iCode = String(
          x?.codeInvitation || x?.codeParrainage || x?.code || ""
        ).toUpperCase();
        return iCode === code;
      });

      const roleBrut = String(
        parrain?.role ||
          parrain?.typeCompte ||
          parrain?.type_compte ||
          parrain?.user_type ||
          invData?.parrainType ||
          invData?.parrain_type ||
          ""
      )
        .toLowerCase()
        .trim();

      if (
        roleBrut === "ambassadeur" ||
        roleBrut === "superviseur" ||
        roleBrut === "dg" ||
        Boolean(parrain?.isAmbassadeur) ||
        Boolean(invData?.isAmbassadeur)
      ) {
        pousserNotificationInvitation(
          code,
          false,
          "Rôle non éligible aux invitations"
        );
        if (active) {
          setInv(null);
          setCharge(false);
        }
        return;
      }

      if (!parrain && !invData) {
        pousserNotificationInvitation(code, false, "Code introuvable");
        if (active) {
          setInv(null);
          setCharge(false);
        }
        return;
      }

      const typeCompteParrain = normalizeTypeCompte(
        parrain?.typeCompte ||
          parrain?.type_compte ||
          parrain?.role ||
          invData?.parrainType ||
          invData?.parrain_type ||
          "acheteur"
      );

      const typeEffectif: TypeCompteWenze = TYPES_INVITATION_AUTORISES.has(
        typeCompteParrain
      )
        ? typeCompteParrain
        : "acheteur";

      const nomParrain =
        parrain?.nomEtablissement ||
        parrain?.boutiqueName ||
        parrain?.nom ||
        parrain?.name ||
        invData?.parrainNom ||
        invData?.parrain_nom ||
        "Membre Wenze Wenze";

      const waParrain = String(
        parrain?.ownerWhatsapp ||
          parrain?.whatsapp ||
          invData?.parrainWa ||
          ""
      );

      pousserNotificationInvitation(
        code,
        true,
        `Parrain ${typeEffectif}`,
        waParrain
      );
      if (active) {
        setInv({
          parrain_nom: nomParrain,
          parrain_type: typeEffectif,
          parrain_wa: waParrain,
          code,
        });
        setCharge(false);
      }
    };

    evalCode();

    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) await chargerConfigTarifsDepuisSupabase(supabase);
      } catch {}
      if (active) evalCode();
    })();

    const onSync = () => evalCode();
    window.addEventListener("wenze-design-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);
    window.addEventListener("storage", onSync);

    return () => {
      active = false;
      window.removeEventListener("wenze-design-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
      window.removeEventListener("storage", onSync);
    };
  }, [code]);

  const bgCouleur = design.couleurFond || "#FFFBF0";
  const couleurBtn = design.couleurBouton || "#000000";
  const rayonCarte = design.rayonCarte || "24px";

  if (charge) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-black text-white p-6 font-bold flex items-center justify-center">
        Vérification de l&apos;invitation...
      </div>
    );
  }

  if (!inv) {
    return (
      <div
        style={{ background: bgCouleur }}
        className="max-w-[430px] mx-auto min-h-screen p-6 text-center flex flex-col justify-center"
      >
        <p className="text-[40px]">🔒</p>
        <h1 className="font-black text-[20px] mt-2">
          Lien d&apos;invitation indisponible
        </h1>
        <p className="text-[12px] text-gray-600 mt-2">
          Ce code est invalide, désactivé, ou n&apos;appartient pas à un
          compte Wenze Wenze éligible.
        </p>
        <Link
          href="/"
          style={{ background: couleurBtn }}
          className="mt-6 text-white py-4 rounded-full font-black text-[12px] block"
        >
          Retour à l&apos;accueil Wenze Wenze
        </Link>
      </div>
    );
  }

  const label =
    inv.parrain_type === "grossiste"
      ? "🏭 Grossiste et autres"
      : inv.parrain_type === "detail"
      ? "🏬 Vente en détail"
      : inv.parrain_type === "prestataire"
      ? "🔧 Prestataire de service"
      : "👤 Acheteur";

  const typeInscription =
    inv.parrain_type === "grossiste"
      ? "grossiste"
      : inv.parrain_type === "detail"
      ? "detail"
      : inv.parrain_type === "prestataire"
      ? "prestataire"
      : "acheteur";

  const queryParams = new URLSearchParams({
    code: inv.code,
    type: typeInscription,
    ...(inv.parrain_wa ? { parrain: inv.parrain_wa } : {}),
  }).toString();

  return (
    <div
      style={{ background: bgCouleur }}
      className="max-w-[430px] mx-auto min-h-screen p-6 flex flex-col justify-center"
    >
      <div
        style={{ borderRadius: rayonCarte }}
        className="bg-white border-2 border-black p-6 text-center"
      >
        <p className="text-[40px]">🎁</p>
        <h1 className="font-black text-[20px] leading-tight mt-1">
          {label} {inv.parrain_nom}
          <br />
          vous invite sur Wenze Wenze
        </h1>
        <p className="text-[12px] text-gray-600 mt-2">
          Plateforme de commerce et services à Kinshasa et dans les 26
          provinces de la RDC • <b>0 % commission</b>
          <br />
          Taux : {tauxActif} CDF/$ • Max {PLAFOND_ACTIVES} annonces actives
        </p>

        <div
          style={{ background: bgCouleur }}
          className="border rounded-2xl p-3 mt-4 text-[11px] text-gray-700"
        >
          Freemium :{" "}
          <b>
            {MAX_FREE_IMAGES} images max / {FREE_DAYS} jours
          </b>{" "}
          puis <b>is_visible = false</b> • Minimum : <b>{usd(1)}</b> (
          {toCDFString(1)})
        </div>

        <div className="bg-gray-100 rounded-full py-2 px-4 mt-4 font-black text-[12px] inline-block">
          Code d&apos;invitation : {inv.code}
        </div>

        <Link
          href={`/inscription?${queryParams}`}
          style={{ background: couleurBtn }}
          className="mt-4 text-white py-4 rounded-full font-black text-[12px] block"
        >
          S&apos;inscrire avec cette invitation
        </Link>

        <Link
          href={`/auth?code=${encodeURIComponent(inv.code)}`}
          className="mt-2 border-2 border-black py-3 rounded-full font-black text-[12px] block"
        >
          J&apos;ai déjà un compte
        </Link>

        <p className="text-[10px] text-gray-400 mt-4 leading-relaxed">
          Comptes Wenze Wenze : Acheteur, Vente en détail, Grossiste et autres,
          Prestataire de service • 0 % commission.
        </p>
      </div>
    </div>
  );
}
