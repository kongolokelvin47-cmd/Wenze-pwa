"use client";

import { useState, useEffect, useRef, Suspense, useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getCategorieById, normalizeCategorie } from "@/lib/categories";
import {
  FREEMIUM,
  TAUX_CDF,
  toCDF,
  toCDFString,
  verifierAbonnement,
  consommerPlace,
  libererPlace,
} from "@/lib/paiement";
import { lireSession } from "@/lib/connexion";
import { MAX_ACTIVES, MAX_PHOTOS, cleanWa, getUser, readList } from "./helpers";
import { StatusBanners, TicketPicker, PhotoPicker } from "./Sections";
import ProductForm from "./ProductForm";

export const dynamic = "force-dynamic";

const PLAFOND_ANNONCES = Math.min(50, Number(MAX_ACTIVES || 50));

const PROVINCES_RDC = [
  "Kinshasa",
  "Kongo-Central",
  "Kwango",
  "Kwilu",
  "Mai-Ndombe",
  "Kasaï",
  "Kasaï-Central",
  "Kasaï-Oriental",
  "Lomami",
  "Sankuru",
  "Maniema",
  "Sud-Kivu",
  "Nord-Kivu",
  "Ituri",
  "Haut-Uele",
  "Bas-Uele",
  "Tshopo",
  "Mongala",
  "Nord-Ubangi",
  "Sud-Ubangi",
  "Équateur",
  "Tshuapa",
  "Tanganyika",
  "Haut-Lomami",
  "Lualaba",
  "Haut-Katanga",
] as const;

const COMMUNES_KINSHASA = [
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
] as const;

function resolveCurrentUser() {
  const session: any = lireSession();
  const local: any = getUser();
  if (!session && !local) return null;
  return { ...(local || {}), ...(session || {}) };
}

function getOwnerKeyFromUser(u: any): string {
  if (!u) return "";
  const wa = cleanWa(u.ownerWhatsapp || u.whatsapp || u.phone_e164);
  const id = String(u.id || u.uid || u.email || "").trim();
  return wa || id || "";
}

function logActivitePublication(
  type: "navigation" | "panier" | "annonce" | "contact" | "compte",
  message: string,
  role?: string,
  userObj?: any
) {
  try {
    if (typeof window === "undefined") return;
    const u = userObj || resolveCurrentUser();
    const owner = getOwnerKeyFromUser(u);
    if (!owner) return;
    const key = `wenze_journal_personnel_${owner}`;
    const prev = readList(key);
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ownerKey: owner,
      ts: Date.now(),
      date: new Date().toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
      role: role || "vendeur",
      type,
      message,
    };
    const next = [entry, ...prev].slice(0, 60);
    localStorage.setItem(key, JSON.stringify(next));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

function notifierClientsNouvellePublication(annonce: any) {
  try {
    if (typeof window === "undefined") return;
    const prev = readList("wenze_notifications_list");
    const notif = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      read: false,
      type: annonce.venteFlash ? "vente_flash" : "nouvelle_publication",
      titre: annonce.venteFlash
        ? `⚡ Vente Flash : ${annonce.titre}`
        : `🆕 Nouveau sur WENZE : ${annonce.titre}`,
      message: `${annonce.titre} • ${annonce.prix}$ / ${annonce.prixCDFString} (${
        annonce.province
      }${annonce.commune ? ` - ${annonce.commune}` : ""})`,
      annonceId: annonce.id,
      categorieId: annonce.categorieId,
      province: annonce.province,
      commune: annonce.commune,
    };
    localStorage.setItem(
      "wenze_notifications_list",
      JSON.stringify([notif, ...prev].slice(0, 100))
    );
    window.dispatchEvent(new Event("wenze-notif"));
  } catch {}
}

function pousserVersDgPrive(
  categorie: "compte" | "publication" | "boutique" | "paiement" | "moderation",
  resume: string,
  meta: Record<string, any> = {}
) {
  try {
    if (typeof window === "undefined") return;
    const prev = readList("wenze_dg_controle");
    const entry = {
      id: `dg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      date: new Date().toISOString(),
      categorie,
      resume,
      ...meta,
    };
    localStorage.setItem(
      "wenze_dg_controle",
      JSON.stringify([entry, ...prev].slice(0, 150))
    );
    window.dispatchEvent(new Event("wenze-dg-update"));
  } catch {}
}

function PublierContent() {
  const router = useRouter();
  const sp = useSearchParams();
  const editId = sp.get("edit");
  const catFromUrl = normalizeCategorie(sp.get("cat") || "");
  const ticketFromUrl = sp.get("ticket") || "";
  const grosFromUrl = sp.get("gros") === "1";

  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [user, setUser] = useState<any>(null);
  const [ab, setAb] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: string } | null>(null);
  const [showSuccess, setShowSuccess] = useState<any>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string>(ticketFromUrl);
  const [isEditMode, setIsEditMode] = useState(false);
  const [original, setOriginal] = useState<any>(null);
  const [bloqueRole, setBloqueRole] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  const [form, setForm] = useState<any>({
    titre: "",
    description: "",
    prix: "",
    categorieId: "commerces-services",
    activiteId: "",
    province: "Kinshasa",
    commune: "",
    quartier: "",
    avenue: "",
    ville: "Kinshasa",
    stock: "1",
    livraison: "Retrait / Livraison Kinshasa",
    typeAnnonce: grosFromUrl ? "gros" : "detail",
    prixGros: "",
    minimumCommande: "10",
    uniteGros: "Carton",
    venteFlash: false,
    remise: "0",
  });

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const u = resolveCurrentUser();
    if (!u) {
      router.push("/connexion?next=/publier");
      return;
    }

    const vraiRole = String(
      u.role || u.typeCompte || (u.estVendeur ? "vendeur" : "client")
    ).toLowerCase();
    const waU = cleanWa(u.ownerWhatsapp || u.whatsapp || u.id);

    if (vraiRole === "client") {
      setBloqueRole("client");
      setUser({ ...u, role: "client" });
      setLoading(false);
      return;
    }
    if (vraiRole === "prestataire") {
      setBloqueRole("prestataire");
      setUser({ ...u, role: "prestataire" });
      setLoading(false);
      return;
    }

    try {
      const check: any = verifierAbonnement();
      setAb(check);
      const avecPlace = (check?.ticketsActifs || []).find(
        (t: any) => Number(t.imagesUsed || 0) < Number(t.imagesMax || 0)
      );
      if (avecPlace) {
        setSelectedTicketId((prev: string) => prev || avecPlace.ticketId);
      }
    } catch {}

    let old: any = null;
    if (editId) {
      try {
        old =
          readList("wenze_annonces_list").find(
            (x: any) => String(x.id) === String(editId)
          ) || null;
        if (!old) {
          setToast({ msg: "Annonce introuvable", type: "error" });
          setLoading(false);
          redirectTimerRef.current = setTimeout(
            () => router.push("/boutiques"),
            1500
          );
          return;
        }
        const waA = cleanWa(old.ownerWhatsapp || old.whatsapp || old.userId);
        if (waU !== waA && u.id !== old.userId) {
          setToast({
            msg: "⛔ Cette annonce ne vous appartient pas",
            type: "error",
          });
          setLoading(false);
          redirectTimerRef.current = setTimeout(() => router.push("/"), 2000);
          return;
        }
        setForm({
          titre: old.titre || "",
          description: old.description || "",
          prix: String(old.prixUSD || old.prix || ""),
          categorieId: normalizeCategorie(
            old.categorieId || "commerces-services"
          ),
          activiteId: old.activiteId || "",
          province: old.province || "Kinshasa",
          commune: old.commune || "",
          quartier: old.quartier || "",
          avenue: old.avenue || "",
          ville: old.ville || old.province || "Kinshasa",
          stock: String(old.stock || 1),
          livraison: old.livraison || "Retrait / Livraison Kinshasa",
          typeAnnonce: old.typeAnnonce || "detail",
          prixGros: old.prixGros ? String(old.prixGros) : "",
          minimumCommande: String(old.minimumCommande || 10),
          uniteGros: old.uniteGros || "Carton",
          venteFlash: Boolean(old.venteFlash || old.flashSale || old.isFlash),
          remise: String(old.remise || 0),
        });
        if (typeof old.lat === "number" && typeof old.lng === "number") {
          setCoords({ lat: old.lat, lng: old.lng });
        }
        setPhotos(
          old.images?.length
            ? old.images.slice(0, MAX_PHOTOS)
            : old.photo
            ? [old.photo]
            : []
        );
        setOriginal(old);
        if (old.ticketId) setSelectedTicketId(old.ticketId);
        setIsEditMode(true);
      } catch {}
    }

    const fixedCat = normalizeCategorie(
      catFromUrl || u.categorieId || "commerces-services"
    );
    const catObj: any = getCategorieById(fixedCat);
    const firstAct = catObj?.activites?.[0]?.id || "";
    const provInit = u.province || "Kinshasa";

    setUser({
      ownerWhatsapp: u.ownerWhatsapp || u.whatsapp || "",
      whatsapp: u.whatsapp || "",
      id: u.id || "",
      nom: u.nom || "",
      nomEtablissement: u.nomEtablissement || u.nom || "",
      province: provInit,
      commune: u.commune || "",
      quartier: u.quartier || "",
      avenue: u.avenue || "",
      categorieId: fixedCat,
      role: vraiRole,
      roleAdmin: u.roleAdmin || "",
    });

    if (!old) {
      setForm((f: any) => ({
        ...f,
        categorieId: fixedCat,
        activiteId: u.activiteId || firstAct,
        province: provInit,
        commune: u.commune || f.commune,
        quartier: u.quartier || f.quartier,
        avenue: u.avenue || f.avenue,
        ville: provInit,
      }));
    }
    setLoading(false);
  }, [router, editId, catFromUrl]);

  const currentCat: any = useMemo(
    () => getCategorieById(form.categorieId) || {},
    [form.categorieId]
  );
  const activites: any[] = currentCat.activites || [];
  const prixNum = Number(form.prix || 0);
  const prixGrosNum = Number(form.prixGros || 0);
  const selectedTicket: any = useMemo(
    () =>
      (ab?.ticketsActifs || []).find(
        (t: any) => t.ticketId === selectedTicketId
      ),
    [ab, selectedTicketId]
  );

  const estGrossiste = user?.role === "grossiste";
  const estGros = form.typeAnnonce === "gros";

  function notify(msg: string, type: string = "success") {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }

  function setField(key: string, value: any) {
    setForm((f: any) => ({ ...f, [key]: value }));
  }

  function capturerPositionGPS() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      notify("GPS indisponible sur cet appareil", "error");
      return;
    }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setGeoLoading(false);
        logActivitePublication(
          "navigation",
          "Position GPS associée à la publication d'annonce",
          user?.role,
          user
        );
        notify("📍 Position GPS enregistrée pour l'annonce");
      },
      () => {
        setGeoLoading(false);
        notify("Autorisez la position GPS dans votre navigateur", "error");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function handlePublish() {
    if (!ab) {
      notify("Vérification de l'abonnement en cours...", "error");
      return;
    }
    if (!isEditMode) {
      if (ab.isCache) {
        router.push("/abonnement?msg=cache");
        return;
      }
      if (!ab.peutPublier) {
        notify(
          ab.isFreemium
            ? `Limite gratuite atteinte (${FREEMIUM.maxImages} images / ${FREEMIUM.dureeJours || 30}j) — ticket 5$ (${toCDFString(5)})`
            : "Plus de places libres : achetez un nouveau ticket",
          "error"
        );
        return;
      }
      if (ab.isPaye && !selectedTicketId) {
        notify("Choisissez le ticket sur lequel publier", "error");
        return;
      }
    }

    if (form.titre.trim().length < 3) {
      notify("Titre : 3 caractères minimum", "error");
      return;
    }
    if (!(prixNum > 0)) {
      notify("Prix en $ requis", "error");
      return;
    }

    if (estGros) {
      if (
        !estGrossiste &&
        user?.role !== "dg" &&
        user?.roleAdmin !== "dg"
      ) {
        notify("🔒 Le gros est réservé aux Grossistes", "error");
        return;
      }
      if (!(prixGrosNum > 0)) {
        notify("Prix gros requis (en $ / carton)", "error");
        return;
      }
      if (Number(form.minimumCommande || 0) < 1) {
        notify("Minimum de commande requis (ex: 10)", "error");
        return;
      }
      if (!form.uniteGros) {
        notify("Unité gros requise (Carton / Sac...)", "error");
        return;
      }
    }

    if (!photos.length) {
      notify("Ajoutez au moins 1 photo", "error");
      return;
    }
    if (!user) {
      router.push("/connexion");
      return;
    }

    const wa = cleanWa(user.ownerWhatsapp || user.whatsapp);
    let list = readList("wenze_annonces_list");
    if (isEditMode) {
      list = list.filter((x: any) => String(x.id) !== String(editId));
    } else {
      const nbActives = list.filter(
        (a: any) =>
          cleanWa(a.ownerWhatsapp || a.whatsapp) === wa &&
          a.is_visible !== false &&
          a.statut !== "masque"
      ).length;
      if (nbActives >= PLAFOND_ANNONCES) {
        notify(
          `Maximum ${PLAFOND_ANNONCES} annonces actives : archivez ou supprimez-en une pour publier`,
          "error"
        );
        return;
      }
    }

    const id =
      isEditMode && editId
        ? editId
        : "WENZE-" +
          Date.now() +
          "-" +
          Math.random().toString(36).slice(2, 6).toUpperCase();
    let placeConsommee = false;
    setSaving(true);

    try {
      if (!isEditMode && selectedTicketId) {
        if (!consommerPlace(selectedTicketId, id)) {
          notify("Ticket plein ou expiré : choisissez un autre ticket", "error");
          setSaving(false);
          return;
        }
        placeConsommee = true;
      }

      const activiteObj: any = activites.find(
        (x: any) => x.id === form.activiteId
      );
      const createdAtFinal =
        original?.createdAt || original?.created_at || new Date().toISOString();
      const expireAtFinal =
        selectedTicket?.expireAt ||
        ab.expireAt ||
        original?.expireAt ||
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const catId = normalizeCategorie(form.categorieId);
      const provinceFinal = form.province || user.province || "Kinshasa";
      const communeFinal = form.commune || user.commune || "Kinshasa";
      const quartierFinal = (form.quartier || "").trim();
      const avenueFinal = (form.avenue || "").trim();
      const estVenteFlash = Boolean(form.venteFlash);

      const ticketFields = isEditMode
        ? {}
        : {
            ticketId: selectedTicketId || null,
            palierId: selectedTicket?.palierId || ab.palierId || null,
            freemium: !!ab.isFreemium,
            expireAt: expireAtFinal,
          };

      const annonce = {
        ...(original || {}),
        id,
        titre: form.titre.trim(),
        description: form.description.trim(),
        prix: prixNum,
        prixUSD: prixNum,
        prixCDF: toCDF(prixNum),
        prixCDFString: toCDFString(prixNum),
        commissionPct: 0,
        categorieId: catId,
        categorie: catId,
        activiteId: form.activiteId,
        activite: activiteObj?.label || activiteObj?.titre || form.activiteId,
        photo: photos[0],
        images: photos.slice(0, MAX_PHOTOS),
        ownerWhatsapp: wa,
        whatsapp: wa,
        ownerName: user.nomEtablissement || user.nom || "WENZE",
        userId: user.id || wa,
        province: provinceFinal,
        commune: communeFinal,
        quartier: quartierFinal,
        avenue: avenueFinal,
        ville: form.ville || provinceFinal,
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        stock: Number(form.stock || 1),
        livraison: form.livraison,
        taux: TAUX_CDF,
        created_at: createdAtFinal,
        createdAt: createdAtFinal,
        expireAt: expireAtFinal,
        statut: "actif",
        is_public: true,
        is_visible: true,
        venteFlash: estVenteFlash,
        flashSale: estVenteFlash,
        remise: estVenteFlash ? Number(form.remise || 10) : 0,
        typeAnnonce: estGros ? "gros" : "detail",
        roleVendeur: user.role,
        ...(estGros
          ? {
              prixGros: prixGrosNum,
              prixGrosUSD: prixGrosNum,
              prixGrosCDF: toCDF(prixGrosNum),
              minimumCommande: Number(form.minimumCommande || 10),
              uniteGros: form.uniteGros || "Carton",
            }
          : {
              prixGros: null,
              prixGrosUSD: null,
              prixGrosCDF: null,
              minimumCommande: null,
              uniteGros: null,
            }),
        ...(isEditMode ? { updatedAt: new Date().toISOString() } : {}),
        ...ticketFields,
      };

      list.unshift(annonce);
      localStorage.setItem(
        "wenze_annonces_list",
        JSON.stringify(list.slice(0, 200))
      );

      logActivitePublication(
        "annonce",
        isEditMode
          ? `Annonce modifiée : "${annonce.titre}" (${provinceFinal} • ${communeFinal})`
          : `Annonce publiée : "${annonce.titre}" (${prixNum}$ • ${provinceFinal} • ${communeFinal})`,
        user?.role,
        user
      );

      if (!isEditMode) {
        notifierClientsNouvellePublication(annonce);
      }

      pousserVersDgPrive(
        "publication",
        isEditMode
          ? `Mise à jour annonce publique "${annonce.titre}" (${prixNum}$)`
          : `Nouvelle publication publique "${annonce.titre}" (${prixNum}$ / ${toCDFString(
              prixNum
            )})${estVenteFlash ? " [VENTE FLASH]" : ""}`,
        {
          annonceId: id,
          vendeurWa: wa,
          boutique: annonce.ownerName,
          province: provinceFinal,
          commune: communeFinal,
          venteFlash: estVenteFlash,
          is_public: true,
          is_visible: true,
        }
      );

      let ticketLabel = "";
      if (!isEditMode) {
        ticketLabel = selectedTicket
          ? `🎫 ${selectedTicket.palierId} ${Number(selectedTicket.imagesUsed || 0) + 1}/${selectedTicket.imagesMax} places`
          : `🆓 Gratuit ${Number(ab.count || 0) + 1}/${FREEMIUM.maxImages}`;
      }

      setShowSuccess({
        titre: annonce.titre,
        prix: `${prixNum}$ / ${toCDFString(prixNum)}`,
        ticketLabel,
      });
      setSaving(false);

      redirectTimerRef.current = setTimeout(
        () => router.push("/produit/" + id),
        1800
      );
    } catch {
      if (placeConsommee) {
        try {
          libererPlace(id);
        } catch {}
      }
      notify(
        "Stockage plein : réduisez les photos ou supprimez d'anciennes annonces",
        "error"
      );
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6">
        <div className="h-24 bg-white border rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (bloqueRole === "client") {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6 flex flex-col justify-center text-center">
        <p className="text-5xl">🛍️</p>
        <h1 className="font-black text-[18px] mt-4">Tu es encore Client</h1>
        <p className="text-[12px] text-gray-600 mt-2">
          Pour publier une annonce, ouvre d&apos;abord ta boutique. 0 % de
          commission sur tes ventes.
        </p>
        <Link
          href="/ouvrir-boutique"
          className="bg-black text-white py-3.5 rounded-full font-black text-[13px] mt-6 block"
        >
          Ouvrir ma boutique →
        </Link>
        <Link
          href="/"
          className="border py-3.5 rounded-full font-bold text-[12px] mt-2 block"
        >
          Retour à l&apos;accueil
        </Link>
      </div>
    );
  }

  if (bloqueRole === "prestataire") {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6 flex flex-col justify-center text-center">
        <p className="text-5xl">🔧</p>
        <h1 className="font-black text-[18px] mt-4">Tu es Prestataire</h1>
        <p className="text-[12px] text-gray-600 mt-2">
          Tu ne publies pas des produits, tu publies des services.
        </p>
        <Link
          href="/publier-service"
          className="bg-black text-white py-3.5 rounded-full font-black text-[13px] mt-6 block"
        >
          Publier un service →
        </Link>
        <Link
          href="/"
          className="border py-3.5 rounded-full font-bold text-[12px] mt-2 block"
        >
          Retour à l&apos;accueil
        </Link>
      </div>
    );
  }

  const isCache = !!ab?.isCache;
  const needsTicket = !isEditMode && !!ab?.isPaye;
  const blocked = !isEditMode && (!ab || isCache || !ab.peutPublier);
  const photosDisabled = blocked || (needsTicket && !selectedTicketId);
  const headerStatus = !ab
    ? "..."
    : isCache
    ? "🔒 Compte caché"
    : ab.isPaye
    ? `${ab.ticketsActifs?.length || 0} ticket(s) - ${ab.placesRestantes || 0} places libres`
    : `🆓 Gratuit ${ab.count || 0}/${FREEMIUM.maxImages}`;

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-28">
      {showSuccess ? (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-[360px] w-full p-6 text-center border-2 border-black shadow-2xl">
            <div className="w-16 h-16 bg-green-500 rounded-full flex items-center justify-center mx-auto text-white text-3xl">
              ✓
            </div>
            <h2 className="font-black text-[18px] mt-4">
              {isEditMode ? "Modification enregistrée !" : "Annonce publiée !"}
            </h2>
            <div className="bg-[#FFFBF0] border-2 rounded-2xl p-4 mt-4 text-left">
              <p className="font-black text-[13px]">{showSuccess.titre}</p>
              <p className="text-[12px] font-black text-orange-600 mt-1">
                {showSuccess.prix}
              </p>
              {estGros && prixGrosNum > 0 ? (
                <p className="text-[11px] font-bold text-orange-700 mt-1">
                  Gros : {prixGrosNum}$ / {toCDFString(prixGrosNum)} par{" "}
                  {form.uniteGros} (min {form.minimumCommande})
                </p>
              ) : null}
              {showSuccess.ticketLabel ? (
                <p className="text-[10px] mt-2 bg-black text-white inline-block px-2.5 py-1 rounded-full">
                  {showSuccess.ticketLabel}
                </p>
              ) : null}
            </div>
            <p className="text-[10px] text-gray-500 mt-3">
              Redirection vers l&apos;annonce...
            </p>
          </div>
        </div>
      ) : null}

      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
        <Link
          href={isEditMode ? "/produit/" + editId : "/"}
          className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
        >
          ←
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-black text-[13px] truncate">
            {isEditMode
              ? "Modifier l'annonce"
              : estGros
              ? "Publier un produit gros"
              : "Publier une annonce"}
          </h1>
          <p className="text-[9px] text-gray-500 truncate">
            {headerStatus} • Taux {TAUX_CDF} • 0 % comm
          </p>
        </div>
        <span
          className={
            "text-[10px] px-2.5 py-1 rounded-full font-black text-white " +
            (estGrossiste
              ? "bg-orange-500"
              : isCache
              ? "bg-red-600"
              : ab?.isPaye
              ? "bg-black"
              : "bg-orange-500")
          }
        >
          {estGrossiste ? "🏭 GROSSISTE" : ab?.badge || "..."}
        </span>
      </header>

      <div className="p-4 space-y-4">
        {toast ? (
          <div
            className={
              "p-3.5 rounded-xl text-[11px] font-bold border-2 " +
              (toast.type === "error"
                ? "bg-red-50 text-red-700 border-red-300"
                : "bg-green-50 text-green-800 border-green-300")
            }
          >
            {toast.msg}
          </div>
        ) : null}

        {estGrossiste ? (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4">
            <p className="font-black text-[12px]">🏭 Mode Grossiste</p>
            <p className="text-[11px] text-gray-600 mt-1">
              Tu peux publier en Détail OU en Gros. Choisis ci-dessous. Ton prix
              détail est visible par tout le monde. Ton prix gros est visible
              seulement par les Grossistes + DG.
            </p>
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                onClick={() => setField("typeAnnonce", "detail")}
                className={
                  "flex-1 py-2.5 rounded-full font-black text-[11px] border-2 " +
                  (!estGros
                    ? "bg-black text-white border-black"
                    : "bg-white")
                }
              >
                🛍️ Détail
              </button>
              <button
                type="button"
                onClick={() => setField("typeAnnonce", "gros")}
                className={
                  "flex-1 py-2.5 rounded-full font-black text-[11px] border-2 " +
                  (estGros
                    ? "bg-orange-500 text-white border-orange-500"
                    : "bg-white")
                }
              >
                🏭 Gros
              </button>
            </div>
          </div>
        ) : null}

        <StatusBanners ab={ab} isEditMode={isEditMode} />
        {needsTicket ? (
          <TicketPicker
            tickets={ab?.ticketsActifs || []}
            selectedId={selectedTicketId}
            onSelect={setSelectedTicketId}
          />
        ) : null}
        <PhotoPicker
          photos={photos}
          setPhotos={setPhotos}
          disabled={photosDisabled}
          notify={notify}
        />

        <ProductForm
          form={form}
          setField={setField}
          setForm={setForm}
          prixNum={prixNum}
          activites={activites}
        />

        {/* Visibilité publique + Vente Flash */}
        <div className="bg-white border rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-black text-[13px]">⚡ Vente Flash & Visibilité</p>
              <p className="text-[10px] text-gray-500">
                Publication publique immédiate + notification aux clients.
              </p>
            </div>
            <label className="flex items-center gap-2 text-[11px] font-black">
              <input
                type="checkbox"
                checked={Boolean(form.venteFlash)}
                onChange={(e) => setField("venteFlash", e.target.checked)}
                className="h-4 w-4 accent-[#FF6B00]"
              />
              Vente Flash
            </label>
          </div>
          {form.venteFlash && (
            <div>
              <label className="text-[10px] font-bold text-gray-600">
                Remise promotionnelle (%)
              </label>
              <input
                type="number"
                min="1"
                max="90"
                value={form.remise}
                onChange={(e) => setField("remise", e.target.value)}
                className="w-full border-2 rounded-xl px-3 py-2 text-[12px] mt-1"
              />
            </div>
          )}
        </div>

        {/* Localisation RDC : 26 provinces, 24 communes Kinshasa, quartier, avenue + GPS */}
        <div className="bg-white border rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-black text-[13px]">📍 Localisation (RDC)</p>
            <button
              type="button"
              onClick={capturerPositionGPS}
              disabled={geoLoading}
              className="rounded-full bg-black text-white px-3 py-1 text-[10px] font-black"
            >
              {geoLoading
                ? "GPS..."
                : coords
                ? "✓ GPS actif"
                : "📍 Ma position GPS"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold text-gray-600">
                Province (26)
              </label>
              <select
                value={form.province}
                onChange={(e) => {
                  const prov = e.target.value;
                  setForm((f: any) => ({
                    ...f,
                    province: prov,
                    ville: prov,
                    commune:
                      prov === "Kinshasa"
                        ? COMMUNES_KINSHASA.includes(f.commune as any)
                          ? f.commune
                          : "Gombe"
                        : f.commune || prov,
                  }));
                }}
                className="w-full border-2 rounded-xl px-2.5 py-2 text-[12px] mt-1 bg-white"
              >
                {PROVINCES_RDC.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold text-gray-600">
                Commune
              </label>
              {form.province === "Kinshasa" ? (
                <select
                  value={form.commune}
                  onChange={(e) => setField("commune", e.target.value)}
                  className="w-full border-2 rounded-xl px-2.5 py-2 text-[12px] mt-1 bg-white"
                >
                  <option value="">Choisir commune...</option>
                  {COMMUNES_KINSHASA.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={form.commune}
                  onChange={(e) => setField("commune", e.target.value)}
                  placeholder="Ville / Commune / Territoire"
                  className="w-full border-2 rounded-xl px-2.5 py-2 text-[12px] mt-1"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold text-gray-600">
                Quartier
              </label>
              <input
                type="text"
                value={form.quartier}
                onChange={(e) => setField("quartier", e.target.value)}
                placeholder="Ex : Matonge"
                className="w-full border-2 rounded-xl px-2.5 py-2 text-[12px] mt-1"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-600">
                Avenue
              </label>
              <input
                type="text"
                value={form.avenue}
                onChange={(e) => setField("avenue", e.target.value)}
                placeholder="Ex : Victoire"
                className="w-full border-2 rounded-xl px-2.5 py-2 text-[12px] mt-1"
              />
            </div>
          </div>
        </div>

        {estGros ? (
          <div className="bg-white border-2 border-orange-300 rounded-2xl p-4 space-y-3">
            <p className="font-black text-[13px]">🏭 Prix Gros</p>
            <div>
              <label className="text-[11px] font-bold">
                Prix gros (en $ / {form.uniteGros}) *
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={form.prixGros}
                onChange={(e) => setField("prixGros", e.target.value)}
                placeholder="Ex: 45"
                className="w-full border-2 rounded-xl px-3 py-2.5 text-[13px] mt-1"
              />
              {prixGrosNum > 0 ? (
                <p className="text-[10px] text-gray-500 mt-1">
                  = {prixGrosNum}$ / {form.uniteGros} ={" "}
                  {toCDFString(prixGrosNum)}
                </p>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold">Minimum *</label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={form.minimumCommande}
                  onChange={(e) => setField("minimumCommande", e.target.value)}
                  placeholder="10"
                  className="w-full border-2 rounded-xl px-3 py-2.5 text-[13px] mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold">Unité *</label>
                <select
                  value={form.uniteGros}
                  onChange={(e) => setField("uniteGros", e.target.value)}
                  className="w-full border-2 rounded-xl px-3 py-2.5 text-[13px] mt-1 bg-white"
                >
                  <option value="Carton">Carton</option>
                  <option value="Sac">Sac</option>
                  <option value="Paquet">Paquet</option>
                  <option value="Pièce">Pièce</option>
                  <option value="Balle">Balle</option>
                </select>
              </div>
            </div>
            <p className="text-[10px] text-orange-700">
              Exemple : Prix détail 6$ / pièce. Prix gros 45$ / carton de 10.
              Le Client voit 6$, le Grossiste voit 45$.
            </p>
          </div>
        ) : null}
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t p-3">
        <div className="max-w-[430px] mx-auto">
          <button
            type="button"
            onClick={handlePublish}
            disabled={saving || !!showSuccess || blocked}
            className="w-full bg-black text-white py-3.5 rounded-full font-black text-[13px] disabled:opacity-50"
          >
            {saving
              ? "Enregistrement..."
              : isEditMode
              ? "Enregistrer les modifications"
              : estGros
              ? "Publier le produit gros"
              : "Publier l'annonce"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PublierPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6">
          <div className="h-24 bg-white border rounded-2xl animate-pulse" />
        </div>
      }
    >
      <PublierContent />
    </Suspense>
  );
}
