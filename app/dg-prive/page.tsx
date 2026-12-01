"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  supabase,
  estPublic,
  estPaye,
  estActif,
  typePaiement,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "../../lib/supabase";
import {
  getTauxCDFActif,
  getGrilleTarifaireComplete,
  appliquerConfigTarifsDG,
  reinitialiserGrilleOfficielle,
  chargerConfigTarifsDepuisSupabase,
  toCDFString,
  usd,
  type PalierId,
  type DureeId,
} from "../../lib/paiement";

const normaliserTel = (tel?: string) => String(tel || "").replace(/\D/g, "");

const PROVINCES_RDC = [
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

const COMMUNES_KIN = [
  "Gombe",
  "Kintambo",
  "Lingwala",
  "Kinshasa",
  "Barumbu",
  "Bandalungwa",
  "Bumbu",
  "Selembao",
  "Ngiri-Ngiri",
  "Kasa-Vubu",
  "Ngaba",
  "Kalamu",
  "Limete",
  "Matete",
  "Ndjili",
  "Kimbanseke",
  "Masina",
  "Nsele",
  "Maluku",
  "Mont-Ngafula",
  "Kisenso",
  "Lemba",
  "Ngaliema",
  "Makala",
];

const ONGLETS = [
  "DASH",
  "CONTROLE",
  "MEMBRES",
  "BOUTIQUES",
  "CLIENTS",
  "PAIEMENTS",
  "TARIFS",
  "ANNONCES",
  "TOMBOLA",
  "DETTES",
  "ZONES",
  "FILE",
  "PUB_DESIGN",
  "PARAMETRES",
  "JOURNAL",
] as const;

export interface DesignConfigDG {
  theme: "clair" | "sombre" | "creme";
  fond: string;
  surface: string;
  texte: string;
  main: string;
  btn: string;
  radius: "12px" | "16px" | "24px";
  font: "sans" | "serif" | "mono";
}

const DESIGN_DEFAUT: DesignConfigDG = {
  theme: "clair",
  fond: "#F5F6F8",
  surface: "#FFFFFF",
  texte: "#111827",
  main: "#FF6B00",
  btn: "#111111",
  radius: "16px",
  font: "sans",
};

function lireDesignLocal(): DesignConfigDG {
  if (typeof window === "undefined") return DESIGN_DEFAUT;
  try {
    const raw = localStorage.getItem("wenze_theme_design");
    if (!raw) return DESIGN_DEFAUT;
    return { ...DESIGN_DEFAUT, ...JSON.parse(raw) };
  } catch {
    return DESIGN_DEFAUT;
  }
}

function appliquerDesignDOM(d: DesignConfigDG) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.style.setProperty("--wenze-bg", d.fond);
  root.style.setProperty("--wenze-surface", d.surface);
  root.style.setProperty("--wenze-text", d.texte);
  root.style.setProperty("--wenze-main", d.main);
  root.style.setProperty("--wenze-btn", d.btn);
  root.style.setProperty("--wenze-radius", d.radius);
  root.dataset.wenzeTheme = d.theme;
  root.dataset.wenzeFont = d.font;
}

function lireDgControleLocal(): any[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("wenze_dg_controle") || "[]";
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function lireAnnoncesLocales(): any[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("wenze_annonces_list") || "[]";
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function DashboardDG() {
  // ===== ETATS DE BASE =====
  const [pin, setPin] = useState("");
  const [ok, setOk] = useState(false);
  const [loadingAuth, setLoadingAuth] = useState(false);
  const [membres, setMembres] = useState<any[]>([]);
  const [boutiques, setBoutiques] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [paiements, setPaiements] = useState<any[]>([]);
  const [annonces, setAnnonces] = useState<any[]>([]);
  const [annoncesLocales, setAnnoncesLocales] = useState<any[]>([]);
  const [dgFluxLocal, setDgFluxLocal] = useState<any[]>([]);
  const [problemes, setProblemes] = useState<any[]>([]);
  const [onglet, setOnglet] = useState<string>("DASH");
  const [filtreFlux, setFiltreFlux] = useState<string>("TOUS");
  const [recherche, setRecherche] = useState("");
  const [toast, setToast] = useState("");

  // ===== DESIGN & VITRINE =====
  const [design, setDesign] = useState<DesignConfigDG>(() => lireDesignLocal());
  const [config, setConfig] = useState<any>({
    title: "WENZE",
    slogan: "",
    about: "",
    whats: "",
    main: "#FF6B00",
    btn: "#111111",
    titreFlashVente: "⚡ Ventes Flash • RDC",
  });

  const [filtreType, setFiltreType] = useState("TOUS");
  const [tombolaCfg, setTombolaCfg] = useState<any>({
    lot: "1 Telephone + 50.000 CDF",
    plafond: 100,
    duree_jours: 7,
    regle_gagnant: "PLAFOND",
    active: false,
    statut: "FERMEE",
  });
  const [tempsTombola, setTempsTombola] = useState("");
  const [titreAnnonce, setTitreAnnonce] = useState("");
  const [msgAnnonce, setMsgAnnonce] = useState("");
  const [cibleAnnonce, setCibleAnnonce] = useState("TOUS");
  const [personneAnnonce, setPersonneAnnonce] = useState("");
  const [nomNouveau, setNomNouveau] = useState("");
  const [telNouveau, setTelNouveau] = useState("");
  const [provinceNouveau, setProvinceNouveau] = useState("Kinshasa");
  const [communeNouveau, setCommuneNouveau] = useState("Gombe");
  const [roleNouveau, setRoleNouveau] = useState("SUPERVISEUR");
  const [membreSelectionne, setMembreSelectionne] = useState<any>(null);

  // ===== PARAMETRES : TAUX + TARIFS LIB/PAIEMENT + COMMISSION + POLITIQUE =====
  const [tauxCDF, setTauxCDF] = useState<number>(() => getTauxCDFActif());
  const [commissionAmb, setCommissionAmb] = useState(20);
  const [grilleTarifs, setGrilleTarifs] = useState(() =>
    getGrilleTarifaireComplete()
  );
  const [pinActuel, setPinActuel] = useState("");
  const [nouveauPin, setNouveauPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [telegramToken, setTelegramToken] = useState("");
  const [alertesTelegramActives, setAlertesTelegramActives] = useState(true);
  const [codeTelegram, setCodeTelegram] = useState("");
  const [envoiTelegramEnCours, setEnvoiTelegramEnCours] = useState(false);
  const [showTelegramModal, setShowTelegramModal] = useState(false);
  const [actionApresTelegram, setActionApresTelegram] = useState<
    (() => void) | null
  >(null);
  const [derniereSauvegarde, setDerniereSauvegarde] = useState("");
  const [periodeStats, setPeriodeStats] = useState("MOIS");
  const [journal, setJournal] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [fileAttente, setFileAttente] = useState<any[]>([]);
  const [enLigne, setEnLigne] = useState(true);
  const [motifSuspension, setMotifSuspension] = useState("Fausse annonce");
  const [motifSuspensionLibre, setMotifSuspensionLibre] = useState("");
  const [dureeSuspension, setDureeSuspension] = useState("7");
  const [showSuspendModal, setShowSuspendModal] = useState<any>(null);
  const [showPreuve, setShowPreuve] = useState<any>(null);
  const [showTransfertZone, setShowTransfertZone] = useState<any>(null);
  const [politiqueNotes, setPolitiqueNotes] = useState(
    "Validation sous 24h max • Preuve de paiement obligatoire • Zéro doublon Tombola • Couverture 26 provinces RDC"
  );

  // ===== STATISTIQUES CONSOMMATION SERVEUR & CONTRÔLE =====
  const [latenceMs, setLatenceMs] = useState<number | null>(null);
  const [nbRequetesSync, setNbRequetesSync] = useState(0);
  const [nbErreursSync, setNbErreursSync] = useState(0);
  const [derniereSyncAt, setDerniereSyncAt] = useState<string>("");
  const [stockageLocalKo, setStockageLocalKo] = useState<number>(0);

  const show = useCallback((m: string) => {
    setToast(m);
    setTimeout(() => {
      setToast((prev) => (prev === m ? "" : prev));
    }, 4000);
  }, []);

  const calculerStockageLocalKo = useCallback(() => {
    if (typeof window === "undefined") return 0;
    try {
      let totalOctets = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || "";
        const v = localStorage.getItem(k) || "";
        totalOctets += (k.length + v.length) * 2;
      }
      return Math.round((totalOctets / 1024) * 10) / 10;
    } catch {
      return 0;
    }
  }, []);

  const pousserDgControle = useCallback(
    (
      categorie: "compte" | "publication" | "boutique" | "paiement" | "moderation",
      resume: string,
      meta: Record<string, any> = {}
    ) => {
      notifierFluxDG(categorie, resume, meta);
      setDgFluxLocal(lireDgControleLocal());
    },
    []
  );

  const pousserJournalActiviteDG = useCallback((message: string) => {
    if (typeof window === "undefined") return;
    try {
      const rawAct = localStorage.getItem("wenze_journal_activite");
      const parsedAct = rawAct ? JSON.parse(rawAct) : [];
      const prevAct = Array.isArray(parsedAct) ? parsedAct : [];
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
          role: "dg",
          type: "dg",
          message,
        };
        localStorage.setItem(
          "wenze_journal_activite",
          JSON.stringify([entry, ...prevAct].slice(0, 60))
        );
        window.dispatchEvent(new Event("wenze-update"));
      }
    } catch {}
  }, []);

  const ajouterFileAttente = useCallback(
    (item: any) => {
      setFileAttente((prev) => {
        const maj = [
          {
            id:
              "queue-" +
              Date.now() +
              "-" +
              Math.random().toString(36).slice(2, 5),
            date: new Date().toISOString(),
            ...item,
          },
          ...prev,
        ];
        try {
          localStorage.setItem("wenze_file_attente", JSON.stringify(maj));
          setStockageLocalKo(calculerStockageLocalKo());
          window.dispatchEvent(new Event("wenze-update"));
        } catch {}
        return maj;
      });
    },
    [calculerStockageLocalKo]
  );

  const envoyerAlerteTelegram = useCallback(
    async (titre: string, message: string, forcer = false) => {
      if (!alertesTelegramActives && !forcer) return;
      try {
        await fetch("/api/dg-telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ action: "ALERT", titre, message }),
        });
      } catch {}
    },
    [alertesTelegramActives]
  );

  const notifier = useCallback(async (d: any) => {
    if (!supabase) return;
    const { error } = await supabase.from("notifications_perso").insert({
      id: "notif-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      user_id: d.user_id || null,
      type_compte: d.type_compte || "TOUS",
      code_invitation: d.code_invitation || null,
      titre: d.titre,
      message: d.message,
      type: d.type,
      lien: d.lien || "",
      lu: false,
    });
    if (error) console.error("Erreur notifier:", error.message);
  }, []);

  const ecrireJournalDG = useCallback(
    async (
      action: string,
      cible_type: any,
      cible_id: any,
      apres: any,
      avant?: any
    ) => {
      pousserJournalActiviteDG(
        `DG • ${action}${cible_type ? ` (${cible_type})` : ""}`
      );
      pousserDgControle(
        "moderation",
        `DG • ${action}${cible_type ? ` [${cible_type}]` : ""}`,
        { cible_id, apres, avant }
      );
      if (!supabase) return;
      const { error } = await supabase.from("wenze_journal").insert({
        acteur: "DG",
        acteur_role: "DG",
        action,
        cible_type,
        cible_id,
        avant: avant || null,
        apres: apres || null,
      });
      if (error) console.error("Erreur journal DG:", error.message);
    },
    [pousserJournalActiviteDG, pousserDgControle]
  );

  const demanderCodeTelegram = useCallback(
    async (apresOK?: () => void) => {
      setEnvoiTelegramEnCours(true);
      try {
        const res = await fetch("/api/dg-telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ action: "SEND_OTP" }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setNbErreursSync((e) => e + 1);
          show(`❌ Telegram : ${data?.error || "échec d'envoi du code"}`);
          return;
        }
        setCodeTelegram("");
        setActionApresTelegram(() => apresOK || null);
        setShowTelegramModal(true);
        show("📲 Code OTP à 6 chiffres envoyé sur ton Telegram");
      } catch {
        setNbErreursSync((e) => e + 1);
        show("❌ API /api/dg-telegram indisponible");
      } finally {
        setEnvoiTelegramEnCours(false);
      }
    },
    [show]
  );

  const validerCodeTelegram = async () => {
    const code = codeTelegram.trim();
    if (!/^\d{6}$/.test(code)) {
      return show("⚠️ Entre le code à 6 chiffres reçu sur Telegram");
    }

    setEnvoiTelegramEnCours(true);
    try {
      const res = await fetch("/api/dg-telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "VERIFY_OTP", code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setNbErreursSync((e) => e + 1);
        return show(`❌ ${data?.error || "Code Telegram incorrect"}`);
      }

      const callback = actionApresTelegram;
      setShowTelegramModal(false);
      setCodeTelegram("");
      setActionApresTelegram(null);
      if (callback) callback();
      show("✅ Vérification Telegram OK");
    } catch {
      setNbErreursSync((e) => e + 1);
      show("❌ Erreur lors de la vérification Telegram");
    } finally {
      setEnvoiTelegramEnCours(false);
    }
  };

  // ===== CHARGER =====
  const charger = useCallback(async () => {
    setStockageLocalKo(calculerStockageLocalKo());
    setDgFluxLocal(lireDgControleLocal());
    setAnnoncesLocales(lireAnnoncesLocales());
    setGrilleTarifs(getGrilleTarifaireComplete());
    setTauxCDF(getTauxCDFActif());

    if (!supabase) return;
    await hydraterDepuisSupabase();
    await chargerConfigTarifsDepuisSupabase(supabase);
    setDgFluxLocal(lireDgControleLocal());
    setAnnoncesLocales(lireAnnoncesLocales());
    setGrilleTarifs(getGrilleTarifaireComplete());
    setTauxCDF(getTauxCDFActif());

    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    setNbRequetesSync((n) => n + 11);

    const [m, b, c, p, a, pr, cfg, t, _np, j, comm] = await Promise.all([
      supabase
        .from("membres")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("boutiques")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("clients")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("paiements")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("annonces")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("problemes")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase.from("config_publique").select("*").eq("id", 1).maybeSingle(),
      supabase.from("tombola_config").select("*").eq("id", 1).maybeSingle(),
      supabase
        .from("notifications_perso")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("wenze_journal")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("wenze_commissions")
        .select("*")
        .order("created_at", { ascending: false }),
    ]);

    const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
    setLatenceMs(Math.max(1, Math.round(t1 - t0)));
    setDerniereSyncAt(new Date().toLocaleTimeString("fr-FR"));

    const erreursLot = [m, b, c, p, a, pr, cfg, t, _np, j, comm].filter(
      (r) => r?.error
    ).length;
    if (erreursLot > 0) {
      setNbErreursSync((e) => e + erreursLot);
    }

    if (m.data) setMembres(m.data);
    if (b.data) setBoutiques(b.data);
    if (c.data) setClients(c.data);
    if (p.data) setPaiements(p.data);
    if (a.data) setAnnonces(a.data);
    if (pr.data) setProblemes(pr.data);
    if (cfg.data) {
      setConfig((prev: any) => ({
        ...prev,
        title: cfg.data.title || "WENZE",
        slogan: cfg.data.slogan || "",
        about: cfg.data.about || "",
        whats: cfg.data.whats || "",
        main: cfg.data.main || cfg.data.main_color || prev.main || "#FF6B00",
        btn: cfg.data.btn || cfg.data.btn_color || prev.btn || "#111111",
        titreFlashVente:
          cfg.data.titre_flash_vente ||
          prev.titreFlashVente ||
          "⚡ Ventes Flash • RDC",
      }));
      if (cfg.data.taux_cdf && Number(cfg.data.taux_cdf) > 0) {
        const dbTaux = Number(cfg.data.taux_cdf);
        setTauxCDF(dbTaux);
        try {
          localStorage.setItem("wenze_taux_cdf_actif", String(dbTaux));
        } catch {}
      }
      if (
        cfg.data.commission_amb_pct !== null &&
        cfg.data.commission_amb_pct !== undefined
      ) {
        setCommissionAmb(Number(cfg.data.commission_amb_pct));
      }
      if (cfg.data.telegram_chat_id) {
        setTelegramChatId(String(cfg.data.telegram_chat_id));
      }
      if (cfg.data.telegram_bot_token) {
        setTelegramToken(String(cfg.data.telegram_bot_token));
      }
      if (cfg.data.politique_notes) {
        setPolitiqueNotes(String(cfg.data.politique_notes));
      }
    }
    if (t.data) setTombolaCfg((prev: any) => ({ ...prev, ...t.data }));
    if (j.data) setJournal(j.data);
    if (comm.data) setCommissions(comm.data);
  }, [calculerStockageLocalKo]);

  // ===== EFFETS & SYNCHRONISATION TEMPS RÉEL =====
  useEffect(() => {
    appliquerDesignDOM(design);
  }, [design]);

  useEffect(() => {
    void charger();
    setEnLigne(typeof navigator !== "undefined" ? navigator.onLine : true);
    const majLigne = () => setEnLigne(navigator.onLine);
    const onLocalSync = () => {
      setStockageLocalKo(calculerStockageLocalKo());
      setDgFluxLocal(lireDgControleLocal());
      setAnnoncesLocales(lireAnnoncesLocales());
      setGrilleTarifs(getGrilleTarifaireComplete());
      setTauxCDF(getTauxCDFActif());
      setDesign(lireDesignLocal());
      try {
        setFileAttente(
          JSON.parse(localStorage.getItem("wenze_file_attente") || "[]")
        );
      } catch {}
    };

    window.addEventListener("online", majLigne);
    window.addEventListener("offline", majLigne);
    window.addEventListener("storage", onLocalSync);
    window.addEventListener("wenze-update", onLocalSync);
    window.addEventListener("wenze-dg-update", onLocalSync);
    window.addEventListener("wenze-tarifs-update", onLocalSync);
    window.addEventListener("wenze-design-update", onLocalSync);
    window.addEventListener("wenze_annonces_updated", onLocalSync);
    window.addEventListener("wenze_abonnements_updated", onLocalSync);

    try {
      setFileAttente(
        JSON.parse(localStorage.getItem("wenze_file_attente") || "[]")
      );
      const savedDate = localStorage.getItem("wenze_derniere_sauvegarde");
      if (savedDate) setDerniereSauvegarde(savedDate);
    } catch {}

    if (!supabase) {
      return () => {
        window.removeEventListener("online", majLigne);
        window.removeEventListener("offline", majLigne);
        window.removeEventListener("storage", onLocalSync);
        window.removeEventListener("wenze-update", onLocalSync);
        window.removeEventListener("wenze-dg-update", onLocalSync);
        window.removeEventListener("wenze-tarifs-update", onLocalSync);
        window.removeEventListener("wenze-design-update", onLocalSync);
        window.removeEventListener("wenze_annonces_updated", onLocalSync);
        window.removeEventListener("wenze_abonnements_updated", onLocalSync);
      };
    }

    const ch = supabase
      .channel("wenze-dg")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "membres" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "boutiques" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clients" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "paiements" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "annonces" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "problemes" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tombola_config" },
        (pay: any) => {
          if (pay.new)
            setTombolaCfg((prev: any) => ({ ...prev, ...pay.new }));
          void charger();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications_perso" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "wenze_journal" },
        charger
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "wenze_commissions" },
        charger
      )
      .subscribe();

    const interval = setInterval(() => {
      void charger();
    }, 15000);

    return () => {
      supabase.removeChannel(ch);
      clearInterval(interval);
      window.removeEventListener("online", majLigne);
      window.removeEventListener("offline", majLigne);
      window.removeEventListener("storage", onLocalSync);
      window.removeEventListener("wenze-update", onLocalSync);
      window.removeEventListener("wenze-dg-update", onLocalSync);
      window.removeEventListener("wenze-tarifs-update", onLocalSync);
      window.removeEventListener("wenze-design-update", onLocalSync);
      window.removeEventListener("wenze_annonces_updated", onLocalSync);
      window.removeEventListener("wenze_abonnements_updated", onLocalSync);
    };
  }, [charger, calculerStockageLocalKo]);

  useEffect(() => {
    if (!tombolaCfg?.date_fin || !tombolaCfg?.active) return;
    const i = setInterval(() => {
      const rest = new Date(tombolaCfg.date_fin).getTime() - Date.now();
      if (rest <= 0) {
        setTempsTombola("TERMINEE");
      } else {
        const j = Math.floor(rest / 86400000);
        const h = Math.floor((rest % 86400000) / 3600000);
        const mn = Math.floor((rest % 3600000) / 60000);
        setTempsTombola(`${j}j ${h}h ${mn}min`);
      }
    }, 1000);
    return () => clearInterval(i);
  }, [tombolaCfg]);

  useEffect(() => {
    const el = document.getElementById("onglet-" + onglet);
    if (el) {
      el.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
  }, [onglet]);

  // ===== CALCULS =====
  const paiementsPayes = paiements.filter(estPaye);
  const paiementsEnAttente = paiements.filter((p) => !estPaye(p));
  const premiers = paiements.filter(
    (p) => typePaiement(p) === "PREMIER" && estPaye(p)
  );
  const occasionnels = paiements.filter(
    (p) => typePaiement(p) === "OCCASIONNELLE" && estPaye(p)
  );
  const renouvellements = paiements.filter(
    (p) => typePaiement(p) === "RENOUVELLEMENT" && estPaye(p)
  );

  const totalVentes = paiementsPayes.reduce(
    (s, p) => s + Number(p.montant || 0),
    0
  );
  const revenuWenze = totalVentes;
  const totalCommissionsValidees = commissions
    .filter((c: any) => c.statut === "VALIDEE" || c.statut === "PAYEE")
    .reduce((s: number, c: any) => s + Number(c.montant_commission_cdf || 0), 0);
  const totalCommissionsEnAttente = commissions
    .filter((c: any) => c.statut === "EN_ATTENTE")
    .reduce((s: number, c: any) => s + Number(c.montant_commission_cdf || 0), 0);
  const benefice = revenuWenze - totalCommissionsValidees;

  const totalEnregistrementsServeur =
    membres.length +
    boutiques.length +
    clients.length +
    paiements.length +
    annonces.length +
    problemes.length +
    commissions.length +
    journal.length;

  const volumeEstimeKo =
    Math.round(totalEnregistrementsServeur * 1.4 * 10) / 10;

  const dansPeriode = (dateStr: string) => {
    if (!dateStr) return true;
    const d = new Date(dateStr).getTime();
    const now = Date.now();
    if (periodeStats === "JOUR") return now - d < 86400000;
    if (periodeStats === "SEMAINE") return now - d < 7 * 86400000;
    if (periodeStats === "MOIS") return now - d < 30 * 86400000;
    if (periodeStats === "ANNEE") return now - d < 365 * 86400000;
    return true;
  };
  const paiementsPeriode = paiements.filter((p) => dansPeriode(p.created_at));
  const ventesPeriode = paiementsPeriode
    .filter(estPaye)
    .reduce((s, p) => s + Number(p.montant || 0), 0);
  const boutiquesPeriode = boutiques.filter((b) => dansPeriode(b.created_at));
  const clientsPeriode = clients.filter((c) => dansPeriode(c.created_at));

  // ===== POINTS TOMBOLA =====
  const pointsDe = useCallback(
    (codeInvitation: string) => {
      const boutInv = boutiques.filter(
        (b) =>
          (b.code_invitation === codeInvitation ||
            b.code_amb === codeInvitation) &&
          estActif(b.statut) &&
          estPublic(b.type_public || b.type || "BOUTIQUE")
      );
      const cliInv = clients.filter(
        (c) =>
          (c.code_invitation === codeInvitation ||
            c.code_parrain === codeInvitation) &&
          c.statut === "ACTIF" &&
          estPublic(c.type_public || c.type || "CLIENT")
      );
      const aboPayes = paiements.filter((p) => {
        const b = boutiques.find((x) => x.id === p.boutique_id);
        const codeB = b?.code_invitation || b?.code_amb || "";
        return (
          codeB === codeInvitation &&
          estPaye(p) &&
          (typePaiement(p) === "PREMIER" || typePaiement(p) === "OCCASIONNELLE")
        );
      });
      const totalBrut =
        boutInv.length * 5 + cliInv.length * 3 + aboPayes.length * 20;
      const total = Math.min(totalBrut, Number(tombolaCfg.plafond || 100));
      return {
        bout: boutInv.length,
        cli: cliInv.length,
        abo: aboPayes.length,
        ptsBout: boutInv.length * 5,
        ptsCli: cliInv.length * 3,
        ptsBonus: aboPayes.length * 20,
        total,
      };
    },
    [boutiques, clients, paiements, tombolaCfg.plafond]
  );

  const participants = useMemo(() => {
    const map = new Map();
    [...boutiques, ...clients].forEach((u: any) => {
      const type = String(
        u.type_public || u.type || (u.nomEtablissement ? "BOUTIQUE" : "CLIENT")
      ).toUpperCase();
      if (!estPublic(type)) return;
      const code = u.code_pro || u.code_invitation || u.id;
      if (!map.has(code)) {
        map.set(code, {
          id: u.id,
          nom: u.nom || u.proprietaire || "",
          telephone: u.telephone || u.whatsapp || "",
          type_public: type,
          code,
          commune: u.commune,
          quartier: u.quartier,
        });
      }
    });
    return [...map.values()]
      .map((p) => ({ ...p, pts: pointsDe(p.code) }))
      .sort((a, b) => b.pts.total - a.pts.total);
  }, [boutiques, clients, pointsDe]);

  const classement = participants.filter((x) => x.pts.total > 0);
  const gagnantPotentiel = classement[0];
  const sup = membres.filter((m) => m.role === "SUPERVISEUR");
  const amb = membres.filter((m) => m.role === "AMBASSADEUR");

  const suspectsTombola = useMemo(() => {
    const comptes = new Map<string, number>();
    participants.forEach((p) => {
      const tel = normaliserTel(p.telephone);
      if (tel) comptes.set(tel, (comptes.get(tel) || 0) + 1);
    });
    return participants.filter((p) => {
      const tel = normaliserTel(p.telephone);
      return tel && (comptes.get(tel) || 0) > 1;
    });
  }, [participants]);

  const statsZones = useMemo(() => {
    return COMMUNES_KIN.map((commune) => {
      const supsZone = sup.filter(
        (m) =>
          String(m.commune || "").toLowerCase() === commune.toLowerCase() &&
          m.statut === "ACTIF"
      );
      const ambsZone = amb.filter(
        (m) =>
          String(m.commune || "").toLowerCase() === commune.toLowerCase()
      );
      const boutsZone = boutiques.filter(
        (b) =>
          String(b.commune || "").toLowerCase() === commune.toLowerCase()
      );
      const clisZone = clients.filter(
        (c) =>
          String(c.commune || "").toLowerCase() === commune.toLowerCase()
      );
      return {
        commune,
        superviseurs: supsZone,
        ambassadeurs: ambsZone,
        boutiques: boutsZone,
        clients: clisZone,
        couverte: supsZone.length > 0,
      };
    });
  }, [sup, amb, boutiques, clients]);

  const zonesSansSuperviseur = statsZones.filter((z) => !z.couverte);

  const provincesCouvertesRDC = useMemo(() => {
    const actives = new Set<string>();
    [...membres, ...boutiques, ...clients].forEach((row: any) => {
      if (row?.province) actives.add(String(row.province).trim());
    });
    return actives.size;
  }, [membres, boutiques, clients]);

  const boutiquesCachees = boutiques.filter((b) => {
    const aPaye = paiements.some((p) => p.boutique_id === b.id && estPaye(p));
    if (aPaye) return false;
    const created = new Date(b.created_at || Date.now()).getTime();
    const jours = Math.floor((Date.now() - created) / 86400000);
    return jours > Number(grilleTarifs.freemium?.dureeJours || 30);
  });

  const statsMembre = (m: any) => {
    if (!m) return null;
    const code = m.code_pro || m.code_invitation || m.id;
    const zone = m.commune || "";
    const boutiquesZone =
      m.role === "SUPERVISEUR"
        ? boutiques.filter((b) => b.commune === zone)
        : boutiques.filter(
            (b) => b.code_invitation === code || b.code_amb === code
          );
    const clientsZone =
      m.role === "SUPERVISEUR"
        ? clients.filter((c) => c.commune === zone)
        : clients.filter(
            (c) => c.code_invitation === code || c.code_parrain === code
          );
    const idsBoutiques = boutiquesZone.map((b) => b.id);
    const paiementsZone = paiements.filter(
      (p) => idsBoutiques.includes(p.boutique_id) || p.user_id === m.id
    );
    const payes = paiementsZone.filter(estPaye);
    const ventes = payes.reduce((s, p) => s + Number(p.montant || 0), 0);
    const comm = commissions
      .filter(
        (c: any) =>
          (c.ambassadeur_whatsapp === m.telephone ||
            c.ambassadeur_code === code) &&
          (c.statut === "VALIDEE" || c.statut === "PAYEE")
      )
      .reduce((s: number, c: any) => s + Number(c.montant_commission_cdf || 0), 0);
    const pts = pointsDe(code);
    return {
      boutiques: boutiquesZone,
      clients: clientsZone,
      paiements: paiementsZone,
      ventes,
      commission: comm,
      benefice: ventes - comm,
      boutiquesValidees: boutiquesZone.filter((b) => b.statut === "VALIDEE")
        .length,
      boutiquesEnAttente: boutiquesZone.filter((b) => b.statut === "EN_ATTENTE")
        .length,
      clientsActifs: clientsZone.filter((c) => c.statut === "ACTIF").length,
      paiementsPayes: payes.length,
      paiementsEnAttente: paiementsZone.filter((p) => !estPaye(p)).length,
      pts,
    };
  };
  const statsSel = membreSelectionne ? statsMembre(membreSelectionne) : null;

  // ===== ACTIONS SUR TARIFS LIB/PAIEMENT =====
  const modifierPrixPalierLocal = (
    palierId: PalierId,
    dureeId: DureeId,
    valStr: string
  ) => {
    const val = Math.max(0, Number(valStr || 0));
    const cfgCourante = grilleTarifs.config;
    const pCourant = cfgCourante.paliers?.[palierId] || {};
    const nextCfg = {
      ...cfgCourante,
      tauxCDF,
      paliers: {
        ...cfgCourante.paliers,
        [palierId]: {
          ...pCourant,
          ...(dureeId === "1j" ? { prix1j: val } : {}),
          ...(dureeId === "7j" ? { prix7j: val } : {}),
          ...(dureeId === "30j" ? { prix30j: val } : {}),
        },
      },
    };
    appliquerConfigTarifsDG(nextCfg, false);
    setGrilleTarifs(getGrilleTarifaireComplete());
  };

  const modifierQuotaPalierLocal = (
    palierId: PalierId,
    champ: "imagesMax" | "videoCount" | "videoSecondes",
    valStr: string
  ) => {
    const val = Math.max(0, Math.round(Number(valStr || 0)));
    const cfgCourante = grilleTarifs.config;
    const pCourant = cfgCourante.paliers?.[palierId] || {};
    const nextCfg = {
      ...cfgCourante,
      tauxCDF,
      paliers: {
        ...cfgCourante.paliers,
        [palierId]: {
          ...pCourant,
          [champ]: val,
        },
      },
    };
    appliquerConfigTarifsDG(nextCfg, false);
    setGrilleTarifs(getGrilleTarifaireComplete());
  };

  const modifierPrixOccLocal = (offreId: string, valStr: string) => {
    const val = Math.max(0, Number(valStr || 0));
    const cfgCourante = grilleTarifs.config;
    const nextCfg = {
      ...cfgCourante,
      tauxCDF,
      occasionnel: {
        ...(cfgCourante.occasionnel || {}),
        [offreId]: val,
      },
    };
    appliquerConfigTarifsDG(nextCfg, false);
    setGrilleTarifs(getGrilleTarifaireComplete());
  };

  const reinitialiserTarifs = () => {
    reinitialiserGrilleOfficielle(true);
    setTauxCDF(getTauxCDFActif());
    setGrilleTarifs(getGrilleTarifaireComplete());
    show("↺ Grille tarifaire officielle restaurée");
  };

  // ===== ACTIONS SUR ANNONCES LOCALES (PUBLICATION / VENTE FLASH) =====
  const basculerVisibiliteAnnonceLocale = (id: string, visible: boolean) => {
    try {
      const list = lireAnnoncesLocales();
      const next = list.map((a: any) =>
        String(a.id) === String(id)
          ? {
              ...a,
              is_visible: visible,
              is_public: visible,
              masque: !visible,
              statut: visible ? "actif" : "masque",
            }
          : a
      );
      localStorage.setItem("wenze_annonces_list", JSON.stringify(next));
      setAnnoncesLocales(next);
      pousserDgControle(
        "publication",
        `${visible ? "Publication activée" : "Publication masquée"} par DG (#${id})`,
        { annonceId: id, visible }
      );
      window.dispatchEvent(new Event("wenze-update"));
      show(visible ? "✅ Publication visible" : "🔒 Publication masquée");
    } catch {}
  };

  const basculerFlashAnnonceLocale = (id: string, flash: boolean) => {
    try {
      const list = lireAnnoncesLocales();
      const next = list.map((a: any) =>
        String(a.id) === String(id)
          ? {
              ...a,
              venteFlash: flash,
              flashSale: flash,
              isFlash: flash,
              flash,
            }
          : a
      );
      localStorage.setItem("wenze_annonces_list", JSON.stringify(next));
      setAnnoncesLocales(next);
      pousserDgControle(
        "publication",
        `${flash ? "Mise en Vente Flash" : "Retrait Vente Flash"} par DG (#${id})`,
        { annonceId: id, venteFlash: flash }
      );
      window.dispatchEvent(new Event("wenze-update"));
      show(flash ? "⚡ Activé en Vente Flash" : "Retiré de Vente Flash");
    } catch {}
  };

  // ===== CONNEXION & VERROUILLAGE DG =====
  const connexionDG = async () => {
    const cleanPin = pin.trim();
    if (!cleanPin) return show("⚠️ Entre ton PIN DG");
    setLoadingAuth(true);
    try {
      const res = await fetch("/api/dg-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ pin: cleanPin }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        setNbErreursSync((e) => e + 1);
        setLoadingAuth(false);
        return show(j?.error ? `❌ ${j.error}` : "❌ PIN incorrect");
      }
    } catch {
      setNbErreursSync((e) => e + 1);
      setLoadingAuth(false);
      return show("❌ API /api/dg-login indisponible");
    }
    setLoadingAuth(false);

    await demanderCodeTelegram(() => {
      setOk(true);
      setPin("");
      void ecrireJournalDG("CONNEXION", "DG", null, {
        via: "PIN + Telegram OTP",
      });
      void envoyerAlerteTelegram(
        "Connexion Bureau DG",
        `Accès validé sur WENZE DG Privé le ${new Date().toLocaleString("fr-FR")}.`,
        true
      );
    });
  };

  const verrouillerBureauDG = async () => {
    await ecrireJournalDG("DECONNEXION", "DG", null, {
      via: "Verrouillage manuel",
    });
    setOk(false);
    setPin("");
    show("🔒 Bureau DG verrouillé");
  };

  // ===== CREER & GERER MEMBRES =====
  const creerMembre = async (forcerTransfert = false) => {
    if (!nomNouveau.trim() || !telNouveau.trim()) {
      return show("⚠️ Nom + Téléphone obligatoires");
    }
    if (!supabase) return show("⚠️ Supabase non connecté");

    if (roleNouveau === "SUPERVISEUR" && !forcerTransfert) {
      const supExistant = sup.find(
        (m) =>
          String(m.commune || "").toLowerCase() ===
            communeNouveau.toLowerCase() && m.statut === "ACTIF"
      );
      if (supExistant) {
        setShowTransfertZone({
          commune: communeNouveau,
          ancienSup: supExistant,
          nouveauNom: nomNouveau.trim(),
          nouveauTel: telNouveau.trim(),
        });
        return show(
          `⚠️ Un superviseur actif existe déjà à ${communeNouveau}`
        );
      }
    }

    if (forcerTransfert && showTransfertZone?.ancienSup) {
      await supabase
        .from("membres")
        .update({ statut: "REMPLACE" })
        .eq("id", showTransfertZone.ancienSup.id);
    }

    const prefixe = roleNouveau === "SUPERVISEUR" ? "SUP" : "AMB";
    const cleanNom = nomNouveau
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, "")
      .slice(0, 3)
      .padEnd(3, "X");
    const alea = String(Math.floor(100 + Math.random() * 900));
    const codePro = `${prefixe}-${cleanNom}-2026-${alea}`;

    const nouveauMembre = {
      nom: nomNouveau.trim(),
      telephone: telNouveau.trim(),
      commune: communeNouveau,
      province: provinceNouveau || "Kinshasa",
      role: roleNouveau,
      code_pro: codePro,
      statut: "ACTIF",
    };

    if (!enLigne) {
      ajouterFileAttente({ type: "CREATION_MEMBRE", payload: nouveauMembre });
      setNomNouveau("");
      setTelNouveau("");
      setShowTransfertZone(null);
      return show("📴 Hors-ligne : création enregistrée dans la file");
    }

    const { data, error } = await supabase
      .from("membres")
      .insert(nouveauMembre)
      .select()
      .single();

    if (error) {
      setNbErreursSync((e) => e + 1);
      return show("❌ Erreur création membre : " + error.message);
    }

    await ecrireJournalDG(
      "CREATION_MEMBRE",
      "MEMBRE",
      data?.id || codePro,
      data
    );
    void envoyerAlerteTelegram(
      `Nouveau ${roleNouveau}`,
      `Nom : ${nouveauMembre.nom}\nZone : ${communeNouveau} (${provinceNouveau})\nCode Pro : <code>${codePro}</code>`
    );

    setNomNouveau("");
    setTelNouveau("");
    setShowTransfertZone(null);
    show(`✅ ${roleNouveau} créé (${codePro})`);
    await charger();
  };

  const changerStatutMembre = async (m: any, nouveauStatut: string) => {
    if (!supabase) return;
    const { error } = await supabase
      .from("membres")
      .update({ statut: nouveauStatut })
      .eq("id", m.id);
    if (error) {
      setNbErreursSync((e) => e + 1);
      return show("❌ Erreur : " + error.message);
    }
    await ecrireJournalDG(
      "STATUT_MEMBRE",
      "MEMBRE",
      m.id,
      { statut: nouveauStatut },
      { statut: m.statut }
    );
    show(`✅ ${m.nom} → ${nouveauStatut}`);
    await charger();
  };

  // ===== GESTION BOUTIQUES & MODERATION =====
  const validerBoutique = async (b: any) => {
    if (!supabase) return;
    const { error } = await supabase
      .from("boutiques")
      .update({ statut: "VALIDEE", motif_suspension: null })
      .eq("id", b.id);
    if (error) {
      setNbErreursSync((e) => e + 1);
      return show("❌ Erreur : " + error.message);
    }
    await ecrireJournalDG("VALIDATION_BOUTIQUE", "BOUTIQUE", b.id, {
      statut: "VALIDEE",
    });
    await notifier({
      user_id: b.id,
      type_compte: "BOUTIQUE",
      titre: "Boutique validée ✅",
      message: `Votre boutique ${b.nomEtablissement || b.nom || ""} est désormais active sur WENZE.`,
      type: "VALIDATION",
    });
    show("✅ Boutique validée");
    await charger();
  };

  const confirmerSuspension = async () => {
    if (!showSuspendModal || !supabase) return;
    const motifFinal =
      motifSuspension === "AUTRE"
        ? motifSuspensionLibre.trim() || "Non-conformité"
        : motifSuspension;
    const finSuspension = new Date(
      Date.now() + Number(dureeSuspension || 7) * 86400000
    ).toISOString();

    const { table, item } = showSuspendModal;
    const { error } = await supabase
      .from(table)
      .update({
        statut: "SUSPENDU",
        motif_suspension: motifFinal,
        suspension_fin: finSuspension,
      })
      .eq("id", item.id);

    if (error) {
      setNbErreursSync((e) => e + 1);
      return show("❌ Erreur suspension : " + error.message);
    }

    await ecrireJournalDG("SUSPENSION", table.toUpperCase(), item.id, {
      motif: motifFinal,
      duree_jours: dureeSuspension,
      fin: finSuspension,
    });
    void envoyerAlerteTelegram(
      "Suspension de compte",
      `Table : ${table}\nCible : ${item.nomEtablissement || item.nom || item.id}\nMotif : ${motifFinal} (${dureeSuspension}j)`
    );
    setShowSuspendModal(null);
    setMotifSuspensionLibre("");
    show("⛔ Compte suspendu");
    await charger();
  };

  // ===== PAIEMENTS & COMMISSIONS =====
  const validerPaiement = async (p: any) => {
    if (!supabase) return;
    const { error } = await supabase
      .from("paiements")
      .update({
        statut: "PAYE",
        valide_par: "DG",
        valide_le: new Date().toISOString(),
      })
      .eq("id", p.id);
    if (error) {
      setNbErreursSync((e) => e + 1);
      return show("❌ Erreur paiement : " + error.message);
    }

    if (p.boutique_id) {
      await supabase
        .from("boutiques")
        .update({ statut: "VALIDEE" })
        .eq("id", p.boutique_id);
    }

    await ecrireJournalDG("VALIDATION_PAIEMENT", "PAIEMENT", p.id, {
      montant: p.montant,
      statut: "PAYE",
    });
    void envoyerAlerteTelegram(
      "Paiement Validé ✅",
      `Réf : ${p.id}\nMontant : ${Number(p.montant || 0).toLocaleString("fr-FR")} CDF`
    );
    show("✅ Paiement validé");
    await charger();
  };

  const validerCommission = async (c: any, statut: "VALIDEE" | "PAYEE") => {
    if (!supabase) return;
    const { error } = await supabase
      .from("wenze_commissions")
      .update({ statut })
      .eq("id", c.id);
    if (error) {
      setNbErreursSync((e) => e + 1);
      return show("❌ Erreur commission : " + error.message);
    }
    await ecrireJournalDG("COMMISSION_" + statut, "COMMISSION", c.id, {
      statut,
      montant: c.montant_commission_cdf,
    });
    show(`✅ Commission → ${statut}`);
    await charger();
  };

  // ===== ANNONCES & DIFFUSION =====
  const publierAnnonceDG = async () => {
    if (!titreAnnonce.trim() || !msgAnnonce.trim()) {
      return show("⚠️ Titre et message obligatoires");
    }
    if (!supabase) return;
    await notifier({
      type_compte: cibleAnnonce,
      code_invitation: personneAnnonce.trim() || null,
      titre: titreAnnonce.trim(),
      message: msgAnnonce.trim(),
      type: "ANNONCE_DG",
    });
    await ecrireJournalDG("DIFFUSION_ANNONCE", "NOTIFICATION", null, {
      cible: cibleAnnonce,
      titre: titreAnnonce.trim(),
    });
    setTitreAnnonce("");
    setMsgAnnonce("");
    setPersonneAnnonce("");
    show("📢 Annonce diffusée");
    await charger();
  };

  // ===== TOMBOLA =====
  const piloterTombola = async (lancer: boolean) => {
    if (!supabase) return;
    const dateFin = lancer
      ? new Date(
          Date.now() + Number(tombolaCfg.duree_jours || 7) * 86400000
        ).toISOString()
      : null;

    const maj = {
      id: 1,
      lot: tombolaCfg.lot,
      plafond: Number(tombolaCfg.plafond || 100),
      duree_jours: Number(tombolaCfg.duree_jours || 7),
      regle_gagnant: tombolaCfg.regle_gagnant || "PLAFOND",
      active: lancer,
      statut: lancer ? "OUVERTE" : "FERMEE",
      date_fin: dateFin,
    };

    const { error } = await supabase.from("tombola_config").upsert(maj);
    if (error) {
      setNbErreursSync((e) => e + 1);
      return show("❌ Erreur tombola : " + error.message);
    }

    await ecrireJournalDG(
      lancer ? "TOMBOLA_OUVERTE" : "TOMBOLA_CLOTUREE",
      "TOMBOLA",
      1,
      maj
    );
    void envoyerAlerteTelegram(
      lancer ? "Tombola Lancée 🎉" : "Tombola Clôturée 🏁",
      `Lot : ${maj.lot}\nPlafond : ${maj.plafond} pts\nLeader : ${gagnantPotentiel?.nom || "Aucun"}`
    );
    show(lancer ? "🎉 Tombola ouverte" : "🏁 Tombola clôturée");
    await charger();
  };

  // ===== SAUVEGARDE DESIGN & PARAMETRES =====
  const enregistrerDesignLocal = (nextDesign: DesignConfigDG) => {
    setDesign(nextDesign);
    appliquerDesignDOM(nextDesign);
    try {
      localStorage.setItem("wenze_theme_design", JSON.stringify(nextDesign));
      window.dispatchEvent(new Event("wenze-design-update"));
      window.dispatchEvent(new Event("wenze-update"));
    } catch {}
  };

  const sauvegarderParametres = async () => {
    const grilleAAppliquer = {
      ...grilleTarifs.config,
      tauxCDF: Number(tauxCDF),
    };
    appliquerConfigTarifsDG(grilleAAppliquer, true);
    setGrilleTarifs(getGrilleTarifaireComplete());
    enregistrerDesignLocal(design);

    const horodatage = new Date().toLocaleString("fr-FR");
    setDerniereSauvegarde(horodatage);
    try {
      localStorage.setItem("wenze_derniere_sauvegarde", horodatage);
      localStorage.setItem("wenze_taux_cdf_actif", String(Number(tauxCDF)));
      localStorage.setItem(
        "wenze_config_publique",
        JSON.stringify({
          title: config.title,
          slogan: config.slogan,
          about: config.about,
          whats: config.whats,
          main: design.main,
          btn: design.btn,
          titreFlashVente: config.titreFlashVente,
          tauxCDF: Number(tauxCDF),
          taux_cdf: Number(tauxCDF),
        })
      );
      window.dispatchEvent(new Event("wenze-tarifs-update"));
      window.dispatchEvent(new Event("wenze-update"));
      setStockageLocalKo(calculerStockageLocalKo());
    } catch {}

    if (supabase) {
      const payload = {
        id: 1,
        title: config.title,
        slogan: config.slogan,
        about: config.about,
        whats: config.whats,
        main: design.main,
        btn: design.btn,
        titre_flash_vente: config.titreFlashVente,
        taux_cdf: Number(tauxCDF),
        commission_amb_pct: Number(commissionAmb),
        tarifs_json: {
          grille_paiement: grilleAAppliquer,
          design,
        },
        telegram_chat_id: telegramChatId.trim(),
        telegram_bot_token: telegramToken.trim(),
        politique_notes: politiqueNotes,
      };

      const { error } = await supabase.from("config_publique").upsert(payload);
      if (error) {
        setNbErreursSync((e) => e + 1);
        return show("⚠️ Sauvegardé localement, erreur Supabase : " + error.message);
      }
    }

    await ecrireJournalDG("MAJ_PARAMETRES_TARIFS_DESIGN", "CONFIG", 1, {
      taux_cdf: tauxCDF,
      commission_amb_pct: commissionAmb,
      design,
    });
    void envoyerAlerteTelegram(
      "Paramètres, Tarifs & Design mis à jour",
      `Taux : 1 USD = ${tauxCDF} CDF\nThème : ${design.theme} • Couleur : ${design.main}`
    );
    show("✅ Tarifs, design & paramètres enregistrés");
    await charger();
  };

  const changerPinDG = async () => {
    if (!pinActuel.trim() || !nouveauPin.trim()) {
      return show("⚠️ Remplis l'ancien et le nouveau PIN");
    }
    if (nouveauPin.trim() !== confirmPin.trim()) {
      return show("❌ La confirmation du nouveau PIN ne correspond pas");
    }

    await demanderCodeTelegram(async () => {
      try {
        const res = await fetch("/api/dg-change-pin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            ancienPin: pinActuel.trim(),
            nouveauPin: nouveauPin.trim(),
          }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || !j.ok) {
          setNbErreursSync((e) => e + 1);
          return show(`❌ ${j?.error || "Échec changement PIN"}`);
        }
        setPinActuel("");
        setNouveauPin("");
        setConfirmPin("");
        await ecrireJournalDG("CHANGEMENT_PIN_DG", "SECURITE", 1, {
          via: "PIN + Telegram OTP",
        });
        void envoyerAlerteTelegram(
          "Sécurité : PIN DG modifié 🔐",
          `Le code PIN du Bureau DG a été changé le ${new Date().toLocaleString("fr-FR")}.`,
          true
        );
        show("✅ PIN DG mis à jour avec succès");
      } catch {
        setNbErreursSync((e) => e + 1);
        show("❌ API /api/dg-change-pin indisponible");
      }
    });
  };

  const synchroniserFileAttente = async () => {
    if (!enLigne) return show("📴 Toujours hors-ligne");
    if (!supabase || fileAttente.length === 0) return;
    let traites = 0;
    for (const item of fileAttente) {
      if (item.type === "CREATION_MEMBRE" && item.payload) {
        const { error } = await supabase.from("membres").insert(item.payload);
        if (!error) traites++;
      }
    }
    setFileAttente([]);
    try {
      localStorage.removeItem("wenze_file_attente");
      setStockageLocalKo(calculerStockageLocalKo());
      window.dispatchEvent(new Event("wenze-update"));
    } catch {}
    await ecrireJournalDG("SYNC_FILE_HORS_LIGNE", "FILE", null, { traites });
    show(`✅ ${traites} opération(s) synchronisée(s)`);
    await charger();
  };

  const exporterSauvegardeJSON = () => {
    const snapshot = {
      date: new Date().toISOString(),
      tauxCDF,
      commissionAmb,
      grilleTarifs: grilleTarifs.config,
      design,
      dgFluxLocal,
      annoncesLocales,
      membres,
      boutiques,
      clients,
      paiements,
      commissions,
      tombolaCfg,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wenze-dg-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    void ecrireJournalDG("EXPORT_SAUVEGARDE_JSON", "BACKUP", null, {
      lignes: totalEnregistrementsServeur,
    });
    show("💾 Sauvegarde JSON téléchargée");
  };

  // ===== ECRAN DE VERROUILLAGE DG =====
  if (!ok) {
    return (
      <div className="min-h-screen bg-[#0F1115] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-[420px] bg-[#181B22] border border-white/10 rounded-3xl p-6 shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-widest uppercase px-3 py-1 rounded-full bg-orange-500/20 text-orange-400">
              Direction Générale • RDC
            </span>
            <span
              className={`text-[11px] font-bold ${
                enLigne ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {enLigne ? "● En ligne" : "● Hors-ligne"}
            </span>
          </div>

          <div className="text-center mt-6">
            <div className="text-4xl">👑</div>
            <h1 className="text-2xl font-black mt-2">WENZE — DG PRIVÉ</h1>
            <p className="text-xs text-gray-400 mt-1">
              Double authentification : Code PIN + Confirmation Telegram
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void connexionDG();
            }}
            className="mt-6 space-y-4"
          >
            <div>
              <label className="text-xs font-bold text-gray-300">
                Code PIN Direction Générale
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="••••"
                className="w-full mt-1.5 bg-[#0F1115] border border-white/15 rounded-2xl px-4 py-3.5 text-center text-xl tracking-[0.4em] font-black focus:outline-none focus:border-orange-500"
              />
            </div>

            <button
              type="submit"
              disabled={loadingAuth || envoiTelegramEnCours}
              className="w-full bg-[#FF6B00] hover:bg-orange-500 text-black font-black py-3.5 rounded-2xl transition disabled:opacity-50"
            >
              {loadingAuth || envoiTelegramEnCours
                ? "Vérification en cours..."
                : "🔐 Déverrouiller & Recevoir Code Telegram"}
            </button>
          </form>

          {toast && (
            <div className="mt-4 bg-white/10 border border-white/15 rounded-xl p-3 text-center text-xs font-bold">
              {toast}
            </div>
          )}
        </div>

        {showTelegramModal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
            <div className="w-full max-w-[380px] bg-[#181B22] border border-white/15 rounded-3xl p-6">
              <h2 className="text-lg font-black">📲 Confirmation Telegram</h2>
              <p className="text-xs text-gray-400 mt-1">
                Saisis le code à 6 chiffres envoyé par ton bot Telegram WENZE.
              </p>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={codeTelegram}
                onChange={(e) =>
                  setCodeTelegram(e.target.value.replace(/\D/g, ""))
                }
                placeholder="000000"
                className="w-full mt-4 bg-[#0F1115] border border-white/20 rounded-2xl px-4 py-3 text-center text-2xl tracking-[0.35em] font-black"
              />
              <div className="flex gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowTelegramModal(false);
                    setCodeTelegram("");
                  }}
                  className="flex-1 bg-white/10 py-3 rounded-xl text-xs font-bold"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={envoiTelegramEnCours}
                  onClick={() => void validerCodeTelegram()}
                  className="flex-1 bg-[#FF6B00] text-black py-3 rounded-xl text-xs font-black"
                >
                  Valider le code
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===== FILTRES DE RECHERCHE =====
  const q = recherche.trim().toLowerCase();
  const membresFiltres = membres.filter(
    (m) =>
      !q ||
      String(m.nom || "").toLowerCase().includes(q) ||
      String(m.code_pro || "").toLowerCase().includes(q) ||
      String(m.commune || "").toLowerCase().includes(q) ||
      String(m.province || "").toLowerCase().includes(q) ||
      String(m.telephone || "").includes(q)
  );
  const boutiquesFiltrees = boutiques.filter(
    (b) =>
      !q ||
      String(b.nomEtablissement || b.nom || "").toLowerCase().includes(q) ||
      String(b.commune || "").toLowerCase().includes(q) ||
      String(b.province || "").toLowerCase().includes(q) ||
      String(b.telephone || "").includes(q)
  );
  const clientsFiltres = clients.filter(
    (c) =>
      !q ||
      String(c.nom || "").toLowerCase().includes(q) ||
      String(c.commune || "").toLowerCase().includes(q) ||
      String(c.province || "").toLowerCase().includes(q) ||
      String(c.telephone || "").includes(q)
  );
  const paiementsFiltres = paiements.filter((p) => {
    const matchType =
      filtreType === "TOUS" ||
      (filtreType === "EN_ATTENTE" && !estPaye(p)) ||
      typePaiement(p) === filtreType;
    const matchQ =
      !q ||
      String(p.id || "").toLowerCase().includes(q) ||
      String(p.reference || "").toLowerCase().includes(q);
    return matchType && matchQ;
  });

  const fluxFiltre = dgFluxLocal.filter((ev: any) => {
    const okCat = filtreFlux === "TOUS" || ev.categorie === filtreFlux;
    const okQ =
      !q ||
      String(ev.resume || "").toLowerCase().includes(q) ||
      String(ev.categorie || "").toLowerCase().includes(q);
    return okCat && okQ;
  });

  const policeStyle =
    design.font === "serif"
      ? "font-serif"
      : design.font === "mono"
      ? "font-mono"
      : "font-sans";

  return (
    <div
      style={{
        backgroundColor: design.fond,
        color: design.texte,
      }}
      className={`min-h-screen pb-24 transition-colors ${policeStyle}`}
    >
      {/* BARRE SUPERIEURE EXÉCUTIVE */}
      <header className="sticky top-0 z-30 bg-[#111318] text-white px-4 py-3 shadow-md">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-black text-base tracking-tight">
                👑 {config.title || "WENZE"} — BUREAU DG
              </span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  enLigne
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-red-500/20 text-red-300"
                }`}
              >
                {enLigne ? "EN LIGNE" : "HORS-LIGNE"}
              </span>
              {latenceMs !== null && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-sky-300">
                  ⚡ {latenceMs} ms
                </span>
              )}
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300">
                📡 {dgFluxLocal.length} flux
              </span>
            </div>
            <p className="text-[11px] text-gray-400">
              1 USD = {tauxCDF.toLocaleString("fr-FR")} CDF • Comm. Amb :{" "}
              {commissionAmb}% • Kinshasa :{" "}
              {COMMUNES_KIN.length - zonesSansSuperviseur.length}/
              {COMMUNES_KIN.length} • RDC : {provincesCouvertesRDC}/26 prov.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void charger()}
              className="bg-white/10 hover:bg-white/20 px-3 py-2 rounded-xl text-xs font-bold"
              title="Actualiser"
            >
              🔄
            </button>
            <button
              type="button"
              onClick={() => void verrouillerBureauDG()}
              className="bg-red-500/20 hover:bg-red-500/30 text-red-300 px-3 py-2 rounded-xl text-xs font-black"
            >
              🔒 Verrouiller
            </button>
          </div>
        </div>

        {/* NAVIGATION ONGLETS */}
        <nav className="max-w-5xl mx-auto flex gap-1.5 overflow-x-auto pt-3 pb-1 no-scrollbar">
          {ONGLETS.map((tab) => (
            <button
              key={tab}
              id={"onglet-" + tab}
              type="button"
              onClick={() => setOnglet(tab)}
              style={
                onglet === tab
                  ? { backgroundColor: design.main, color: "#FFFFFF" }
                  : undefined
              }
              className={`px-3 py-1.5 rounded-full text-xs font-black whitespace-nowrap transition ${
                onglet === tab
                  ? ""
                  : "bg-white/10 text-gray-300 hover:bg-white/20"
              }`}
            >
              {tab}
              {tab === "CONTROLE" && dgFluxLocal.length > 0
                ? ` (${dgFluxLocal.length})`
                : ""}
              {tab === "PAIEMENTS" && paiementsEnAttente.length > 0
                ? ` (${paiementsEnAttente.length})`
                : ""}
              {tab === "FILE" && fileAttente.length > 0
                ? ` (${fileAttente.length})`
                : ""}
            </button>
          ))}
        </nav>
      </header>

      {/* TOAST */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-black text-white px-4 py-3 rounded-2xl shadow-xl text-xs font-black">
          {toast}
        </div>
      )}

      <main className="max-w-5xl mx-auto p-4 space-y-4">
        {/* BARRE DE RECHERCHE GLOBALE */}
        <div className="flex gap-2">
          <input
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="🔍 Rechercher membre, code pro, boutique, commune, province, téléphone, événement..."
            style={{ backgroundColor: design.surface, borderRadius: design.radius }}
            className="flex-1 border border-gray-200 px-4 py-2.5 text-xs font-medium"
          />
          {recherche && (
            <button
              type="button"
              onClick={() => setRecherche("")}
              className="bg-gray-200 px-3 rounded-2xl text-xs font-bold"
            >
              ✕
            </button>
          )}
        </div>

        {/* ===== 1. DASHBOARD EXÉCUTIF ===== */}
        {onglet === "DASH" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="font-black text-base">
                📊 Pilotage, Contrôle &amp; Consommation Serveur
              </h2>
              <div className="flex gap-1 bg-white p-1 rounded-xl border">
                {["JOUR", "SEMAINE", "MOIS", "ANNEE", "TOUT"].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriodeStats(p)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black ${
                      periodeStats === p
                        ? "bg-black text-white"
                        : "text-gray-600"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-4 border"
              >
                <p className="text-[11px] text-gray-500 font-bold">
                  Revenu Total (CDF)
                </p>
                <p className="text-lg font-black mt-1">
                  {revenuWenze.toLocaleString("fr-FR")} FC
                </p>
                <p className="text-[11px] text-emerald-600 font-bold mt-0.5">
                  Période : {ventesPeriode.toLocaleString("fr-FR")} FC
                </p>
              </div>

              <div
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-4 border"
              >
                <p className="text-[11px] text-gray-500 font-bold">
                  Bénéfice Net WENZE
                </p>
                <p className="text-lg font-black text-emerald-700 mt-1">
                  {benefice.toLocaleString("fr-FR")} FC
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Comm. versées :{" "}
                  {totalCommissionsValidees.toLocaleString("fr-FR")} FC
                </p>
              </div>

              <div
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-4 border"
              >
                <p className="text-[11px] text-gray-500 font-bold">
                  Réseau RDC ({provincesCouvertesRDC}/26 prov.)
                </p>
                <p className="text-lg font-black mt-1">
                  {boutiques.length} Boutiques • {clients.length} Clients
                </p>
                <p className="text-[11px] text-orange-600 font-bold mt-0.5">
                  +{boutiquesPeriode.length} bout. / +{clientsPeriode.length}{" "}
                  cli. ({periodeStats})
                </p>
              </div>

              <div
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-4 border"
              >
                <p className="text-[11px] text-gray-500 font-bold">
                  Force Terrain &amp; Alertes
                </p>
                <p className="text-lg font-black mt-1">
                  {sup.length} Sup • {amb.length} Amb
                </p>
                <p className="text-[11px] text-red-600 font-bold mt-0.5">
                  {paiementsEnAttente.length} paie. attente •{" "}
                  {boutiquesCachees.length} dettes
                </p>
              </div>
            </div>

            {/* CONSOMMATION SERVEUR */}
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider">
                  🖥️ Statistiques Consommation Serveur &amp; Contrôle Flux
                </h3>
                <span className="text-[11px] font-bold text-gray-500">
                  {derniereSyncAt
                    ? `Dernière synchro : ${derniereSyncAt}`
                    : "En attente de synchro"}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="bg-gray-50/80 text-gray-900 p-3 rounded-xl border">
                  <span className="text-[11px] text-gray-500 block">
                    Latence Réponse Serveur
                  </span>
                  <b className="text-base font-black text-sky-700">
                    {latenceMs !== null ? `${latenceMs} ms` : "—"}
                  </b>
                  <span className="text-[10px] text-gray-400 block">
                    Poller auto : 15s + Realtime
                  </span>
                </div>

                <div className="bg-gray-50/80 text-gray-900 p-3 rounded-xl border">
                  <span className="text-[11px] text-gray-500 block">
                    Requêtes &amp; Erreurs Session
                  </span>
                  <b className="text-base font-black">{nbRequetesSync} req.</b>
                  <span
                    className={`text-[10px] font-bold block ${
                      nbErreursSync > 0 ? "text-red-600" : "text-emerald-600"
                    }`}
                  >
                    {nbErreursSync} erreur(s) détectée(s)
                  </span>
                </div>

                <div className="bg-gray-50/80 text-gray-900 p-3 rounded-xl border">
                  <span className="text-[11px] text-gray-500 block">
                    Volume Lignes &amp; Estimation DB
                  </span>
                  <b className="text-base font-black">
                    {totalEnregistrementsServeur} lignes
                  </b>
                  <span className="text-[10px] text-gray-500 block">
                    ~{volumeEstimeKo} Ko payload cumulé
                  </span>
                </div>

                <div className="bg-gray-50/80 text-gray-900 p-3 rounded-xl border">
                  <span className="text-[11px] text-gray-500 block">
                    Cache Local &amp; File Hors-Ligne
                  </span>
                  <b className="text-base font-black">{stockageLocalKo} Ko</b>
                  <span className="text-[10px] text-amber-700 font-bold block">
                    {fileAttente.length} opération(s) en file
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===== 2. CONTRÔLE TEMPS RÉEL (wenze_dg_controle + PUBLICATIONS LOCALES) ===== */}
        {onglet === "CONTROLE" && (
          <div className="space-y-4">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="font-black text-sm">
                  📡 Flux Direct wenze_dg_controle ({fluxFiltre.length})
                </h2>
                <div className="flex flex-wrap gap-1">
                  {["TOUS", "compte", "publication", "boutique", "paiement", "moderation"].map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setFiltreFlux(cat)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                          filtreFlux === cat
                            ? "bg-black text-white"
                            : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {cat}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="space-y-2 max-h-80 overflow-y-auto">
                {fluxFiltre.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    Aucun événement enregistré dans wenze_dg_controle pour ce filtre.
                  </p>
                ) : (
                  fluxFiltre.map((ev: any) => (
                    <div
                      key={ev.id}
                      className="border rounded-xl p-2.5 text-xs flex justify-between items-start gap-2"
                    >
                      <div>
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-orange-100 text-orange-800 mr-2">
                          {ev.categorie}
                        </span>
                        <b>{ev.resume}</b>
                        {ev.montantUSD ? (
                          <span className="ml-2 text-emerald-700 font-bold">
                            ({usd(Number(ev.montantUSD))} / {ev.montantCDF || ""})
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[10px] text-gray-400 whitespace-nowrap">
                        {ev.date
                          ? new Date(ev.date).toLocaleTimeString("fr-FR")
                          : ""}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h3 className="font-black text-sm">
                🛒 Contrôle Direct Publications &amp; Vente Flash ({annoncesLocales.length})
              </h3>
              <div className="space-y-2">
                {annoncesLocales.slice(0, 20).map((a: any) => {
                  const estVisible =
                    a.is_visible !== false &&
                    a.is_public !== false &&
                    !a.masque;
                  const estFlash = Boolean(
                    a.venteFlash || a.flashSale || a.isFlash || a.flash
                  );
                  return (
                    <div
                      key={a.id}
                      className="border rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <b>{a.titre || "Publication"}</b> •{" "}
                        <span className="font-bold text-orange-600">
                          {usd(Number(a.prixUSD ?? a.prix ?? 0))} (
                          {toCDFString(Number(a.prixUSD ?? a.prix ?? 0))})
                        </span>
                        <p className="text-[11px] text-gray-500">
                          {a.province || "Kinshasa"}
                          {a.commune ? ` • ${a.commune}` : ""} •{" "}
                          {estVisible ? "Visible" : "Masquée"}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            basculerFlashAnnonceLocale(
                              String(a.id),
                              !estFlash
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                            estFlash
                              ? "bg-amber-400 text-black"
                              : "bg-gray-100 text-gray-800"
                          }`}
                        >
                          {estFlash ? "⚡ Flash ON" : "⚡ Flash"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            basculerVisibiliteAnnonceLocale(
                              String(a.id),
                              !estVisible
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                            estVisible
                              ? "bg-red-100 text-red-700"
                              : "bg-emerald-600 text-white"
                          }`}
                        >
                          {estVisible ? "Masquer" : "Publier"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ===== 3. MEMBRES ===== */}
        {onglet === "MEMBRES" && (
          <div className="space-y-4">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h2 className="font-black text-sm">
                ➕ Créer un Superviseur ou Ambassadeur (RDC)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
                <input
                  value={nomNouveau}
                  onChange={(e) => setNomNouveau(e.target.value)}
                  placeholder="Nom complet"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <input
                  value={telNouveau}
                  onChange={(e) => setTelNouveau(e.target.value)}
                  placeholder="WhatsApp (+243...)"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <select
                  value={provinceNouveau}
                  onChange={(e) => setProvinceNouveau(e.target.value)}
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                >
                  {PROVINCES_RDC.map((pr) => (
                    <option key={pr} value={pr}>
                      {pr}
                    </option>
                  ))}
                </select>
                <select
                  value={communeNouveau}
                  onChange={(e) => setCommuneNouveau(e.target.value)}
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                >
                  {COMMUNES_KIN.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={roleNouveau}
                  onChange={(e) => setRoleNouveau(e.target.value)}
                  className="border rounded-xl px-3 py-2 text-xs font-bold text-gray-900 bg-white"
                >
                  <option value="SUPERVISEUR">SUPERVISEUR</option>
                  <option value="AMBASSADEUR">AMBASSADEUR</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => void creerMembre(false)}
                style={{ backgroundColor: design.btn }}
                className="text-white px-4 py-2.5 rounded-xl text-xs font-black"
              >
                Créer &amp; Générer Code Pro
              </button>
            </div>

            {statsSel && membreSelectionne && (
              <div className="bg-orange-50 border border-orange-200 text-gray-900 p-4 rounded-2xl">
                <div className="flex justify-between items-center">
                  <h3 className="font-black text-sm">
                    📈 Performance : {membreSelectionne.nom} (
                    {membreSelectionne.code_pro})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setMembreSelectionne(null)}
                    className="text-xs font-bold underline"
                  >
                    Fermer
                  </button>
                </div>
                <p className="text-xs mt-2">
                  Boutiques : <b>{statsSel.boutiques.length}</b> (validées :{" "}
                  {statsSel.boutiquesValidees}) • Clients :{" "}
                  <b>{statsSel.clients.length}</b> • Ventes :{" "}
                  <b>{statsSel.ventes.toLocaleString("fr-FR")} FC</b> •
                  Commission :{" "}
                  <b>{statsSel.commission.toLocaleString("fr-FR")} FC</b> •
                  Points Tombola : <b>{statsSel.pts.total}</b>
                </p>
              </div>
            )}

            <div className="space-y-2">
              {membresFiltres.map((m) => (
                <div
                  key={m.id}
                  style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                  className="p-3.5 border flex flex-wrap items-center justify-between gap-2"
                >
                  <div
                    onClick={() => setMembreSelectionne(m)}
                    className="cursor-pointer"
                  >
                    <p className="font-black text-xs">
                      {m.nom}{" "}
                      <span className="text-orange-600">({m.code_pro})</span>
                    </p>
                    <p className="text-[11px] opacity-75">
                      {m.role} • {m.commune} ({m.province || "RDC"}) •{" "}
                      {m.telephone} • Statut : <b>{m.statut}</b>
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void changerStatutMembre(m, "ACTIF")}
                      className="bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-lg text-[11px] font-bold"
                    >
                      Activer
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setShowSuspendModal({ table: "membres", item: m })
                      }
                      className="bg-red-100 text-red-700 px-2.5 py-1 rounded-lg text-[11px] font-bold"
                    >
                      Suspendre
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===== 4. BOUTIQUES ===== */}
        {onglet === "BOUTIQUES" && (
          <div className="space-y-2">
            <h2 className="font-black text-sm">
              🏪 Boutiques ({boutiquesFiltrees.length})
            </h2>
            {boutiquesFiltrees.map((b) => (
              <div
                key={b.id}
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-3.5 border flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <p className="font-black text-xs">
                    {b.nomEtablissement || b.nom || "Boutique"}
                  </p>
                  <p className="text-[11px] opacity-75">
                    {b.commune} ({b.province || "RDC"}) •{" "}
                    {b.telephone || b.whatsapp} • Statut : <b>{b.statut}</b>
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void validerBoutique(b)}
                    className="bg-emerald-600 text-white px-3 py-1.5 rounded-xl text-[11px] font-bold"
                  >
                    Valider
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setShowSuspendModal({ table: "boutiques", item: b })
                    }
                    className="bg-red-100 text-red-700 px-3 py-1.5 rounded-xl text-[11px] font-bold"
                  >
                    Suspendre
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ===== 5. CLIENTS ===== */}
        {onglet === "CLIENTS" && (
          <div className="space-y-2">
            <h2 className="font-black text-sm">
              👥 Clients ({clientsFiltres.length})
            </h2>
            {clientsFiltres.map((c) => (
              <div
                key={c.id}
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-3.5 border flex items-center justify-between"
              >
                <div>
                  <p className="font-black text-xs">{c.nom || "Client"}</p>
                  <p className="text-[11px] opacity-75">
                    {c.commune} ({c.province || "RDC"}) • {c.telephone} •
                    Statut : <b>{c.statut}</b>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setShowSuspendModal({ table: "clients", item: c })
                  }
                  className="bg-red-100 text-red-700 px-3 py-1.5 rounded-xl text-[11px] font-bold"
                >
                  Suspendre
                </button>
              </div>
            ))}
          </div>
        )}

        {/* ===== 6. PAIEMENTS & COMMISSIONS ===== */}
        {onglet === "PAIEMENTS" && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {[
                "TOUS",
                "EN_ATTENTE",
                "PREMIER",
                "OCCASIONNELLE",
                "RENOUVELLEMENT",
              ].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFiltreType(f)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black ${
                    filtreType === f ? "bg-black text-white" : "bg-white border text-gray-900"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {paiementsFiltres.map((p) => (
                <div
                  key={p.id}
                  style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                  className="p-3.5 border flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-black text-xs">
                      {Number(p.montant || 0).toLocaleString("fr-FR")} CDF —{" "}
                      {typePaiement(p)}
                    </p>
                    <p className="text-[11px] opacity-75">
                      Statut : <b>{p.statut}</b> • Réf : {p.reference || p.id}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    {p.preuve_url && (
                      <button
                        type="button"
                        onClick={() => setShowPreuve(p)}
                        className="bg-gray-100 text-gray-900 px-3 py-1.5 rounded-xl text-[11px] font-bold"
                      >
                        Preuve
                      </button>
                    )}
                    {!estPaye(p) && (
                      <button
                        type="button"
                        onClick={() => void validerPaiement(p)}
                        className="bg-emerald-600 text-white px-3 py-1.5 rounded-xl text-[11px] font-black"
                      >
                        Valider Paiement
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {commissions.length > 0 && (
              <div className="space-y-2 pt-2">
                <h3 className="font-black text-xs">
                  💸 Commissions Ambassadeurs ({commissions.length})
                </h3>
                {commissions.map((c) => (
                  <div
                    key={c.id}
                    style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                    className="p-3 border flex items-center justify-between"
                  >
                    <div className="text-xs">
                      <b>
                        {Number(c.montant_commission_cdf || 0).toLocaleString(
                          "fr-FR"
                        )}{" "}
                        FC
                      </b>{" "}
                      — {c.ambassadeur_code || c.ambassadeur_whatsapp} (
                      {c.statut})
                    </div>
                    {c.statut === "EN_ATTENTE" && (
                      <button
                        type="button"
                        onClick={() => void validerCommission(c, "VALIDEE")}
                        className="bg-black text-white px-3 py-1 rounded-xl text-[11px] font-bold"
                      >
                        Valider
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ===== 7. TARIFS OFFICIELS (lib/paiement.ts) MODIFIABLES EN DIRECT ===== */}
        {onglet === "TARIFS" && (
          <div className="space-y-4">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="font-black text-sm">
                    💵 Grille Tarifaire lib/paiement.ts (Modifiable en direct)
                  </h2>
                  <p className="text-[11px] opacity-75">
                    0 % commission • Max {grilleTarifs.maxAnnoncesActives} actives •
                    Freemium : {grilleTarifs.freemium.maxImages} img /{" "}
                    {grilleTarifs.freemium.dureeJours}j
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={reinitialiserTarifs}
                    className="bg-gray-100 text-gray-900 px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    ↺ Réinitialiser
                  </button>
                  <button
                    type="button"
                    onClick={() => void sauvegarderParametres()}
                    style={{ backgroundColor: design.btn }}
                    className="text-white px-4 py-2 rounded-xl text-xs font-black"
                  >
                    Enregistrer Tarifs
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-[11px] font-bold">
                    Taux 1 USD → CDF actif
                  </label>
                  <input
                    type="number"
                    value={tauxCDF}
                    onChange={(e) => {
                      const v = Math.max(1, Number(e.target.value || 2300));
                      setTauxCDF(v);
                      appliquerConfigTarifsDG(
                        { ...grilleTarifs.config, tauxCDF: v },
                        false
                      );
                      setGrilleTarifs(getGrilleTarifaireComplete());
                    }}
                    className="w-full mt-1 border rounded-xl px-3 py-2 text-xs font-black text-gray-900 bg-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold">
                    Commission Ambassadeur (%)
                  </label>
                  <input
                    type="number"
                    value={commissionAmb}
                    onChange={(e) => setCommissionAmb(Number(e.target.value))}
                    className="w-full mt-1 border rounded-xl px-3 py-2 text-xs font-black text-gray-900 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* PALIERS ABONNEMENT */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {grilleTarifs.paliers.map((p: any) => {
                const pid = p.id as PalierId;
                const d1 = p.durees.find((x: any) => x.id === "1j");
                const d7 = p.durees.find((x: any) => x.id === "7j");
                const d30 = p.durees.find((x: any) => x.id === "30j");
                return (
                  <div
                    key={pid}
                    style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                    className="p-4 border space-y-2.5"
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-black text-sm">
                        {p.badge} {p.nom}
                      </span>
                      <span className="text-[11px] font-bold text-orange-600">
                        {usd(d30?.prixUSD ?? p.prixUSD)} / 30j
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <label className="text-[10px] font-bold">1j ($)</label>
                        <input
                          type="number"
                          step="0.1"
                          value={d1?.prixUSD ?? 0}
                          onChange={(e) =>
                            modifierPrixPalierLocal(pid, "1j", e.target.value)
                          }
                          className="w-full border rounded-lg px-2 py-1.5 text-xs font-bold text-gray-900 bg-white mt-0.5"
                        />
                        <span className="text-[9px] opacity-70 block mt-0.5">
                          {toCDFString(d1?.prixUSD ?? 0)}
                        </span>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold">7j ($)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={d7?.prixUSD ?? 0}
                          onChange={(e) =>
                            modifierPrixPalierLocal(pid, "7j", e.target.value)
                          }
                          className="w-full border rounded-lg px-2 py-1.5 text-xs font-bold text-gray-900 bg-white mt-0.5"
                        />
                        <span className="text-[9px] opacity-70 block mt-0.5">
                          {toCDFString(d7?.prixUSD ?? 0)}
                        </span>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold">30j ($)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={d30?.prixUSD ?? 0}
                          onChange={(e) =>
                            modifierPrixPalierLocal(pid, "30j", e.target.value)
                          }
                          className="w-full border rounded-lg px-2 py-1.5 text-xs font-bold text-gray-900 bg-white mt-0.5"
                        />
                        <span className="text-[9px] opacity-70 block mt-0.5">
                          {toCDFString(d30?.prixUSD ?? 0)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t">
                      <div>
                        <label className="text-[10px] font-bold">Img max</label>
                        <input
                          type="number"
                          value={p.imagesMax}
                          onChange={(e) =>
                            modifierQuotaPalierLocal(
                              pid,
                              "imagesMax",
                              e.target.value
                            )
                          }
                          className="w-full border rounded-lg px-2 py-1 text-xs text-gray-900 bg-white mt-0.5"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold">Vidéos</label>
                        <input
                          type="number"
                          value={p.videoCount}
                          onChange={(e) =>
                            modifierQuotaPalierLocal(
                              pid,
                              "videoCount",
                              e.target.value
                            )
                          }
                          className="w-full border rounded-lg px-2 py-1 text-xs text-gray-900 bg-white mt-0.5"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold">Durée (s)</label>
                        <input
                          type="number"
                          value={p.videoSecondes}
                          onChange={(e) =>
                            modifierQuotaPalierLocal(
                              pid,
                              "videoSecondes",
                              e.target.value
                            )
                          }
                          className="w-full border rounded-lg px-2 py-1 text-xs text-gray-900 bg-white mt-0.5"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* BOOSTS OCCASIONNELS */}
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h3 className="font-black text-xs">
                ⚡ Boosts Flash Occasionnels (Modifiables en direct)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {grilleTarifs.occasionnel.map((o: any) => (
                  <div key={o.id} className="border rounded-xl p-3 space-y-1.5">
                    <div className="flex justify-between items-center text-xs font-black">
                      <span>
                        {o.badge} {o.label}
                      </span>
                      <span className="text-orange-600">{usd(o.prixUSD)}</span>
                    </div>
                    <p className="text-[10px] opacity-75">{o.usage}</p>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.1"
                        value={o.prixUSD}
                        onChange={(e) =>
                          modifierPrixOccLocal(o.id, e.target.value)
                        }
                        className="w-24 border rounded-lg px-2 py-1 text-xs font-bold text-gray-900 bg-white"
                      />
                      <span className="text-[11px] font-bold">
                        $ • {toCDFString(o.prixUSD)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ===== 8. ANNONCES & DIFFUSION ===== */}
        {onglet === "ANNONCES" && (
          <div className="space-y-4">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h2 className="font-black text-sm">
                📢 Diffuser une note ou alerte interne
              </h2>
              <input
                value={titreAnnonce}
                onChange={(e) => setTitreAnnonce(e.target.value)}
                placeholder="Titre de l'annonce"
                className="w-full border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
              />
              <textarea
                value={msgAnnonce}
                onChange={(e) => setMsgAnnonce(e.target.value)}
                placeholder="Message..."
                rows={3}
                className="w-full border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
              />
              <div className="flex flex-wrap gap-2">
                <select
                  value={cibleAnnonce}
                  onChange={(e) => setCibleAnnonce(e.target.value)}
                  className="border rounded-xl px-3 py-2 text-xs font-bold text-gray-900 bg-white"
                >
                  <option value="TOUS">TOUS</option>
                  <option value="SUPERVISEUR">SUPERVISEURS</option>
                  <option value="AMBASSADEUR">AMBASSADEURS</option>
                  <option value="BOUTIQUE">BOUTIQUES</option>
                </select>
                <input
                  value={personneAnnonce}
                  onChange={(e) => setPersonneAnnonce(e.target.value)}
                  placeholder="Code Pro ciblé (optionnel)"
                  className="flex-1 border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <button
                  type="button"
                  onClick={() => void publierAnnonceDG()}
                  style={{ backgroundColor: design.btn }}
                  className="text-white px-4 py-2 rounded-xl text-xs font-black"
                >
                  Envoyer
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {annonces.map((a) => (
                <div
                  key={a.id}
                  style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                  className="p-3 border text-xs"
                >
                  <b>{a.titre || "Annonce"}</b> —{" "}
                  <span className="opacity-70">{a.statut || "ACTIVE"}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===== 9. TOMBOLA & ANTI-TRICHE ===== */}
        {onglet === "TOMBOLA" && (
          <div className="space-y-4">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-black text-sm">
                  🎁 Tombola ({tombolaCfg.statut || "FERMEE"})
                </h2>
                {tempsTombola && (
                  <span className="text-xs font-black text-orange-600">
                    ⏱ {tempsTombola}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  value={tombolaCfg.lot || ""}
                  onChange={(e) =>
                    setTombolaCfg({ ...tombolaCfg, lot: e.target.value })
                  }
                  placeholder="Lot à gagner"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <input
                  type="number"
                  value={tombolaCfg.plafond || 100}
                  onChange={(e) =>
                    setTombolaCfg({
                      ...tombolaCfg,
                      plafond: Number(e.target.value),
                    })
                  }
                  placeholder="Plafond points"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <input
                  type="number"
                  value={tombolaCfg.duree_jours || 7}
                  onChange={(e) =>
                    setTombolaCfg({
                      ...tombolaCfg,
                      duree_jours: Number(e.target.value),
                    })
                  }
                  placeholder="Durée (jours)"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void piloterTombola(true)}
                  className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-black"
                >
                  🚀 Lancer Tombola
                </button>
                <button
                  type="button"
                  onClick={() => void piloterTombola(false)}
                  className="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-black"
                >
                  🛑 Clôturer
                </button>
              </div>
            </div>

            {suspectsTombola.length > 0 && (
              <div className="bg-red-50 border border-red-200 text-red-900 p-4 rounded-2xl">
                <h3 className="font-black text-xs text-red-800">
                  🚨 Anti-triche : {suspectsTombola.length} compte(s) avec
                  numéro en doublon
                </h3>
                {suspectsTombola.map((s) => (
                  <p key={s.id} className="text-[11px] text-red-700 mt-1">
                    • {s.nom} ({s.code}) — {s.telephone}
                  </p>
                ))}
              </div>
            )}

            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-2"
            >
              <h3 className="font-black text-xs">
                🏆 Classement ({classement.length} participants)
              </h3>
              {classement.slice(0, 20).map((p, idx) => (
                <div
                  key={p.code}
                  className="flex justify-between text-xs border-b py-1.5"
                >
                  <span>
                    #{idx + 1} <b>{p.nom}</b> ({p.commune || "RDC"})
                  </span>
                  <span className="font-black text-orange-600">
                    {p.pts.total} pts
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===== 10. DETTES & FREEMIUM DÉPASSÉ ===== */}
        {onglet === "DETTES" && (
          <div className="space-y-2">
            <h2 className="font-black text-sm">
              ⚠️ Boutiques hors période Freemium ({boutiquesCachees.length})
            </h2>
            {boutiquesCachees.map((b) => (
              <div
                key={b.id}
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-3.5 border flex items-center justify-between"
              >
                <div>
                  <p className="font-black text-xs">
                    {b.nomEtablissement || b.nom}
                  </p>
                  <p className="text-[11px] opacity-75">
                    {b.commune} ({b.province || "RDC"}) • {b.telephone}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setShowSuspendModal({ table: "boutiques", item: b })
                  }
                  className="bg-red-600 text-white px-3 py-1.5 rounded-xl text-[11px] font-bold"
                >
                  Restreindre
                </button>
              </div>
            ))}
          </div>
        )}

        {/* ===== 11. LOGISTIQUE & ZONES KINSHASA / RDC ===== */}
        {onglet === "ZONES" && (
          <div className="space-y-3">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border"
            >
              <h2 className="font-black text-sm">
                🗺️ Maillage Logistique RDC ({provincesCouvertesRDC}/26
                provinces) • Kinshasa ({COMMUNES_KIN.length} communes)
              </h2>
              <p className="text-xs opacity-75 mt-1">
                Communes sans superviseur actif :{" "}
                <b className="text-red-600">{zonesSansSuperviseur.length}</b>
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {statsZones.map((z) => (
                <div
                  key={z.commune}
                  style={{
                    backgroundColor: z.couverte ? design.surface : "#FFFBEB",
                    borderRadius: design.radius,
                  }}
                  className="p-3.5 border text-gray-900"
                >
                  <div className="flex justify-between items-center">
                    <span className="font-black text-xs">{z.commune}</span>
                    <span className="text-[11px] font-bold">
                      {z.couverte
                        ? `👑 ${z.superviseurs[0]?.nom}`
                        : "⚠️ Sans superviseur"}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-600 mt-1">
                    Ambassadeurs : {z.ambassadeurs.length} • Boutiques :{" "}
                    {z.boutiques.length} • Clients : {z.clients.length}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===== 12. FILE D'ATTENTE HORS-LIGNE ===== */}
        {onglet === "FILE" && (
          <div
            style={{ backgroundColor: design.surface, borderRadius: design.radius }}
            className="p-4 border space-y-3"
          >
            <div className="flex justify-between items-center">
              <h2 className="font-black text-sm">
                📴 File Hors-Ligne ({fileAttente.length})
              </h2>
              {fileAttente.length > 0 && (
                <button
                  type="button"
                  onClick={() => void synchroniserFileAttente()}
                  style={{ backgroundColor: design.btn }}
                  className="text-white px-3 py-1.5 rounded-xl text-xs font-black"
                >
                  Synchroniser maintenant
                </button>
              )}
            </div>
            {fileAttente.length === 0 ? (
              <p className="text-xs opacity-70">
                Aucune opération en attente de synchronisation.
              </p>
            ) : (
              fileAttente.map((item) => (
                <div key={item.id} className="border rounded-xl p-2.5 text-xs">
                  <b>{item.type}</b> — {item.date}
                </div>
              ))
            )}
          </div>
        )}

        {/* ===== 13. PUB & STUDIO DESIGN DYNAMIQUE ===== */}
        {onglet === "PUB_DESIGN" && (
          <div className="space-y-4">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h2 className="font-black text-sm">
                🎨 Studio Design Dynamique (Thème, Fond, Couleurs &amp; Police)
              </h2>

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    {
                      id: "clair",
                      label: "☀️ Thème Clair",
                      fond: "#F5F6F8",
                      surface: "#FFFFFF",
                      texte: "#111827",
                    },
                    {
                      id: "creme",
                      label: "🌾 Thème Crème Wenze",
                      fond: "#FFFBF0",
                      surface: "#FFFFFF",
                      texte: "#111827",
                    },
                    {
                      id: "sombre",
                      label: "🌙 Thème Sombre",
                      fond: "#0F1115",
                      surface: "#181B22",
                      texte: "#F9FAFB",
                    },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      enregistrerDesignLocal({
                        ...design,
                        theme: preset.id,
                        fond: preset.fond,
                        surface: preset.surface,
                        texte: preset.texte,
                      })
                    }
                    className={`px-3 py-2 rounded-xl text-xs font-black border ${
                      design.theme === preset.id
                        ? "ring-2 ring-orange-500 border-orange-500"
                        : ""
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1 text-xs">
                <div>
                  <label className="text-[11px] font-bold block mb-1">
                    Couleur de fond
                  </label>
                  <input
                    type="color"
                    value={design.fond}
                    onChange={(e) =>
                      enregistrerDesignLocal({ ...design, fond: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border cursor-pointer"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold block mb-1">
                    Couleur cartes
                  </label>
                  <input
                    type="color"
                    value={design.surface}
                    onChange={(e) =>
                      enregistrerDesignLocal({
                        ...design,
                        surface: e.target.value,
                      })
                    }
                    className="w-full h-10 rounded-xl border cursor-pointer"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold block mb-1">
                    Couleur principale
                  </label>
                  <input
                    type="color"
                    value={design.main}
                    onChange={(e) =>
                      enregistrerDesignLocal({ ...design, main: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border cursor-pointer"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold block mb-1">
                    Couleur boutons
                  </label>
                  <input
                    type="color"
                    value={design.btn}
                    onChange={(e) =>
                      enregistrerDesignLocal({ ...design, btn: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs">
                <div>
                  <label className="text-[11px] font-bold block mb-1">
                    Arrondi des cartes
                  </label>
                  <select
                    value={design.radius}
                    onChange={(e) =>
                      enregistrerDesignLocal({
                        ...design,
                        radius: e.target.value as DesignConfigDG["radius"],
                      })
                    }
                    className="w-full border rounded-xl px-3 py-2 text-xs font-bold text-gray-900 bg-white"
                  >
                    <option value="12px">Compact (12px)</option>
                    <option value="16px">Moderne (16px)</option>
                    <option value="24px">Arrondi (24px)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold block mb-1">
                    Typographie
                  </label>
                  <select
                    value={design.font}
                    onChange={(e) =>
                      enregistrerDesignLocal({
                        ...design,
                        font: e.target.value as DesignConfigDG["font"],
                      })
                    }
                    className="w-full border rounded-xl px-3 py-2 text-xs font-bold text-gray-900 bg-white"
                  >
                    <option value="sans">Sans-Serif</option>
                    <option value="serif">Serif éditorial</option>
                    <option value="mono">Monospace technique</option>
                  </select>
                </div>
              </div>
            </div>

            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h2 className="font-black text-sm">
                🏷️ Identité &amp; Vitrine Publique
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  value={config.title}
                  onChange={(e) =>
                    setConfig({ ...config, title: e.target.value })
                  }
                  placeholder="Nom plateforme"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <input
                  value={config.whats}
                  onChange={(e) =>
                    setConfig({ ...config, whats: e.target.value })
                  }
                  placeholder="WhatsApp Support"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <input
                  value={config.titreFlashVente}
                  onChange={(e) =>
                    setConfig({ ...config, titreFlashVente: e.target.value })
                  }
                  placeholder="Titre Vente Flash"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
              </div>
              <input
                value={config.slogan}
                onChange={(e) =>
                  setConfig({ ...config, slogan: e.target.value })
                }
                placeholder="Slogan"
                className="w-full border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
              />
              <textarea
                value={config.about}
                onChange={(e) =>
                  setConfig({ ...config, about: e.target.value })
                }
                placeholder="À propos"
                rows={3}
                className="w-full border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
              />
              <button
                type="button"
                onClick={() => void sauvegarderParametres()}
                style={{ backgroundColor: design.btn }}
                className="text-white px-4 py-2.5 rounded-xl text-xs font-black"
              >
                Enregistrer Design &amp; Vitrine
              </button>
            </div>
          </div>
        )}

        {/* ===== 14. PARAMETRES, SÉCURITÉ, TELEGRAM & POLITIQUE ===== */}
        {onglet === "PARAMETRES" && (
          <div className="space-y-4">
            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h2 className="font-black text-sm">
                ⚙️ Paramètres Généraux, Telegram &amp; Politique
              </h2>
              <div>
                <label className="text-[11px] font-bold">
                  Règles de gouvernance &amp; politique interne
                </label>
                <textarea
                  value={politiqueNotes}
                  onChange={(e) => setPolitiqueNotes(e.target.value)}
                  rows={2}
                  className="w-full border rounded-xl px-3 py-2 text-xs mt-1 text-gray-900 bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={alertesTelegramActives}
                    onChange={(e) => setAlertesTelegramActives(e.target.checked)}
                  />
                  Activer les alertes Telegram en temps réel
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void envoyerAlerteTelegram(
                        "Test Alerte Telegram",
                        "La liaison entre WENZE DG Privé et Telegram est opérationnelle.",
                        true
                      )
                    }
                    className="bg-sky-600 text-white px-3 py-2 rounded-xl text-xs font-bold"
                  >
                    📲 Tester Telegram
                  </button>
                  <button
                    type="button"
                    onClick={() => void sauvegarderParametres()}
                    style={{ backgroundColor: design.btn }}
                    className="text-white px-4 py-2 rounded-xl text-xs font-black"
                  >
                    Sauvegarder
                  </button>
                </div>
              </div>
            </div>

            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border space-y-3"
            >
              <h2 className="font-black text-sm">
                🔐 Sécurité : Modifier le PIN DG (validation Telegram requise)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  type="password"
                  value={pinActuel}
                  onChange={(e) => setPinActuel(e.target.value)}
                  placeholder="PIN actuel"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <input
                  type="password"
                  value={nouveauPin}
                  onChange={(e) => setNouveauPin(e.target.value)}
                  placeholder="Nouveau PIN (4-16)"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
                <input
                  type="password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="Confirmer nouveau PIN"
                  className="border rounded-xl px-3 py-2 text-xs text-gray-900 bg-white"
                />
              </div>
              <button
                type="button"
                onClick={() => void changerPinDG()}
                style={{ backgroundColor: design.main }}
                className="text-black px-4 py-2.5 rounded-xl text-xs font-black"
              >
                Changer le PIN DG
              </button>
            </div>

            <div
              style={{ backgroundColor: design.surface, borderRadius: design.radius }}
              className="p-4 border flex flex-wrap items-center justify-between gap-2"
            >
              <div className="text-xs">
                <b>Sauvegarde locale &amp; export</b>
                {derniereSauvegarde && (
                  <p className="text-[11px] opacity-70">
                    Dernière sauvegarde : {derniereSauvegarde}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={exporterSauvegardeJSON}
                className="bg-gray-900 text-white px-4 py-2 rounded-xl text-xs font-bold"
              >
                💾 Exporter JSON
              </button>
            </div>
          </div>
        )}

        {/* ===== 15. JOURNAL D'AUDIT ===== */}
        {onglet === "JOURNAL" && (
          <div className="space-y-2">
            <h2 className="font-black text-sm">
              📜 Journal d&apos;audit DG ({journal.length})
            </h2>
            {journal.map((j, idx) => (
              <div
                key={j.id || idx}
                style={{ backgroundColor: design.surface, borderRadius: design.radius }}
                className="p-3 border text-xs"
              >
                <div className="flex justify-between">
                  <b>{j.action}</b>
                  <span className="text-[11px] opacity-60">
                    {j.created_at
                      ? new Date(j.created_at).toLocaleString("fr-FR")
                      : ""}
                  </span>
                </div>
                <p className="text-[11px] opacity-75 mt-0.5">
                  Cible : {j.cible_type || "-"}{" "}
                  {j.cible_id ? `#${j.cible_id}` : ""}
                </p>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* MODAL TRANSFERT DE ZONE SUPERVISEUR */}
      {showTransfertZone && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white text-gray-900 rounded-3xl p-5 max-w-sm w-full space-y-3">
            <h3 className="font-black text-sm">
              🔄 Transfert de zone — {showTransfertZone.commune}
            </h3>
            <p className="text-xs text-gray-600">
              <b>{showTransfertZone.ancienSup?.nom}</b> supervise déjà cette
              commune. Confirmer le remplacement par{" "}
              <b>{showTransfertZone.nouveauNom}</b> ?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowTransfertZone(null)}
                className="flex-1 bg-gray-100 py-2.5 rounded-xl text-xs font-bold"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void creerMembre(true)}
                className="flex-1 bg-black text-white py-2.5 rounded-xl text-xs font-black"
              >
                Confirmer transfert
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SUSPENSION MOTIVÉE */}
      {showSuspendModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <div className="bg-white text-gray-900 rounded-3xl p-5 max-w-sm w-full space-y-3">
            <h3 className="font-black text-sm">⛔ Suspendre le compte</h3>
            <select
              value={motifSuspension}
              onChange={(e) => setMotifSuspension(e.target.value)}
              className="w-full border rounded-xl px-3 py-2 text-xs"
            >
              <option value="Fausse annonce">Fausse annonce</option>
              <option value="Non-paiement abonnement">
                Non-paiement abonnement
              </option>
              <option value="Fraude / Doublon">Fraude / Doublon</option>
              <option value="AUTRE">Autre motif</option>
            </select>
            {motifSuspension === "AUTRE" && (
              <input
                value={motifSuspensionLibre}
                onChange={(e) => setMotifSuspensionLibre(e.target.value)}
                placeholder="Préciser le motif..."
                className="w-full border rounded-xl px-3 py-2 text-xs"
              />
            )}
            <select
              value={dureeSuspension}
              onChange={(e) => setDureeSuspension(e.target.value)}
              className="w-full border rounded-xl px-3 py-2 text-xs"
            >
              <option value="3">3 jours</option>
              <option value="7">7 jours</option>
              <option value="30">30 jours</option>
              <option value="365">Définitive (365j)</option>
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowSuspendModal(null)}
                className="flex-1 bg-gray-100 py-2.5 rounded-xl text-xs font-bold"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void confirmerSuspension()}
                className="flex-1 bg-red-600 text-white py-2.5 rounded-xl text-xs font-black"
              >
                Suspendre
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PREUVE PAIEMENT */}
      {showPreuve && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
          <div className="bg-white text-gray-900 rounded-3xl p-5 max-w-md w-full space-y-3">
            <h3 className="font-black text-sm">🧾 Preuve de paiement</h3>
            {showPreuve.preuve_url ? (
              <img
                src={showPreuve.preuve_url}
                alt="Preuve de paiement"
                className="w-full max-h-80 object-contain rounded-xl border"
              />
            ) : (
              <p className="text-xs text-gray-500">Aucune image jointe.</p>
            )}
            <button
              type="button"
              onClick={() => setShowPreuve(null)}
              className="w-full bg-black text-white py-2.5 rounded-xl text-xs font-black"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* MODAL OTP TELEGRAM (ACTIONS SENSIBLES INTERNES) */}
      {showTelegramModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
          <div className="bg-white text-gray-900 rounded-3xl p-5 max-w-sm w-full space-y-3">
            <h3 className="font-black text-sm">
              📲 Confirmation de sécurité Telegram
            </h3>
            <p className="text-xs text-gray-600">
              Entre le code à 6 chiffres envoyé sur ton Telegram pour valider
              cette opération sensible.
            </p>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={codeTelegram}
              onChange={(e) =>
                setCodeTelegram(e.target.value.replace(/\D/g, ""))
              }
              placeholder="000000"
              className="w-full border rounded-xl px-3 py-2.5 text-center text-xl tracking-[0.35em] font-black"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowTelegramModal(false);
                  setCodeTelegram("");
                }}
                className="flex-1 bg-gray-100 py-2.5 rounded-xl text-xs font-bold"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={envoiTelegramEnCours}
                onClick={() => void validerCodeTelegram()}
                className="flex-1 bg-black text-white py-2.5 rounded-xl text-xs font-black"
              >
                Confirmer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
