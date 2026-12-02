"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { cleanWa, getUser, readList } from "@/app/publier/helpers";
import * as zonesLib from "@/lib/zones";
import {
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  usd,
} from "@/lib/paiement";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";
import {
  supabase,
  syncPublicationVersSupabase,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";

export const dynamic = "force-dynamic";

const COMMUNES_FALLBACK: string[] = Array.isArray(
  (zonesLib as any).COMMUNES_KINSHASA
)
  ? (zonesLib as any).COMMUNES_KINSHASA
  : [];

const PROVINCES_RDC: string[] = Array.isArray((zonesLib as any).PROVINCES_RDC)
  ? (zonesLib as any).PROVINCES_RDC
  : [];

const METIERS = [
  { id: "plomberie", label: "🔧 Plombier", prixUSD: "8" },
  { id: "electricite", label: "⚡ Électricien", prixUSD: "8" },
  { id: "coiffure", label: "💇 Coiffeur / Coiffeuse", prixUSD: "5" },
  { id: "menage", label: "🧹 Ménage / Repassage", prixUSD: "5" },
  { id: "maconnerie", label: "🧱 Maçon", prixUSD: "10" },
  { id: "peinture", label: "🎨 Peintre", prixUSD: "8" },
  { id: "menuiserie", label: "🪚 Menuisier", prixUSD: "10" },
  { id: "mecanique", label: "🔩 Mécanicien", prixUSD: "8" },
  { id: "livraison", label: "🛵 Livreur", prixUSD: "3" },
  { id: "autre", label: "✨ Autre service", prixUSD: "" },
];

function sanitizeDecimal(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length <= 2) return cleaned;
  return `${parts[0]}.${parts.slice(1).join("")}`;
}

function getOwnerKey(userObj: any): string {
  if (!userObj) return "";
  const wa = cleanWa(
    userObj.ownerWhatsapp ||
      userObj.whatsapp ||
      userObj.phone_e164 ||
      userObj.telephone
  );
  const id = String(userObj.id || userObj.uid || userObj.email || "")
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

function pousserNotificationService(
  action: "SERVICE_CREE" | "SERVICE_MODIFIE",
  serviceId: string,
  wa: string,
  userObj: any,
  titreService?: string
) {
  try {
    if (typeof window === "undefined") return;
    const msg =
      action === "SERVICE_CREE"
        ? `Service publié : "${titreService || serviceId}"`
        : `Service modifié : "${titreService || serviceId}"`;

    const owner = getOwnerKey(userObj || { whatsapp: wa });
    if (owner) {
      const key = `wenze_notifications_perso_${owner}`;
      const prev = readList(key);
      const last = prev[0];
      if (
        !last ||
        last.message !== msg ||
        Date.now() - Number(last.ts || 0) >= 4000
      ) {
        const entry = {
          id: `notif_srv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ownerKey: owner,
          ts: Date.now(),
          date: new Date().toLocaleString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }),
          titre: "Service Prestataire WENZE",
          role: "prestataire",
          type: "service",
          message: msg,
          lu: false,
        };
        localStorage.setItem(key, JSON.stringify([entry, ...prev].slice(0, 60)));

        if (supabase?.from) {
          void supabase
            .from("notifications_perso")
            .insert({
              owner_key: owner,
              titre: "Service Prestataire WENZE",
              message: msg,
              lu: false,
            })
            .then(() => {});
        }
      }
    }

    notifierFluxDG("publication", msg, {
      serviceId,
      prestataireWa: wa,
      typeCompte: "prestataire",
      is_public: true,
      is_visible: true,
    });

    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

function PublierServiceContent() {
  const router = useRouter();
  const sp = useSearchParams();
  const editId = sp.get("edit");

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");
  const [bloque, setBloque] = useState<string | null>(null);
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2300)
  );
  const [form, setForm] = useState<any>({
    metier: "",
    titre: "",
    description: "",
    prixPrestation: "",
    zone: "",
    province: "Kinshasa",
    commune: "",
    quartier: "",
    avenue: "",
    ville: "Kinshasa",
    dispo: "Disponible aujourd'hui",
  });

  useEffect(() => {
    const syncConfig = () => {
      setDesign(readDesignPerso());
      setTauxActif(Number(getTauxCDFActif() || 2300));
    };
    syncConfig();

    void (async () => {
      try {
        await hydraterDepuisSupabase();
        if (supabase) await chargerConfigTarifsDepuisSupabase(supabase);
        syncConfig();
      } catch {}
    })();

    window.addEventListener("wenze-design-update", syncConfig);
    window.addEventListener("wenze-tarifs-update", syncConfig);
    window.addEventListener("storage", syncConfig);

    return () => {
      window.removeEventListener("wenze-design-update", syncConfig);
      window.removeEventListener("wenze-tarifs-update", syncConfig);
      window.removeEventListener("storage", syncConfig);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  const notifier = (msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = setTimeout(() => setToast(""), 3000);
  };

  useEffect(() => {
    const u: any = getUser();
    if (!u) {
      router.push("/connexion?next=/publier-service");
      return;
    }

    const typeCompte: TypeCompteWenze = normalizeTypeCompte(
      u.typeCompte ||
        u.type_compte ||
        u.role ||
        (u.estGrossiste
          ? "grossiste"
          : u.estPrestataire
          ? "prestataire"
          : u.estVendeur
          ? "detail"
          : "acheteur")
    );
    const roleRaw = String(u.role || "").toLowerCase();
    const roleAdmin = String(u.roleAdmin || "").toLowerCase();

    if (
      roleAdmin === "dg" ||
      roleAdmin === "ambassadeur" ||
      roleAdmin === "superviseur" ||
      roleRaw === "dg" ||
      roleRaw === "ambassadeur" ||
      roleRaw === "superviseur"
    ) {
      setBloque("interdit");
      setUser({ ...u, typeCompte, role: roleRaw || "dg" });
      setLoading(false);
      return;
    }

    if (typeCompte === "acheteur") {
      setBloque("acheteur");
      setUser({ ...u, typeCompte: "acheteur", role: "client" });
      setLoading(false);
      return;
    }

    if (typeCompte === "detail" || typeCompte === "grossiste") {
      setBloque("vendeur");
      setUser({
        ...u,
        typeCompte,
        role: typeCompte === "detail" ? "vendeur" : "grossiste",
      });
      setLoading(false);
      return;
    }

    setUser({ ...u, typeCompte: "prestataire", role: "prestataire" });

    if (editId) {
      const old = readList("wenze_services_list").find(
        (x: any) => String(x.id) === String(editId)
      );
      if (old) {
        let prixCorrige = Number(old.prixUSD ?? old.prixPrestation ?? 0);
        if (prixCorrige >= tauxActif * 1000) {
          prixCorrige = Number((prixCorrige / tauxActif).toFixed(2));
        }
        setForm({
          metier: old.metier || old.activiteId || "",
          titre: old.titre || "",
          description: old.description || "",
          prixPrestation: prixCorrige > 0 ? String(prixCorrige) : "",
          zone: old.zone || "",
          province: old.province || u.province || "Kinshasa",
          commune: old.commune || u.commune || "",
          quartier: old.quartier || u.quartier || "",
          avenue: old.avenue || u.avenue || "",
          ville: old.ville || old.province || "Kinshasa",
          dispo: old.dispo || "Disponible aujourd'hui",
        });
      }
    } else {
      setForm((f: any) => ({
        ...f,
        province: u.province || f.province || "Kinshasa",
        commune: u.commune || f.commune,
        quartier: u.quartier || f.quartier || "",
        avenue: u.avenue || f.avenue || "",
        zone: u.commune || u.zone || f.zone,
        ville: u.province || u.ville || f.ville || "Kinshasa",
      }));
    }

    setLoading(false);
  }, [router, editId, tauxActif]);

  const setField = (k: string, v: string) =>
    setForm((f: any) => ({ ...f, [k]: v }));

  const choisirMetier = (m: any) => {
    setForm((f: any) => ({
      ...f,
      metier: m.id,
      titre: f.titre || m.label.replace(/^[^\s]+\s/, ""),
      prixPrestation: f.prixPrestation || m.prixUSD || "",
    }));
  };

  const publier = () => {
    if (saving || !user) return;
    if (!form.metier) {
      return notifier("Choisissez votre service / métier");
    }
    if (form.titre.trim().length < 3) {
      return notifier("Titre : 3 caractères minimum");
    }
    if (!form.zone && !form.commune && !form.province) {
      return notifier("Zone d'intervention requise");
    }

    const wa = cleanWa(user.ownerWhatsapp || user.whatsapp || user.telephone);
    let list = readList("wenze_services_list");
    if (editId) {
      list = list.filter((x: any) => String(x.id) !== String(editId));
    }

    const id =
      editId ||
      "SRV-" +
        Date.now() +
        "-" +
        Math.random().toString(36).slice(2, 6).toUpperCase();
    const metierObj = METIERS.find((m) => m.id === form.metier);

    const prixUsdNum = Number(form.prixPrestation || 0);
    const aUnPrix = prixUsdNum > 0;
    const cdfStr = aUnPrix ? toCDFString(prixUsdNum) : "Prix à discuter";
    const usdStr = aUnPrix ? usd(prixUsdNum) : "Prix à discuter";

    const provinceVal = form.province || form.ville || "Kinshasa";
    const communeVal = form.commune || form.zone || provinceVal;
    const quartierVal = (form.quartier || "").trim();
    const avenueVal = (form.avenue || "").trim();

    const service = {
      id,
      type: "service",
      metier: form.metier,
      activiteId: form.metier,
      activite: metierObj?.label || form.metier,
      titre: form.titre.trim(),
      description: form.description.trim(),
      prixUSD: aUnPrix ? prixUsdNum : null,
      prixPrestation: aUnPrix ? prixUsdNum : null,
      prix: aUnPrix ? prixUsdNum : null,
      prixCDFString: cdfStr,
      prixAffiche: aUnPrix ? `${usdStr} / ${cdfStr}` : "Prix à discuter",
      prixADiscuter: !aUnPrix,
      tauxCDF: tauxActif,
      commissionPct: 0,
      zone: form.zone || communeVal,
      province: provinceVal,
      commune: communeVal,
      quartier: quartierVal,
      avenue: avenueVal,
      ville: provinceVal,
      dispo: form.dispo,
      ownerWhatsapp: wa,
      whatsapp: wa,
      ownerName: user.nomEtablissement || user.nom || "WENZE",
      userId: user.id || wa,
      typeCompte: "prestataire",
      roleVendeur: "prestataire",
      createdAt: new Date().toISOString(),
      created_at: new Date().toISOString(),
      statut: "actif",
      is_public: true,
      is_visible: true,
    };

    list.unshift(service);
    localStorage.setItem(
      "wenze_services_list",
      JSON.stringify(list.slice(0, 200))
    );

    void syncPublicationVersSupabase(service);
    pousserNotificationService(
      editId ? "SERVICE_MODIFIE" : "SERVICE_CREE",
      id,
      wa,
      user,
      service.titre
    );

    setSaving(true);
    if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    redirectTimerRef.current = setTimeout(() => router.push("/profil"), 1200);
  };

  const bgCouleur = design.couleurFond || "#FFFBF0";
  const couleurBtn = design.couleurBouton || "#000000";
  const rayonCarte = design.rayonCarte || "16px";

  if (loading) {
    return (
      <div
        style={{ background: bgCouleur }}
        className="max-w-[430px] mx-auto min-h-screen p-6"
      >
        <div className="h-24 bg-white border rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (bloque === "interdit") {
    return (
      <div
        style={{ background: bgCouleur }}
        className="max-w-[430px] mx-auto min-h-screen p-6 flex flex-col justify-center text-center"
      >
        <p className="text-4xl">🔒</p>
        <h1 className="font-black text-[18px] mt-4">Accès non autorisé</h1>
        <p className="text-[12px] text-gray-600 mt-2">
          Cet espace est réservé aux comptes Prestataire de service.
        </p>
        <Link
          href="/"
          style={{ background: couleurBtn }}
          className="text-white py-3.5 rounded-full font-black text-[13px] mt-6 block"
        >
          Retour à l&apos;accueil
        </Link>
      </div>
    );
  }

  if (bloque === "acheteur") {
    return (
      <div
        style={{ background: bgCouleur }}
        className="max-w-[430px] mx-auto min-h-screen p-6 flex flex-col justify-center text-center"
      >
        <p className="text-5xl">🔧</p>
        <h1 className="font-black text-[18px] mt-4">
          Votre compte est Acheteur
        </h1>
        <p className="text-[12px] text-gray-600 mt-2">
          Pour proposer un service, passez sur un compte Prestataire de service
          (0 % commission).
        </p>
        <Link
          href="/devenir-prestataire"
          style={{ background: couleurBtn }}
          className="text-white py-3.5 rounded-full font-black text-[13px] mt-6 block"
        >
          Devenir Prestataire de service →
        </Link>
        <Link
          href="/"
          className="border py-3.5 rounded-full font-bold text-[12px] mt-2 block"
        >
          Retour
        </Link>
      </div>
    );
  }

  if (bloque === "vendeur") {
    return (
      <div
        style={{ background: bgCouleur }}
        className="max-w-[430px] mx-auto min-h-screen p-6 flex flex-col justify-center text-center"
      >
        <p className="text-5xl">🛍️</p>
        <h1 className="font-black text-[18px] mt-4">
          Compte Vente en détail / Grossiste
        </h1>
        <p className="text-[12px] text-gray-600 mt-2">
          Cet espace est réservé aux Prestataires de service. Pour publier des
          produits, utilisez la publication produit.
        </p>
        <Link
          href="/publier"
          style={{ background: couleurBtn }}
          className="text-white py-3.5 rounded-full font-black text-[13px] mt-6 block"
        >
          Publier un produit →
        </Link>
      </div>
    );
  }

  const prixNum = Number(form.prixPrestation || 0);
  const prixAffiche = prixNum > 0;
  const communesDisponibles: string[] =
    typeof (zonesLib as any).getCommunesPourProvince === "function"
      ? (zonesLib as any).getCommunesPourProvince(form.province) ||
        COMMUNES_FALLBACK
      : COMMUNES_FALLBACK;

  return (
    <div
      style={{ background: bgCouleur }}
      className="max-w-[430px] mx-auto min-h-screen pb-28"
    >
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
        <Link
          href="/profil"
          className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
        >
          ←
        </Link>
        <div className="flex-1">
          <h1 className="font-black text-[13px]">
            {editId ? "Modifier mon service" : "Publier un service"}
          </h1>
          <p className="text-[9px] text-gray-500">
            RDC • 0 % commission • Taux {tauxActif} CDF/$
          </p>
        </div>
        <span className="text-[10px] px-2.5 py-1 rounded-full font-black text-white bg-purple-600">
          🔧 PRESTATAIRE
        </span>
      </header>

      <div className="p-4 space-y-4">
        {toast ? (
          <div className="bg-red-50 text-red-700 border-2 border-red-300 p-3.5 rounded-xl text-[11px] font-bold">
            {toast}
          </div>
        ) : null}

        <div
          style={{ borderRadius: rayonCarte }}
          className="bg-purple-50 border border-purple-200 p-4"
        >
          <p className="font-black text-[12px]">🔧 Comment ça marche ?</p>
          <p className="text-[11px] text-gray-600 mt-1">
            1. Vous publiez votre service → 2. Un Acheteur dans votre zone
            demande un devis → 3. Vous répondez sur WhatsApp → 4. Vous êtes
            payé après le service (0 % commission).
          </p>
        </div>

        <div
          style={{ borderRadius: rayonCarte }}
          className="bg-white border p-4 space-y-3"
        >
          <p className="font-black text-[13px]">Votre métier / service *</p>
          <div className="flex flex-wrap gap-1.5">
            {METIERS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => choisirMetier(m)}
                className={
                  "text-[11px] px-3 py-2 rounded-full font-bold border " +
                  (form.metier === m.id
                    ? "bg-purple-600 text-white border-purple-600"
                    : "bg-[#FFFBF0]")
                }
              >
                {m.label}
              </button>
            ))}
          </div>

          <div>
            <label className="text-[10px] font-bold">
              Titre de votre service *
            </label>
            <input
              value={form.titre}
              onChange={(e) => setField("titre", e.target.value)}
              placeholder="Ex : Plomberie rapide à domicile"
              className="w-full border rounded-xl p-3.5 text-[13px] mt-1 outline-none focus:ring-2 focus:ring-black"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold">Description</label>
            <textarea
              value={form.description}
              onChange={(e) => setField("description", e.target.value)}
              placeholder="Ex : Réparation fuites, robinets, installations... Expérience en RDC."
              rows={3}
              className="w-full border rounded-xl p-3.5 text-[13px] mt-1 outline-none resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold">
                À partir de (USD) - facultatif
              </label>
              <input
                value={form.prixPrestation}
                onChange={(e) =>
                  setField("prixPrestation", sanitizeDecimal(e.target.value))
                }
                placeholder="Vide = à discuter"
                inputMode="decimal"
                className="w-full border rounded-xl p-3.5 text-[13px] mt-1 font-black"
              />
              {prixAffiche ? (
                <p className="text-[10px] text-gray-500 mt-1">
                  {usd(prixNum)} / {toCDFString(prixNum)}
                </p>
              ) : (
                <p className="text-[10px] text-purple-600 font-bold mt-1">
                  💬 Sera affiché : Prix à discuter
                </p>
              )}
              <button
                type="button"
                onClick={() => setField("prixPrestation", "")}
                className="text-[10px] text-gray-500 underline mt-1"
              >
                Effacer le prix
              </button>
            </div>
            <div>
              <label className="text-[10px] font-bold">Disponibilité</label>
              <select
                value={form.dispo}
                onChange={(e) => setField("dispo", e.target.value)}
                className="w-full border rounded-xl p-3.5 text-[13px] mt-1 bg-white"
              >
                <option>Disponible aujourd&apos;hui</option>
                <option>Disponible cette semaine</option>
                <option>Sur rendez-vous</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold">Province / Ville</label>
              {PROVINCES_RDC.length > 0 ? (
                <select
                  value={form.province}
                  onChange={(e) => {
                    setField("province", e.target.value);
                    setField("ville", e.target.value);
                  }}
                  className="w-full border rounded-xl p-3.5 text-[13px] mt-1 bg-white"
                >
                  {PROVINCES_RDC.map((p: string) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={form.province}
                  onChange={(e) => {
                    setField("province", e.target.value);
                    setField("ville", e.target.value);
                  }}
                  placeholder="Ex : Kinshasa, Lubumbashi"
                  className="w-full border rounded-xl p-3.5 text-[13px] mt-1"
                />
              )}
            </div>

            <div>
              <label className="text-[10px] font-bold">Commune *</label>
              {communesDisponibles.length > 0 ? (
                <select
                  value={form.commune}
                  onChange={(e) => {
                    setField("commune", e.target.value);
                    if (!form.zone) setField("zone", e.target.value);
                  }}
                  className="w-full border rounded-xl p-3.5 text-[13px] mt-1 bg-white"
                >
                  <option value="">Choisir...</option>
                  {communesDisponibles.map((c: string) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={form.commune}
                  onChange={(e) => {
                    setField("commune", e.target.value);
                    if (!form.zone) setField("zone", e.target.value);
                  }}
                  placeholder="Ex : Gombe, Kenya"
                  className="w-full border rounded-xl p-3.5 text-[13px] mt-1"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold">Quartier</label>
              <input
                value={form.quartier}
                onChange={(e) => setField("quartier", e.target.value)}
                placeholder="Ex : Fonctions, Tshangu"
                className="w-full border rounded-xl p-3.5 text-[13px] mt-1"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold">Avenue</label>
              <input
                value={form.avenue}
                onChange={(e) => setField("avenue", e.target.value)}
                placeholder="Ex : Kasavubu"
                className="w-full border rounded-xl p-3.5 text-[13px] mt-1"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold">
              Zone d&apos;intervention *
            </label>
            <input
              value={form.zone}
              onChange={(e) => setField("zone", e.target.value)}
              placeholder="Ex : Lemba, Matete ou Gombe"
              className="w-full border rounded-xl p-3.5 text-[13px] mt-1"
            />
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t p-3">
        <div className="max-w-[430px] mx-auto">
          <button
            type="button"
            onClick={publier}
            disabled={saving}
            style={{ background: couleurBtn }}
            className="w-full text-white py-3.5 rounded-full font-black text-[13px] disabled:opacity-50"
          >
            {saving
              ? "Enregistrement..."
              : editId
              ? "Enregistrer"
              : "Publier mon service"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PublierServicePage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6">
          <div className="h-24 bg-white border rounded-2xl animate-pulse" />
        </div>
      }
    >
      <PublierServiceContent />
    </Suspense>
  );
}
