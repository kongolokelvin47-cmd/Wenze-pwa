"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  supabase,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";
import { lireSession, cle9 } from "@/lib/connexion";
import { verifierPinDG } from "@/lib/dg-prive";
import {
  normalizeTypeCompte,
  type TypeCompteWenze,
} from "@/lib/categories";
import {
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  verifierAbonnement,
  toCDFString,
  usd,
} from "@/lib/paiement";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const MAX_FREE_IMAGES = Math.min(3, Number(FREEMIUM?.maxImages || 3));
const FREE_DAYS = Number(FREEMIUM?.dureeJours || 30);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type RoleOuTypeAuth = TypeCompteWenze | "dg";

function normaliserRoleOuType(raw: any): RoleOuTypeAuth {
  const r = String(raw || "")
    .toLowerCase()
    .trim();
  if (r === "dg" || r === "admin") return "dg";
  return normalizeTypeCompte(raw || "detail");
}

function lireConfigPubliqueLocale(): Record<string, any> {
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
      rayonCarte: pub?.rayonCarte || theme?.radius || "16px",
    };
  } catch {
    return {};
  }
}

function pousserNotificationAuth(
  action:
    | "AUTH_OTP_ENVOYE"
    | "AUTH_CONNEXION_OK"
    | "AUTH_INSCRIPTION_OK"
    | "AUTH_ECHEC",
  roleOrType: string,
  waDigits: string,
  detail?: string
) {
  try {
    if (typeof window === "undefined") return;
    const owner = cle9(waDigits);
    const msg =
      action === "AUTH_OTP_ENVOYE"
        ? `Code OTP envoyé (${roleOrType}${owner ? ` • +243${owner}` : ""})`
        : action === "AUTH_CONNEXION_OK"
        ? `Connexion réussie (${roleOrType}${owner ? ` • +243${owner}` : ""})`
        : action === "AUTH_INSCRIPTION_OK"
        ? `Inscription réussie (${roleOrType}${owner ? ` • +243${owner}` : ""})`
        : `Échec authentification (${roleOrType}${detail ? ` • ${detail}` : ""})`;

    if (owner) {
      const key = `wenze_notifications_perso_${owner}`;
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      const prev = Array.isArray(parsed) ? parsed : [];
      const last = prev[0];
      if (
        !last ||
        last.message !== msg ||
        Date.now() - Number(last.ts || 0) >= 4000
      ) {
        const entry = {
          id: `notif_auth_${Date.now()}_${Math.random()
            .toString(36)
            .slice(2, 7)}`,
          ownerKey: owner,
          ts: Date.now(),
          date: new Date().toLocaleString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }),
          titre: "Sécurité WENZE WENZE",
          role: roleOrType,
          type: "auth",
          message: msg,
          lu: false,
        };
        localStorage.setItem(key, JSON.stringify([entry, ...prev].slice(0, 60)));

        if (supabase?.from) {
          void supabase
            .from("notifications_perso")
            .insert({
              owner_key: owner,
              titre: "Sécurité WENZE WENZE",
              message: msg,
              lu: false,
            })
            .then(() => {});
        }
      }
    }

    notifierFluxDG("compte", msg, {
      whatsapp: owner,
      role: roleOrType,
      detail: detail || "",
    });
    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function AuthPage() {
  const router = useRouter();
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isLogin, setIsLogin] = useState(true);
  const [etapeOtp, setEtapeOtp] = useState<"DEMANDE" | "VERIFICATION">("DEMANDE");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [codeOtp, setCodeOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [erreur, setErreur] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [showDgPin, setShowDgPin] = useState(false);
  const [dgPinInput, setDgPinInput] = useState("");
  const [userRole, setUserRole] = useState<RoleOuTypeAuth | null>(null);
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2300)
  );
  const [cfgPublique, setCfgPublique] = useState<Record<string, any>>({});
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [latenceMs, setLatenceMs] = useState<number | null>(null);

  const synchroniserConfig = useCallback(async () => {
    const locale = lireConfigPubliqueLocale();
    setCfgPublique(locale);
    setDesign(readDesignPerso());
    setTauxActif(Number(getTauxCDFActif() || 2300));

    try {
      await hydraterDepuisSupabase();
      if (supabase) await chargerConfigTarifsDepuisSupabase(supabase);
    } catch {}

    const t0 =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      if (supabase?.from) {
        const { data } = await supabase
          .from("config_publique")
          .select("*")
          .eq("id", 1)
          .maybeSingle();
        const t1 =
          typeof performance !== "undefined" ? performance.now() : Date.now();
        setLatenceMs(Math.max(1, Math.round(t1 - t0)));
        if (data) {
          const merged = { ...locale, ...data };
          setCfgPublique(merged);
          if (Number(data.taux_cdf) > 0) {
            setTauxActif(Number(data.taux_cdf));
          }
          try {
            localStorage.setItem(
              "wenze_config_publique",
              JSON.stringify(merged)
            );
          } catch {}
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    void synchroniserConfig();

    try {
      const session: any = lireSession();
      if (session?.dgSessionActive) {
        router.replace("/dg-prive");
        return;
      }
    } catch {}

    const onSync = () => {
      const locale = lireConfigPubliqueLocale();
      setCfgPublique(locale);
      setDesign(readDesignPerso());
      setTauxActif(Number(getTauxCDFActif() || 2300));
    };
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    window.addEventListener("wenze-design-update", onSync);
    window.addEventListener("wenze-tarifs-update", onSync);

    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
      window.removeEventListener("wenze-design-update", onSync);
      window.removeEventListener("wenze-tarifs-update", onSync);
    };
  }, [router, synchroniserConfig]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const syncWenzeUser = async (
    supaUserId: string,
    userEmail: string,
    roleOrTypeFromProfile?: string,
    waFromProfile?: string
  ) => {
    try {
      const now = new Date().toISOString();
      const existingRaw =
        typeof window !== "undefined"
          ? localStorage.getItem("wenze_user")
          : null;
      const existing = existingRaw ? JSON.parse(existingRaw) : null;

      let profile: any = null;
      if (supabase?.from) {
        try {
          const { data } = await supabase
            .from("profiles")
            .select(
              "id, whatsapp, phone_e164, email, role, user_type, type_compte, created_at"
            )
            .eq("id", supaUserId)
            .maybeSingle();
          profile = data;
        } catch {}
      }

      const wa = cle9(
        waFromProfile ||
          profile?.whatsapp ||
          profile?.phone_e164 ||
          whatsapp ||
          existing?.ownerWhatsapp ||
          existing?.whatsapp ||
          ""
      );

      const typeCompteStandard: TypeCompteWenze = normalizeTypeCompte(
        roleOrTypeFromProfile ||
          profile?.type_compte ||
          profile?.user_type ||
          profile?.role ||
          existing?.typeCompte ||
          existing?.role ||
          "detail"
      );

      const roleCompat =
        typeCompteStandard === "acheteur"
          ? "client"
          : typeCompteStandard === "detail"
          ? "vendeur"
          : typeCompteStandard;

      const wenzeUser = {
        id: supaUserId,
        ownerWhatsapp: wa,
        whatsapp: wa,
        telephone: wa,
        phone_e164: wa ? `+243${wa}` : existing?.phone_e164 || "",
        email: userEmail || profile?.email || existing?.email || "",
        typeCompte: typeCompteStandard,
        role: roleCompat,
        user_type: roleCompat,
        createdAt: profile?.created_at || existing?.createdAt || now,
        updatedAt: now,
        isCache: false,
        is_visible: true,
        ownerId: supaUserId,
        palierId: existing?.palierId || null,
        palierExpireAt: existing?.palierExpireAt || null,
      };

      if (typeof window !== "undefined") {
        localStorage.setItem("wenze_user", JSON.stringify(wenzeUser));
        try {
          const allRaw = localStorage.getItem("wenze_all_users");
          const all = allRaw ? JSON.parse(allRaw) : [];
          const arr = Array.isArray(all) ? all : [];
          const idx = arr.findIndex(
            (u: any) =>
              (wa && cle9(u.ownerWhatsapp || u.whatsapp) === wa) ||
              u.id === supaUserId
          );
          if (idx >= 0) arr[idx] = { ...arr[idx], ...wenzeUser };
          else arr.push(wenzeUser);
          localStorage.setItem(
            "wenze_all_users",
            JSON.stringify(arr.slice(0, 500))
          );
        } catch {}
        window.dispatchEvent(new Event("wenze-update"));
      }

      return wenzeUser;
    } catch {
      return null;
    }
  };

  const handleSendOtp = async () => {
    if (loading || cooldown > 0) return;
    setErreur("");
    setInfoMsg("");

    const waDigits = cle9(whatsapp);
    const emailPropre = email.trim().toLowerCase();

    if (waDigits.length !== 9) {
      setErreur(
        "Numéro WhatsApp RDC invalide (ex. : +243810000000, 243970000000 ou 0825000000)."
      );
      return;
    }

    if (emailPropre && !EMAIL_REGEX.test(emailPropre)) {
      setErreur("Adresse Gmail invalide.");
      return;
    }

    setLoading(true);
    const t0 =
      typeof performance !== "undefined" ? performance.now() : Date.now();

    try {
      const res = await fetch("/api/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: `+243${waDigits}`,
          email: emailPropre || undefined,
          mode: isLogin ? "login" : "signup",
        }),
      });
      const payload = await res.json().catch(() => ({}));

      const t1 =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      setLatenceMs(Math.max(1, Math.round(t1 - t0)));

      if (!res.ok || payload?.ok === false) {
        throw new Error(payload?.error || "Impossible d'envoyer le code OTP.");
      }

      setMaskedEmail(payload?.maskedEmail || emailPropre);
      setEtapeOtp("VERIFICATION");
      setCooldown(60);
      setInfoMsg("Code à 6 chiffres envoyé par Gmail (valide 5 minutes).");
      pousserNotificationAuth(
        "AUTH_OTP_ENVOYE",
        isLogin ? "connexion" : "inscription",
        waDigits,
        payload?.maskedEmail || emailPropre
      );
    } catch (e: any) {
      pousserNotificationAuth(
        "AUTH_ECHEC",
        isLogin ? "connexion" : "inscription",
        waDigits,
        e?.message || ""
      );
      setErreur(e?.message || "Erreur lors de l'envoi du code.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (loading) return;
    setErreur("");
    setInfoMsg("");

    const waDigits = cle9(whatsapp);
    const codeNettoye = codeOtp.replace(/\D/g, "").slice(0, 6);

    if (waDigits.length !== 9 || codeNettoye.length !== 6) {
      setErreur("Saisissez le code à 6 chiffres reçu sur votre Gmail.");
      return;
    }

    setLoading(true);
    const t0 =
      typeof performance !== "undefined" ? performance.now() : Date.now();

    try {
      const res = await fetch("/api/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: `+243${waDigits}`,
          code: codeNettoye,
          role: isLogin ? "customer" : "vendor",
        }),
      });
      const payload = await res.json().catch(() => ({}));

      const t1 =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      setLatenceMs(Math.max(1, Math.round(t1 - t0)));

      if (!res.ok || payload?.ok === false) {
        throw new Error(payload?.error || "Code OTP invalide ou expiré.");
      }

      if (payload?.tokenHash && supabase?.auth) {
        try {
          await supabase.auth.verifyOtp({
            token_hash: payload.tokenHash,
            type: "magiclink",
          });
        } catch {}
      }

      const roleNorm = normaliserRoleOuType(
        payload?.role ||
          payload?.typeCompte ||
          (isLogin ? "acheteur" : "detail")
      );
      setUserRole(roleNorm);

      if (roleNorm === "dg") {
        if (!showDgPin) {
          setShowDgPin(true);
          setLoading(false);
          return;
        }
        const pinOk =
          typeof verifierPinDG === "function"
            ? Boolean(verifierPinDG(dgPinInput.trim()))
            : false;
        if (!pinOk) {
          pousserNotificationAuth("AUTH_ECHEC", "dg", waDigits, "PIN DG invalide");
          setErreur("Code PIN Bureau DG invalide.");
          setLoading(false);
          return;
        }
        try {
          sessionStorage.setItem(
            "wenze_dg_auth",
            JSON.stringify({
              role: "dg",
              roleAdmin: "dg",
              dgSessionActive: true,
              whatsapp: waDigits,
              at: Date.now(),
            })
          );
        } catch {}
        pousserNotificationAuth("AUTH_CONNEXION_OK", "dg", waDigits);
        router.push("/dg-prive");
        return;
      }

      const supaUserId = payload?.userId || `USR-${waDigits}`;
      const resolvedEmail =
        payload?.email || email.trim().toLowerCase() || "";

      const wenzeUser = await syncWenzeUser(
        supaUserId,
        resolvedEmail,
        roleNorm,
        waDigits
      );

      pousserNotificationAuth(
        payload?.isNewUser ? "AUTH_INSCRIPTION_OK" : "AUTH_CONNEXION_OK",
        roleNorm,
        cle9(wenzeUser?.ownerWhatsapp || waDigits)
      );

      try {
        const ab: any = verifierAbonnement();
        if (ab?.isCache) {
          setInfoMsg(
            `Offre gratuite expirée (${FREE_DAYS} jours) : compte masqué (is_visible = false). Redirection vers l'abonnement...`
          );
          redirectTimerRef.current = setTimeout(() => {
            router.push(
              "/abonnement?reason=cache&wa=" +
                encodeURIComponent(wenzeUser?.ownerWhatsapp || waDigits)
            );
          }, 900);
          return;
        }
      } catch {}

      if (payload?.isNewUser || !isLogin) {
        setInfoMsg(
          `Bienvenue sur Wenze Wenze ! Compte validé • ${MAX_FREE_IMAGES} images max / ${FREE_DAYS} jours puis is_visible = false • 0 % commission.`
        );
      } else {
        setInfoMsg("Bienvenue sur Wenze Wenze ! Connexion validée.");
      }

      redirectTimerRef.current = setTimeout(() => {
        router.push("/");
      }, 800);
    } catch (e: any) {
      pousserNotificationAuth(
        "AUTH_ECHEC",
        isLogin ? "connexion" : "inscription",
        waDigits,
        e?.message || ""
      );
      setErreur(e?.message || "Erreur lors de la vérification du code.");
    } finally {
      setLoading(false);
    }
  };

  const bgCouleur = design.couleurFond || "#FFFBF0";
  const couleurBtn = design.couleurBouton || "#000000";
  const rayonCarte = design.rayonCarte || "16px";

  return (
    <div
      style={{ background: bgCouleur }}
      className="min-h-screen flex items-center justify-center p-4"
    >
      <div
        style={{ borderRadius: rayonCarte }}
        className="w-full max-w-md bg-white shadow-xl border border-gray-200 p-6"
      >
        <div className="text-center mb-6">
          <h1 className="text-2xl font-black">
            {cfgPublique?.title || "WENZE WENZE"}
            <span className="text-[#FF6B00]">.</span>
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Kinshasa &amp; 26 provinces RDC • 0 % commission • Taux {tauxActif}{" "}
            CDF/$ • Max {PLAFOND_ACTIVES} annonces actives
            {latenceMs !== null ? ` • ${latenceMs} ms` : ""}
          </p>
          <div
            style={{ background: bgCouleur }}
            className="mt-2 text-[11px] border p-2.5 rounded-xl text-gray-700"
          >
            Freemium :{" "}
            <b>
              {MAX_FREE_IMAGES} images max / {FREE_DAYS} jours
            </b>{" "}
            puis masquage (<b>is_visible = false</b>) • Tarif minimum{" "}
            <b>{usd(1)}</b> ({toCDFString(1)})
          </div>
        </div>

        <div className="flex bg-gray-100 rounded-full p-1 mb-6">
          <button
            type="button"
            onClick={() => {
              setIsLogin(true);
              setEtapeOtp("DEMANDE");
              setShowDgPin(false);
              setErreur("");
            }}
            className={`flex-1 py-2 rounded-full text-sm font-bold ${
              isLogin ? "bg-white shadow" : "text-gray-600"
            }`}
          >
            Connexion
          </button>
          <button
            type="button"
            onClick={() => {
              setIsLogin(false);
              setEtapeOtp("DEMANDE");
              setShowDgPin(false);
              setErreur("");
            }}
            className={`flex-1 py-2 rounded-full text-sm font-bold ${
              !isLogin ? "bg-white shadow" : "text-gray-600"
            }`}
          >
            Inscription
          </button>
        </div>

        {etapeOtp === "DEMANDE" ? (
          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-bold text-gray-600">
                Numéro WhatsApp RDC *
              </label>
              <div className="flex items-center border rounded-xl overflow-hidden mt-1 focus-within:ring-2 focus-within:ring-black">
                <span className="bg-gray-100 px-3 py-3 text-sm font-black text-gray-700 border-r">
                  +243
                </span>
                <input
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="81 000 0000 ou 0825000000"
                  type="tel"
                  className="w-full px-3 py-3 text-sm outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-gray-600">
                Gmail (réception du code OTP à 6 chiffres)
              </label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ex. : nom@gmail.com"
                type="email"
                onKeyDown={(e) => e.key === "Enter" && void handleSendOtp()}
                className="w-full mt-1 border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-black outline-none"
              />
            </div>

            {erreur ? (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold p-3 rounded-xl"
              >
                {erreur}
              </div>
            ) : null}

            {infoMsg ? (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold p-3 rounded-xl">
                {infoMsg}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => void handleSendOtp()}
              disabled={loading || cooldown > 0}
              style={{ background: couleurBtn }}
              className="w-full text-white rounded-xl py-3 text-sm font-bold disabled:opacity-50"
            >
              {loading
                ? "Envoi du code..."
                : cooldown > 0
                ? `Patientez ${cooldown}s`
                : isLogin
                ? "Recevoir mon code par Gmail"
                : "Créer mon compte & recevoir le code"}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="bg-gray-50 border rounded-xl p-3 text-center">
              <p className="text-xs text-gray-600">
                Code à 6 chiffres envoyé sur :
              </p>
              <p className="text-sm font-black text-black mt-0.5">
                {maskedEmail || email}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEtapeOtp("DEMANDE");
                  setCodeOtp("");
                  setErreur("");
                }}
                className="text-[11px] underline text-gray-500 mt-1"
              >
                Modifier le numéro ou l&apos;e-mail
              </button>
            </div>

            <input
              value={codeOtp}
              onChange={(e) =>
                setCodeOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="000000"
              inputMode="numeric"
              maxLength={6}
              onKeyDown={(e) => e.key === "Enter" && void handleVerifyOtp()}
              className="w-full border-2 border-black rounded-xl px-4 py-3 text-center text-xl font-black tracking-[0.4em] outline-none"
            />

            {showDgPin ? (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                <p className="text-xs font-bold text-red-700 mb-2">
                  Vérification isolée Bureau DG (PIN requis)
                </p>
                <input
                  value={dgPinInput}
                  onChange={(e) => setDgPinInput(e.target.value)}
                  type="password"
                  placeholder="Code PIN Bureau DG"
                  className="w-full border rounded-xl px-4 py-2 text-sm bg-white"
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

            {infoMsg ? (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold p-3 rounded-xl">
                {infoMsg}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => void handleVerifyOtp()}
              disabled={loading}
              style={{ background: couleurBtn }}
              className="w-full text-white rounded-xl py-3 text-sm font-bold disabled:opacity-50"
            >
              {loading
                ? "Vérification..."
                : showDgPin
                ? "Valider PIN & ouvrir Bureau DG"
                : "Valider le code"}
            </button>

            <div className="text-center pt-1">
              {cooldown > 0 ? (
                <p className="text-xs text-gray-500">
                  Renvoyer le code dans{" "}
                  <b>00:{String(cooldown).padStart(2, "0")}</b>
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSendOtp()}
                  disabled={loading}
                  className="text-xs font-bold underline text-black"
                >
                  Renvoyer le code
                </button>
              )}
            </div>
          </div>
        )}

        {userRole ? (
          <p className="text-[11px] text-center text-gray-600 mt-3">
            Compte : <b>{userRole}</b> • 0 % commission
          </p>
        ) : null}

        <div className="mt-4 text-center space-y-1">
          <Link
            href="/profil/identifiants"
            className="block text-[11px] font-bold underline text-gray-700"
          >
            Numéro WhatsApp perdu ou lier un Gmail
          </Link>
          <Link
            href="/inscription"
            className="block text-[11px] font-bold underline text-[#6C3CE0]"
          >
            Inscription complète (Acheteur, Vente en détail, Grossiste,
            Prestataire)
          </Link>
        </div>

        <div className="mt-4 text-[10px] text-gray-400 text-center leading-relaxed">
          Wenze Wenze • 0 % commission • Max {PLAFOND_ACTIVES} annonces actives
          • Comptes : Acheteur, Vente en détail, Grossiste et autres,
          Prestataire de service.
        </div>
      </div>
    </div>
  );
}
