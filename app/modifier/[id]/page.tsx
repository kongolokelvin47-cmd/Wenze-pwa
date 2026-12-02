"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CATEGORIES_WENZE,
  getCategorieById,
  normalizeCategorie,
  normalizeTypeCompte,
  type TypeCompteWenze,
} from "@/lib/categories";
import { lireSession, cle9 } from "@/lib/connexion";
import {
  FREEMIUM,
  MAX_ANNONCES_ACTIVES,
  getTauxCDFActif,
  chargerConfigTarifsDepuisSupabase,
  usd,
  toCDFString,
  verifierAbonnement,
  libererPlace,
} from "@/lib/paiement";
import {
  supabase,
  syncPublicationVersSupabase,
  notifierFluxDG,
  hydraterDepuisSupabase,
} from "@/lib/supabase";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));
const MAX_FREE_IMAGES = Math.min(3, Number(FREEMIUM?.maxImages || 3));
const FREE_DAYS = Number(FREEMIUM?.dureeJours || 30);

function estProprietaireStrict(ann: any, session: any): boolean {
  if (!session || !ann) return false;
  const roleSession = String(session?.role || "").toLowerCase();
  if (
    session?.roleAdmin === "dg" ||
    roleSession === "dg" ||
    session?.dgSessionActive
  ) {
    return true;
  }
  const curWa = cle9(
    session?.ownerWhatsapp || session?.whatsapp || session?.telephone || ""
  );
  const annWa = cle9(
    ann?.ownerWhatsapp || ann?.whatsapp || ann?.userId || ""
  );
  if (curWa && annWa && curWa === annWa) return true;
  if (
    session?.id &&
    ann?.userId &&
    String(session.id) === String(ann.userId)
  ) {
    return true;
  }
  if (
    session?.ownerId &&
    ann?.ownerId &&
    String(session.ownerId) === String(ann.ownerId)
  ) {
    return true;
  }
  return false;
}

function estAnnonceExpireeFreemium(ann: any): boolean {
  if (!ann) return false;
  if (ann.isFreemium || ann.plan === "GRATUIT" || ann.palier === "GRATUIT") {
    const baseTime = new Date(
      ann.createdAt || ann.created_at || ann.updatedAt || 0
    ).getTime();
    if (baseTime > 0) {
      const ageJours = (Date.now() - baseTime) / (1000 * 60 * 60 * 24);
      const maxJours = Number(ann.dureeJours || FREE_DAYS || 30);
      if (ageJours > maxJours) return true;
    }
  }
  return false;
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
      rayonCarte: pub?.rayonCarte || theme?.radius || "20px",
    };
  } catch {
    return {};
  }
}

function getOwnerKeyFromUser(userObj: any): string {
  if (!userObj) return "";
  const wa = String(
    userObj.ownerWhatsapp ||
      userObj.whatsapp ||
      userObj.phone_e164 ||
      userObj.telephone ||
      ""
  )
    .replace(/[^0-9]/g, "")
    .replace(/^0+/, "");
  const id = String(userObj.id || userObj.uid || userObj.email || "")
    .trim()
    .toLowerCase();
  return wa || id || "";
}

function pousserNotificationModification(
  action: "ANNONCE_MODIFIEE" | "ANNONCE_SUPPRIMEE",
  annonceId: string,
  userObj: any,
  typeCompte: TypeCompteWenze,
  detail?: string
) {
  try {
    if (typeof window === "undefined") return;
    const acteurWa = cle9(
      userObj?.ownerWhatsapp || userObj?.whatsapp || userObj?.telephone || ""
    );
    const owner = getOwnerKeyFromUser(userObj);
    const msg =
      action === "ANNONCE_MODIFIEE"
        ? `Annonce modifiée (#${annonceId})${detail ? ` : ${detail}` : ""}`
        : `Annonce supprimée (#${annonceId})${detail ? ` : ${detail}` : ""}`;

    if (owner) {
      const key = `wenze_notifications_perso_${owner}`;
      const raw = localStorage.getItem(key);
      const prev = raw ? JSON.parse(raw) : [];
      const arr = Array.isArray(prev) ? prev : [];
      const entry = {
        id: `notif_mod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ownerKey: owner,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        titre: "Annonces WENZE",
        role: typeCompte,
        type: "annonce",
        message: msg,
        lu: false,
      };
      localStorage.setItem(key, JSON.stringify([entry, ...arr].slice(0, 60)));

      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre: "Annonces WENZE",
            message: msg,
            lu: false,
          })
          .then(() => {});
      }
    }

    notifierFluxDG("publication", msg, {
      annonceId,
      whatsapp: acteurWa,
      typeCompte,
    });
    window.dispatchEvent(new Event("wenze-notifications-update"));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function ModifierPage() {
  const params = useParams();
  const router = useRouter();
  const id = String((params?.id as string) || "");

  const [loading, setLoading] = useState(true);
  const [annonce, setAnnonce] = useState<any>(null);
  const [user, setUser] = useState<any>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    titre: "",
    prix: "",
    description: "",
    categorieId: "commerces-services",
    activiteId: "",
  });
  const [saving, setSaving] = useState(false);
  const [abInfo, setAbInfo] = useState<any>(null);
  const [design, setDesign] = useState<any>(() => readDesignPerso());
  const [tauxActif, setTauxActif] = useState<number>(() =>
    Number(getTauxCDFActif() || 2300)
  );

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
    };
  }, []);

  useEffect(() => {
    try {
      const session: any = lireSession();
      if (!session) {
        setUser(null);
        setError("Connexion requise pour modifier cette annonce.");
        setLoading(false);
        return;
      }

      const typeCompte: TypeCompteWenze = normalizeTypeCompte(
        session?.typeCompte ||
          session?.type_compte ||
          session?.role ||
          (session?.estGrossiste
            ? "grossiste"
            : session?.estPrestataire
            ? "prestataire"
            : session?.estVendeur
            ? "detail"
            : "acheteur")
      );
      const sessionNorm = { ...session, typeCompte };
      setUser(sessionNorm);

      let ab: any = null;
      try {
        ab = verifierAbonnement();
        setAbInfo(ab);
      } catch {}

      const rawList =
        typeof window !== "undefined"
          ? localStorage.getItem("wenze_annonces_list")
          : null;
      const list = rawList ? JSON.parse(rawList) : [];
      const arr = Array.isArray(list) ? list : [];
      const found = arr.find(
        (a: any) => String(a?.id || a?.annonceId || "") === id
      );

      if (!found) {
        setError(`Annonce #${id} introuvable.`);
        setLoading(false);
        return;
      }

      if (!estProprietaireStrict(found, sessionNorm)) {
        setError(
          "Accès refusé : seul le propriétaire de l'annonce (ownerWhatsapp) peut la modifier ou la supprimer."
        );
        setLoading(false);
        return;
      }

      const expireFreemium = estAnnonceExpireeFreemium(found);
      if ((ab?.isCache || expireFreemium) && !sessionNorm?.dgSessionActive) {
        setError(
          `Offre gratuite expirée (${FREE_DAYS} jours) : annonce masquée (is_visible = false). Renouvelez votre formule pour réactiver.`
        );
      }

      setAnnonce(found);
      setForm({
        titre: found.titre || found.title || "",
        prix: String(found.prixUSD ?? found.prix ?? found.price ?? ""),
        description: found.description || "",
        categorieId: normalizeCategorie(
          found.categorieId || found.categorie || "commerces-services"
        ),
        activiteId: found.activiteId || "",
      });
    } catch (e: any) {
      setError(e?.message || "Erreur lors du chargement de l'annonce.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  const typeCompteActuel: TypeCompteWenze = normalizeTypeCompte(
    user?.typeCompte || user?.type_compte || user?.role || "detail"
  );

  const handleSave = async () => {
    if (!annonce || !user || saving) return;
    setError("");

    const titrePropre = form.titre.trim();
    if (!titrePropre || !form.prix) {
      setError("Le titre et le prix en USD sont obligatoires.");
      return;
    }

    const prixNum = Number(form.prix);
    if (isNaN(prixNum) || prixNum < 0) {
      setError("Veuillez saisir un prix valide en USD.");
      return;
    }

    setSaving(true);
    try {
      const rawList =
        typeof window !== "undefined"
          ? localStorage.getItem("wenze_annonces_list")
          : null;
      const list = rawList ? JSON.parse(rawList) : [];
      const arr = Array.isArray(list) ? list : [];
      const idx = arr.findIndex(
        (a: any) => String(a?.id || a?.annonceId || "") === id
      );
      if (idx === -1) throw new Error("Annonce introuvable.");
      if (!estProprietaireStrict(arr[idx], user)) {
        throw new Error("Accès refusé : propriétaire non vérifié.");
      }

      const expireFreemium = estAnnonceExpireeFreemium(arr[idx]);
      const imagesExistantes = Array.isArray(arr[idx].images)
        ? arr[idx].images.slice(0, MAX_FREE_IMAGES)
        : arr[idx].photo
        ? [arr[idx].photo]
        : [];

      const updatedAnnonce = {
        ...arr[idx],
        titre: titrePropre,
        title: titrePropre,
        prix: prixNum,
        prixUSD: prixNum,
        description: form.description.trim(),
        categorieId: normalizeCategorie(form.categorieId),
        activiteId: form.activiteId,
        typeCompte: normalizeTypeCompte(
          arr[idx].typeCompte || typeCompteActuel
        ),
        images: imagesExistantes,
        is_visible: expireFreemium ? false : arr[idx].is_visible !== false,
        updatedAt: new Date().toISOString(),
      };

      arr[idx] = updatedAnnonce;

      if (typeof window !== "undefined") {
        localStorage.setItem("wenze_annonces_list", JSON.stringify(arr));
      }

      void syncPublicationVersSupabase(updatedAnnonce);
      pousserNotificationModification(
        "ANNONCE_MODIFIEE",
        String(id),
        user,
        typeCompteActuel,
        `${titrePropre} (${usd(prixNum)})`
      );

      router.push(`/produit/${encodeURIComponent(id)}?updated=1`);
    } catch (e: any) {
      setError(e?.message || "Erreur lors de la sauvegarde.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!annonce || !user || saving) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Supprimer définitivement "${
          annonce?.titre || "cette annonce"
        }" ? Cela libère 1 place (max ${PLAFOND_ACTIVES} annonces actives).`
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      const rawList =
        typeof window !== "undefined"
          ? localStorage.getItem("wenze_annonces_list")
          : null;
      const list = rawList ? JSON.parse(rawList) : [];
      const arr = Array.isArray(list) ? list : [];
      const idx = arr.findIndex(
        (a: any) => String(a?.id || a?.annonceId || "") === id
      );
      if (idx === -1) throw new Error("Annonce introuvable.");
      if (!estProprietaireStrict(arr[idx], user)) {
        throw new Error("Accès refusé : propriétaire non vérifié.");
      }

      arr.splice(idx, 1);
      if (typeof window !== "undefined") {
        localStorage.setItem("wenze_annonces_list", JSON.stringify(arr));
      }

      if (supabase?.from) {
        void supabase
          .from("annonces")
          .delete()
          .eq("id", String(id))
          .then(() => {});
      }

      try {
        libererPlace(user);
      } catch {}

      pousserNotificationModification(
        "ANNONCE_SUPPRIMEE",
        String(id),
        user,
        typeCompteActuel,
        annonce?.titre || ""
      );

      router.push("/boutiques?deleted=1&liberation=1");
    } catch (e: any) {
      setError(e?.message || "Erreur lors de la suppression.");
    } finally {
      setSaving(false);
    }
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
        <p className="text-[11px] text-gray-400 mt-3">
          Chargement de l&apos;édition • Taux {tauxActif} CDF/$ • 0 %
          commission
        </p>
      </div>
    );
  }

  const prixApercu = Number(form.prix) || 0;
  const categoriesModifiables = CATEGORIES_WENZE.filter(
    (c: any) => c.id !== "client" && c.id !== "acheteur"
  );

  return (
    <div
      style={{ background: bgCouleur }}
      className="max-w-[430px] mx-auto min-h-screen pb-24"
    >
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b">
        <div className="flex items-center gap-3">
          <Link
            href={
              annonce ? `/produit/${encodeURIComponent(id)}` : "/boutiques"
            }
            className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
          >
            ←
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="font-black text-[16px] truncate">
              Modifier l&apos;annonce
            </h1>
            <p className="text-[10px] text-gray-500 truncate">
              Réf. {id.slice(0, 10)} • 0 % commission • Taux {tauxActif} CDF/$
            </p>
          </div>
          <span
            className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${
              abInfo?.isPaye
                ? "bg-emerald-100 text-emerald-700"
                : "bg-orange-100 text-orange-700"
            }`}
          >
            {abInfo?.palierId || "FREEMIUM"}
          </span>
        </div>

        <div className="mt-3 bg-black text-white rounded-xl p-2.5 text-[10px] leading-relaxed">
          <b>0 % commission</b> • Freemium :{" "}
          <b>
            {MAX_FREE_IMAGES} images max / {FREE_DAYS} jours
          </b>{" "}
          puis <b>is_visible = false</b> • Max <b>{PLAFOND_ACTIVES}</b>{" "}
          annonces actives.
        </div>
      </header>

      <div className="p-4">
        {error ? (
          <div
            role="alert"
            className="bg-red-50 border-2 border-red-200 text-red-700 text-[11px] font-bold p-3 rounded-xl mb-4"
          >
            {error}
          </div>
        ) : null}

        {!annonce ? (
          <div
            style={{ borderRadius: rayonCarte }}
            className="bg-white border-2 border-dashed p-8 text-center"
          >
            <p className="text-4xl">🔒</p>
            <p className="font-black mt-2">{error || "Accès non autorisé"}</p>
            <Link
              href="/boutiques"
              style={{ background: couleurBtn }}
              className="mt-4 inline-block text-white px-6 py-3 rounded-full font-bold text-[12px]"
            >
              Retour aux boutiques
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              style={{ borderRadius: rayonCarte }}
              className="bg-white border p-4 flex gap-3"
            >
              <div className="w-20 h-20 bg-gray-100 rounded-xl overflow-hidden flex items-center justify-center shrink-0">
                {annonce.images?.[0] || annonce.photo ? (
                  <img
                    src={annonce.images?.[0] || annonce.photo}
                    alt={annonce.titre || "Annonce"}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-2xl">
                    {(
                      getCategorieById(
                        normalizeCategorie(annonce.categorieId)
                      ) as any
                    )?.icon || "📦"}
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-black text-[12px] truncate">
                  {annonce.titre}
                </p>
                <p className="text-[11px] font-bold mt-0.5">
                  {usd(Number(annonce.prixUSD ?? annonce.prix ?? 0))} /{" "}
                  {toCDFString(Number(annonce.prixUSD ?? annonce.prix ?? 0))}
                </p>
                <p className="text-[9px] text-gray-400 mt-1">
                  Statut visibilité :{" "}
                  {estAnnonceExpireeFreemium(annonce) ||
                  annonce.is_visible === false
                    ? "is_visible = false"
                    : "is_visible = true"}
                </p>
              </div>
            </div>

            <div
              style={{ borderRadius: rayonCarte }}
              className="bg-white border p-4 space-y-3"
            >
              <div>
                <label className="text-[11px] font-bold" htmlFor="mod-titre">
                  Titre *
                </label>
                <input
                  id="mod-titre"
                  value={form.titre}
                  onChange={(e) => setForm({ ...form, titre: e.target.value })}
                  placeholder="Ex. : Sac de riz 25 kg"
                  className="w-full mt-1 border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-black outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold" htmlFor="mod-prix">
                    Prix USD *
                  </label>
                  <input
                    id="mod-prix"
                    value={form.prix}
                    onChange={(e) => setForm({ ...form, prix: e.target.value })}
                    type="number"
                    min="0"
                    step="any"
                    placeholder="25"
                    className="w-full mt-1 border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-black outline-none"
                  />
                  <p className="text-[9px] text-gray-500 mt-1">
                    {usd(prixApercu)} / {toCDFString(prixApercu)}
                  </p>
                </div>

                <div>
                  <label className="text-[11px] font-bold" htmlFor="mod-cat">
                    Catégorie
                  </label>
                  <select
                    id="mod-cat"
                    value={form.categorieId}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        categorieId: e.target.value,
                        activiteId: "",
                      })
                    }
                    className="w-full mt-1 border rounded-xl px-3 py-3 text-sm bg-white"
                  >
                    {categoriesModifiables.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.icon} {c.titreCourt || c.titre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold" htmlFor="mod-act">
                  Activité (facultatif)
                </label>
                <select
                  id="mod-act"
                  value={form.activiteId}
                  onChange={(e) =>
                    setForm({ ...form, activiteId: e.target.value })
                  }
                  className="w-full mt-1 border rounded-xl px-3 py-3 text-sm bg-white"
                >
                  <option value="">-- Aucune --</option>
                  {categoriesModifiables.flatMap((c: any) =>
                    (c.activites || []).map((a: any) => (
                      <option key={a.id} value={a.id}>
                        {c.icon} {a.titre}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold" htmlFor="mod-desc">
                  Description
                </label>
                <textarea
                  id="mod-desc"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  rows={4}
                  placeholder="Détails de l'article à Kinshasa ou dans votre province..."
                  className="w-full mt-1 border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-black outline-none resize-none"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saving}
                  style={{ background: couleurBtn }}
                  className="flex-1 text-white rounded-full py-3.5 text-sm font-black disabled:opacity-50"
                >
                  {saving ? "Enregistrement..." : "💾 Enregistrer"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={saving}
                  className="px-6 bg-red-50 border border-red-200 text-red-700 rounded-full py-3.5 text-sm font-bold disabled:opacity-50"
                >
                  🗑️ Supprimer
                </button>
              </div>

              <p className="text-[9px] text-gray-400 text-center">
                Suppression = libération immédiate d&apos;une place • Max{" "}
                {PLAFOND_ACTIVES} annonces actives • 0 % commission
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
