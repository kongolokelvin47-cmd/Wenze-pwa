"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  supabase,
  syncCompteVersSupabase,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  normalizeTypeCompte,
  getTypeCompteMeta,
  type TypeCompteWenze,
} from "@/lib/categories";
import { getTauxCDFActif, chargerConfigTarifsDepuisSupabase } from "@/lib/paiement";

export const dynamic = "force-dynamic";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
      rayonCarte: pub?.rayonCarte || theme?.radius || "20px",
    };
  } catch {
    return {};
  }
}

function pousserNotificationIdentite(
  message: string,
  typeCompte: TypeCompteWenze,
  wa: string,
  userObj?: any
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(userObj || { whatsapp: wa });
    if (owner) {
      const key = `wenze_notifications_perso_${owner}`;
      const rawPerso = localStorage.getItem(key);
      const listPerso = rawPerso ? JSON.parse(rawPerso) : [];
      const arrPerso = Array.isArray(listPerso) ? listPerso : [];
      arrPerso.unshift({
        id: `notif_id_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ownerKey: owner,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        titre: "Sécurité & Identifiants WENZE",
        role: typeCompte,
        type: "compte",
        message,
        lu: false,
      });
      localStorage.setItem(key, JSON.stringify(arrPerso.slice(0, 60)));

      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre: "Sécurité & Identifiants WENZE",
            message,
            lu: false,
          })
          .then(() => {});
      }
    }

    notifierFluxDG("compte", message, {
      whatsapp: wa,
      typeCompte,
      email: userObj?.email || "",
    });

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function IdentifiantsProfilPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"link_email" | "recover_phone">("link_email");
  const [session, setSession] = useState<any>(null);
  const [phoneInput, setPhoneInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [codeOtp, setCodeOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [erreur, setErreur] = useState("");
  const [succes, setSucces] = useState("");
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2300)
  );

  useEffect(() => {
    const syncDesign = () => {
      setDesign(readDesignPerso());
      setTauxActif(Number(getTauxCDFActif() || 2300));
    };
    syncDesign();
    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) await chargerConfigTarifsDepuisSupabase(supabase);
        syncDesign();
      } catch {}
    })();

    window.addEventListener("wenze-design-update", syncDesign);
    window.addEventListener("wenze-tarifs-update", syncDesign);
    window.addEventListener("storage", syncDesign);

    const s: any = lireSession();
    if (s) {
      setSession(s);
      setPhoneInput(cle9(s.ownerWhatsapp || s.whatsapp || s.telephone || ""));
      setEmailInput(s.email || "");
    } else {
      setMode("recover_phone");
    }

    return () => {
      window.removeEventListener("wenze-design-update", syncDesign);
      window.removeEventListener("wenze-tarifs-update", syncDesign);
      window.removeEventListener("storage", syncDesign);
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const basculerMode = (nextMode: "link_email" | "recover_phone") => {
    setMode(nextMode);
    setCodeSent(false);
    setCodeOtp("");
    setErreur("");
    setSucces("");
    if (nextMode === "recover_phone") {
      setPhoneInput("");
    } else if (session) {
      setPhoneInput(
        cle9(session.ownerWhatsapp || session.whatsapp || session.telephone || "")
      );
    }
  };

  const demanderCode = async () => {
    if (loading || cooldown > 0) return;
    setErreur("");
    setSucces("");

    const emailClean = emailInput.trim().toLowerCase();
    const waDigits = cle9(phoneInput);

    if (!emailClean || !EMAIL_REGEX.test(emailClean)) {
      setErreur("Saisissez une adresse Gmail valide.");
      return;
    }
    if (waDigits.length !== 9) {
      setErreur("Saisissez un numéro WhatsApp RDC valide à 9 chiffres.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/update-identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_email_otp",
          email: emailClean,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) {
        throw new Error(payload?.error || "Impossible d'envoyer le code.");
      }

      setCodeSent(true);
      setCooldown(60);
      setSucces(
        `Code à 6 chiffres envoyé sur ${emailClean} (expire dans 5 min).`
      );
    } catch (e: any) {
      setErreur(e?.message || "Erreur lors de l'envoi.");
    } finally {
      setLoading(false);
    }
  };

  const confirmerChangement = async () => {
    if (loading) return;
    setErreur("");
    setSucces("");

    const emailClean = emailInput.trim().toLowerCase();
    const waDigits = cle9(phoneInput);
    const codeClean = codeOtp.replace(/\D/g, "").slice(0, 6);

    if (codeClean.length !== 6) {
      setErreur("Saisissez le code à 6 chiffres reçu sur Gmail.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/update-identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm_update",
          mode,
          email: emailClean,
          phone: `+243${waDigits}`,
          code: codeClean,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) {
        throw new Error(payload?.error || "Validation impossible.");
      }

      if (payload?.tokenHash && supabase?.auth) {
        try {
          await supabase.auth.verifyOtp({
            token_hash: payload.tokenHash,
            type: "magiclink",
          });
        } catch {}
      }

      const typeCompteActuel: TypeCompteWenze = normalizeTypeCompte(
        session?.typeCompte ||
          session?.type_compte ||
          (payload?.profile?.role === "vendor" ? "detail" : session?.role)
      );

      const now = new Date().toISOString();
      const updatedUser = {
        ...(session || {}),
        id: payload?.profile?.id || session?.id || `USR-${waDigits}`,
        ownerWhatsapp: waDigits,
        whatsapp: waDigits,
        telephone: waDigits,
        phone_e164: `+243${waDigits}`,
        email: emailClean,
        typeCompte: typeCompteActuel,
        type_compte: typeCompteActuel,
        role:
          typeCompteActuel === "acheteur"
            ? "client"
            : typeCompteActuel === "detail"
            ? "vendeur"
            : typeCompteActuel,
        user_type: typeCompteActuel,
        whatsapp_verified: true,
        updatedAt: now,
      };

      if (typeof window !== "undefined") {
        localStorage.setItem("wenze_user", JSON.stringify(updatedUser));
        try {
          const allRaw = localStorage.getItem("wenze_all_users");
          const all = allRaw ? JSON.parse(allRaw) : [];
          const arr = Array.isArray(all) ? all : [];
          const idx = arr.findIndex(
            (u: any) =>
              u.id === updatedUser.id ||
              cle9(u.ownerWhatsapp || u.whatsapp) === waDigits ||
              u.email === emailClean
          );
          if (idx >= 0) arr[idx] = { ...arr[idx], ...updatedUser };
          else arr.push(updatedUser);
          localStorage.setItem(
            "wenze_all_users",
            JSON.stringify(arr.slice(0, 500))
          );
        } catch {}
      }

      setSession(updatedUser);
      void syncCompteVersSupabase(updatedUser);

      pousserNotificationIdentite(
        mode === "link_email"
          ? `Gmail lié (${emailClean}) au WhatsApp +243${waDigits}`
          : `Compte récupéré via ${emailClean} • nouveau WhatsApp +243${waDigits}`,
        typeCompteActuel,
        waDigits,
        updatedUser
      );

      setSucces(payload?.message || "Mise à jour enregistrée.");
      setCodeSent(false);
      setCodeOtp("");

      if (mode === "recover_phone") {
        setTimeout(
          () =>
            router.push(typeCompteActuel === "acheteur" ? "/acheteur" : "/profil"),
          900
        );
      }
    } catch (e: any) {
      setErreur(e?.message || "Erreur lors de la validation.");
    } finally {
      setLoading(false);
    }
  };

  const bgCouleur = design.couleurFond || "#FFFBF0";
  const couleurBtn = design.couleurBouton || "#000000";
  const rayonCarte = design.rayonCarte || "16px";
  const metaCompte = session
    ? getTypeCompteMeta(
        normalizeTypeCompte(
          session?.typeCompte || session?.type_compte || session?.role
        )
      )
    : null;

  return (
    <div
      className="max-w-[430px] mx-auto min-h-screen pb-16"
      style={{ background: bgCouleur }}
    >
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
        <Link
          href="/profil"
          className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center font-bold"
        >
          ←
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-black text-[15px] truncate">
            Sécurité &amp; Identifiants Wenze
          </h1>
          <p className="text-[10px] text-gray-500">
            Gmail &amp; WhatsApp • Taux {tauxActif} CDF/$
          </p>
        </div>
        {metaCompte ? (
          <span className="text-[9px] font-black bg-gray-100 px-2.5 py-1 rounded-full shrink-0">
            {metaCompte.icon} {metaCompte.label}
          </span>
        ) : null}
      </header>

      <div className="p-4 space-y-4">
        <div className="flex bg-white border rounded-full p-1">
          <button
            type="button"
            onClick={() => basculerMode("link_email")}
            style={mode === "link_email" ? { background: couleurBtn } : undefined}
            className={`flex-1 py-2 rounded-full text-xs font-black ${
              mode === "link_email" ? "text-white" : "text-gray-600"
            }`}
          >
            Lier / Changer Gmail
          </button>
          <button
            type="button"
            onClick={() => basculerMode("recover_phone")}
            style={
              mode === "recover_phone" ? { background: couleurBtn } : undefined
            }
            className={`flex-1 py-2 rounded-full text-xs font-black ${
              mode === "recover_phone" ? "text-white" : "text-gray-600"
            }`}
          >
            Numéro perdu
          </button>
        </div>

        <div
          style={{ borderRadius: rayonCarte }}
          className="bg-white border p-4 space-y-3"
        >
          <p className="text-xs text-gray-600 leading-relaxed">
            {mode === "link_email"
              ? "Associe ou modifie ton adresse Gmail sur ton numéro WhatsApp actuel pour recevoir tes codes OTP."
              : "Saisis le Gmail déjà lié à ton compte, valide le code reçu, puis enregistre ton nouveau numéro WhatsApp RDC."}
          </p>

          <div>
            <label className="text-[11px] font-bold text-gray-600">
              {mode === "link_email"
                ? "Nouvelle adresse Gmail *"
                : "Adresse Gmail du compte *"}
            </label>
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="ex. : nom@gmail.com"
              disabled={codeSent}
              className="w-full mt-1 border rounded-xl px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-black disabled:bg-gray-50"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-600">
              {mode === "link_email"
                ? "Numéro WhatsApp actuel *"
                : "Nouveau numéro WhatsApp RDC *"}
            </label>
            <div className="flex items-center border rounded-xl overflow-hidden mt-1">
              <span className="bg-gray-100 px-3 py-3 text-sm font-black border-r">
                +243
              </span>
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="81 000 0000"
                disabled={codeSent && mode === "link_email"}
                className="w-full px-3 py-3 text-sm outline-none disabled:bg-gray-50"
              />
            </div>
          </div>

          {codeSent ? (
            <div>
              <label className="text-[11px] font-bold text-gray-600">
                Code à 6 chiffres reçu par Gmail *
              </label>
              <input
                value={codeOtp}
                onChange={(e) =>
                  setCodeOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="000000"
                inputMode="numeric"
                maxLength={6}
                className="w-full mt-1 border-2 border-black rounded-xl px-4 py-3 text-center text-xl font-black tracking-[0.4em] outline-none"
              />
            </div>
          ) : null}

          {erreur ? (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold p-3 rounded-xl"
            >
              {erreur}
            </div>
          ) : null}

          {succes ? (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold p-3 rounded-xl">
              {succes}
            </div>
          ) : null}

          {!codeSent ? (
            <button
              type="button"
              onClick={() => void demanderCode()}
              disabled={loading || cooldown > 0}
              style={{ background: couleurBtn }}
              className="w-full text-white rounded-xl py-3.5 text-sm font-black disabled:opacity-50"
            >
              {loading
                ? "Envoi..."
                : cooldown > 0
                ? `Patiente ${cooldown}s`
                : "Recevoir le code sur Gmail"}
            </button>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void confirmerChangement()}
                disabled={loading}
                style={{ background: couleurBtn }}
                className="w-full text-white rounded-xl py-3.5 text-sm font-black disabled:opacity-50"
              >
                {loading ? "Validation..." : "Confirmer le code à 6 chiffres"}
              </button>
              <button
                type="button"
                onClick={() => void demanderCode()}
                disabled={loading || cooldown > 0}
                className="w-full text-xs underline font-bold text-gray-600 py-1"
              >
                {cooldown > 0
                  ? `Renvoyer dans 00:${String(cooldown).padStart(2, "0")}`
                  : "Renvoyer le code"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
