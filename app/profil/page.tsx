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
  verifierAbonnement,
  libererPlace,
  MAX_ANNONCES_ACTIVES,
} from "@/lib/paiement";
import { supabase, TABLES, syncCompteVersSupabase } from "@/lib/supabase";
import {
  normalizeTypeCompte,
  getTypeCompteMeta,
  type TypeCompteWenze,
} from "@/lib/categories";
import { EditForm, CartesEtat, InvitationsCard } from "./profil-parts";

export const dynamic = "force-dynamic";

const PLAFOND_ACTIVES = Math.min(50, Number(MAX_ANNONCES_ACTIVES || 50));

function isSafeMedia(src: any): boolean {
  if (typeof src !== "string" || !src) return false;
  if (src.startsWith("data:video")) return false;
  if (src.startsWith("data:") && src.length > 200000) return false;
  return true;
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
  const [edition, setEdition] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const afficher = useCallback((m: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(m);
    toastTimerRef.current = setTimeout(() => setToast(""), 2500);
  }, []);

  const chargerTout = useCallback((sessionCourante?: any) => {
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
        .slice(0, PLAFOND_ACTIVES)
    );
    setDemandes(
      lireListe("wenze_demandes_list")
        .filter(
          (d: any) =>
            k && cle9(d.prestataireWa || d.prestataireWhatsapp) === k
        )
        .sort((a: any, b: any) => temps(b) - temps(a))
        .slice(0, 30)
    );
    setMesServices(
      lireListe("wenze_services_list")
        .filter(
          (sv: any) =>
            k && cle9(sv.ownerWhatsapp || sv.whatsapp || sv.userId) === k
        )
        .sort((a: any, b: any) => temps(b) - temps(a))
        .slice(0, 30)
    );
    setPanierCount(lireListe("wenze_panier").length);
    return s;
  }, []);

  useEffect(() => {
    const s = chargerTout();
    if (!s) {
      router.replace("/connexion?raison=action&next=%2Fprofil");
    }
  }, [chargerTout, router]);

  const changerPhoto = async (e: any) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const data = await compresserImage(f, 320);
      const r: any = majCompte({ photo: data, avatar: data });
      if (r?.ok) {
        setCompte(r.compte);
        void syncCompteVersSupabase(r.compte);
        afficher("Photo mise à jour");
      } else {
        afficher(r?.erreur || "Photo non enregistrée");
      }
    } catch (err: any) {
      afficher(err?.message || "Photo illisible");
    }
  };

  const supprimer = async (id: string) => {
    if (!window.confirm("Supprimer cette annonce ?")) return;
    try {
      const reste = lireListe("wenze_annonces_list").filter(
        (a: any) => String(a.id) !== String(id)
      );
      localStorage.setItem("wenze_annonces_list", JSON.stringify(reste));
      try {
        libererPlace(id);
      } catch {}
      if (supabase) {
        void supabase.from(TABLES.annonces).delete().eq("id", String(id));
      }
      setAnnonces((prev: any[]) =>
        prev.filter((a: any) => String(a.id) !== String(id))
      );
      try {
        setAb(verifierAbonnement());
      } catch {}
      afficher("Annonce supprimée");
    } catch {
      afficher("Suppression impossible");
    }
  };

  const supprimerService = (id: string) => {
    if (!window.confirm("Supprimer ce service ?")) return;
    try {
      const reste = lireListe("wenze_services_list").filter(
        (s: any) => String(s.id) !== String(id)
      );
      localStorage.setItem("wenze_services_list", JSON.stringify(reste));
      setMesServices((prev: any[]) =>
        prev.filter((s: any) => String(s.id) !== String(id))
      );
      afficher("Service supprimé");
    } catch {
      afficher("Suppression impossible");
    }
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

    return {
      valeurCatalogueUsd,
      recommandeesCount,
      servicesCount: mesServices.length,
      demandesCount: demandes.length,
      panierCount,
    };
  }, [annonces, mesServices.length, demandes.length, panierCount]);

  if (!compte) {
    return (
      <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6">
        <div className="h-24 bg-white border rounded-2xl animate-pulse" />
      </div>
    );
  }

  const niveau: any = niveauDe(compte);
  const nomAffiche = compte.nomEtablissement || compte.nom || "Mon compte";
  const photo = isSafeMedia(compte.photo || compte.avatar)
    ? compte.photo || compte.avatar
    : "";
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
    !estDG &&
    ["acheteur", "detail", "grossiste", "prestataire"].includes(typeCompte);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] pb-24">
      <header className="sticky top-0 bg-white/95 backdrop-blur z-20 p-4 border-b flex items-center gap-3">
        <Link
          href="/"
          className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center"
        >
          ←
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-black text-[16px] truncate">Mon profil</h1>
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
        <div className="bg-white border-2 border-black rounded-[24px] p-5">
          <div className="flex gap-4 items-center">
            <div className="relative shrink-0">
              <div className="w-20 h-20 bg-black text-white rounded-[20px] flex items-center justify-center font-black text-[28px] overflow-hidden">
                {photo ? (
                  <img
                    src={photo}
                    alt="Ma photo"
                    loading="lazy"
                    decoding="async"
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
                  {niveau.titre}
                </span>
              </div>
            </div>
          </div>

          <p className="text-[10px] text-gray-400 mt-3">
            {compte.province ? `${compte.province} • ` : ""}
            {compte.commune || "Kinshasa"}
            {compte.quartier ? ` • Q/ ${compte.quartier}` : ""}
          </p>

          <div className="grid grid-cols-3 gap-2 mt-4 text-center">
            {estAcheteur ? (
              <>
                <Link
                  href="/mes-commandes"
                  className="bg-[#FFFBF0] rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">🛒</p>
                  <p className="text-[9px] text-gray-500">Commandes</p>
                </Link>
                <Link
                  href="/favoris"
                  className="bg-[#FFFBF0] rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">❤️</p>
                  <p className="text-[9px] text-gray-500">Favoris</p>
                </Link>
                <Link
                  href="/portefeuille"
                  className="bg-[#FFFBF0] rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">💼</p>
                  <p className="text-[9px] text-gray-500">Portefeuille</p>
                </Link>
              </>
            ) : estPrestataire ? (
              <>
                <div className="bg-[#FFFBF0] rounded-xl py-2.5">
                  <p className="font-black text-[16px]">{demandes.length}</p>
                  <p className="text-[9px] text-gray-500">Demandes</p>
                </div>
                <div className="bg-[#FFFBF0] rounded-xl py-2.5">
                  <p className="font-black text-[16px]">{mesServices.length}</p>
                  <p className="text-[9px] text-gray-500">Services</p>
                </div>
                <Link
                  href="/portefeuille"
                  className="bg-[#FFFBF0] rounded-xl py-2.5 block"
                >
                  <p className="font-black text-[16px]">💼</p>
                  <p className="text-[9px] text-gray-500">Portefeuille</p>
                </Link>
              </>
            ) : (
              <>
                <div className="bg-[#FFFBF0] rounded-xl py-2.5">
                  <p className="font-black text-[16px]">{annonces.length}</p>
                  <p className="text-[9px] text-gray-500">
                    Annonces / {PLAFOND_ACTIVES}
                  </p>
                </div>
                <div className="bg-[#FFFBF0] rounded-xl py-2.5">
                  <p className="font-black text-[16px]">
                    {libres !== null ? libres : "–"}
                  </p>
                  <p className="text-[9px] text-gray-500">Places</p>
                </div>
                <Link
                  href="/portefeuille"
                  className="bg-[#FFFBF0] rounded-xl py-2.5 block"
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
              className="mt-4 block w-full bg-black text-white rounded-full py-2.5 text-[12px] font-black text-center"
            >
              Ouvrir mon espace acheteur
            </Link>
          ) : estPrestataire ? (
            <Link
              href="/publier-service"
              className="mt-4 block w-full bg-black text-white rounded-full py-2.5 text-[12px] font-black text-center"
            >
              + Ajouter un service
            </Link>
          ) : estGrossiste ? (
            <Link
              href="/publier?gros=1"
              className="mt-4 block w-full bg-black text-white rounded-full py-2.5 text-[12px] font-black text-center"
            >
              + Publier un produit gros
            </Link>
          ) : estDetail ? (
            <Link
              href="/publier"
              className="mt-4 block w-full bg-black text-white rounded-full py-2.5 text-[12px] font-black text-center"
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
                afficher("Profil enregistré");
              }}
            />
          ) : null}
        </div>

        {/* ===== RÉSUMÉ RAPIDE ===== */}
        <div className="bg-white border rounded-2xl p-4">
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-[#FFFBF0] border rounded-xl p-3">
              <p className="text-[9px] font-bold text-gray-500">
                {estAcheteur
                  ? "Panier"
                  : estPrestataire
                  ? "Services / Demandes"
                  : "Annonces actives"}
              </p>
              <p className="font-black text-[15px] mt-0.5">
                {estAcheteur
                  ? statsActivite.panierCount
                  : estPrestataire
                  ? `${statsActivite.servicesCount} / ${statsActivite.demandesCount}`
                  : annonces.length}
              </p>
            </div>

            <div className="bg-[#FFFBF0] border rounded-xl p-3">
              <p className="text-[9px] font-bold text-gray-500">
                Valeur catalogue
              </p>
              <p className="font-black text-[12px] mt-1">
                {usd(statsActivite.valeurCatalogueUsd)} /{" "}
                {toCDFString(statsActivite.valeurCatalogueUsd)}
              </p>
            </div>
          </div>
        </div>

        {estDG ? (
          <div className="bg-black text-white rounded-2xl p-4">
            <p className="font-black text-[13px]">Espace DG</p>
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
                Accueil
              </Link>
            </div>
          </div>
        ) : null}

        {estGrossiste ? (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4">
            <p className="font-black text-[13px]">Espace Grossiste</p>
            <p className="text-[11px] text-gray-600 mt-1">
              Minimum : <b>{compte.minimumCommande || 10} pièces</b> •{" "}
              <b>{compte.uniteGros || "Carton"}</b>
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
            <p className="font-black text-[13px]">Mon service</p>
            <p className="text-[11px] text-gray-600 mt-1">
              {compte.activiteId || mesServices[0]?.activite || "—"} •{" "}
              {compte.zone || compte.commune || "Kinshasa"}
            </p>
          </div>
        ) : null}

        {estAcheteur ? (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
            <p className="font-black text-[13px]">
              Boutiques &amp; Prestataires ({compte.commune || "Kinshasa"})
            </p>
            <Link
              href="/boutiques"
              className="block text-center bg-blue-600 text-white py-2.5 rounded-full text-[11px] font-black mt-3"
            >
              Explorer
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
                Mes annonces ({annonces.length}/{PLAFOND_ACTIVES})
              </p>
              <Link
                href={estGrossiste ? "/publier?gros=1" : "/publier"}
                className="bg-black text-white px-3 py-1.5 rounded-full text-[10px] font-black"
              >
                + Publier
              </Link>
            </div>
            {annonces.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-2xl">📦</p>
                <p className="text-[12px] mt-2 font-bold">Aucune annonce</p>
              </div>
            ) : (
              <div className="divide-y">
                {annonces.map((a: any) => {
                  const pUsd = Number(a.prixUSD || a.prix || 0);
                  const photoItem = isSafeMedia(a.photo) ? a.photo : "";
                  return (
                    <div key={a.id} className="p-3 flex gap-3 items-center">
                      <div className="w-14 h-14 bg-[#FFFBF0] rounded-xl overflow-hidden flex items-center justify-center shrink-0 border">
                        {photoItem ? (
                          <img
                            src={photoItem}
                            alt=""
                            loading="lazy"
                            decoding="async"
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
                <p className="text-[12px] mt-1.5 font-bold">Aucun service</p>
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
                        {sv.commune || sv.zone || "Kinshasa"}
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
        ) : null}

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
