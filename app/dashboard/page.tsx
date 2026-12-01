"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { lireSession } from "@/lib/connexion";
import {
  supabase,
  hydraterDepuisSupabase,
  notifierFluxDG,
} from "@/lib/supabase";

function cleanWa(n: unknown): string {
  return (n ?? "").toString().replace(/[^0-9]/g, "").replace(/^0+/, "");
}

function lireUtilisateurLocal(): any {
  try {
    if (typeof window === "undefined") return null;
    const s: any = lireSession();
    if (s && typeof s === "object") return s;
    const raw = window.localStorage.getItem("wenze_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getOwnerKey(user: any): string {
  if (!user) return "";
  const wa = cleanWa(user.ownerWhatsapp || user.whatsapp || user.phone_e164);
  const id = String(user.id || user.uid || user.email || "").trim();
  return wa || id || "";
}

function tracerAiguillage(user: any, roleCible: string) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKey(user);
    if (!owner) return;

    const key = `wenze_journal_personnel_${owner}`;
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    const message = `Aiguillage Dashboard vers le rôle : ${roleCible}`;
    const last = list[0];

    if (
      last &&
      last.message === message &&
      Date.now() - Number(last.ts || 0) < 4000
    ) {
      return;
    }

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
      role: roleCible,
      type: "navigation",
      message,
    };

    window.localStorage.setItem(key, JSON.stringify([entry, ...list].slice(0, 60)));
    window.dispatchEvent(new Event("wenze-update"));
  } catch {}
}

export default function DashboardPage() {
  const router = useRouter();
  const [status, setStatus] = useState("Chargement...");

  useEffect(() => {
    let active = true;

    const check = async () => {
      const localUser = lireUtilisateurLocal();
      let authUser: any = null;

      try {
        const { data } = await supabase.auth.getUser();
        authUser = data?.user || null;
      } catch {}

      if (!active) return;

      if (!authUser && !localUser) {
        setStatus("Session non trouvée, redirection...");
        router.replace("/login");
        return;
      }

      let resolvedRole = String(
        localUser?.user_type || localUser?.role || ""
      )
        .trim()
        .toLowerCase();

      const userId = String(authUser?.id || localUser?.id || "").trim();

      if (userId && supabase?.from) {
        try {
          const { data: profile } = await supabase
            .from("profiles")
            .select("user_type, role")
            .eq("id", userId)
            .maybeSingle();

          const dbRole = String(profile?.user_type || profile?.role || "")
            .trim()
            .toLowerCase();
          if (dbRole) {
            resolvedRole = dbRole;
          }
        } catch {}
      }

      if (!active) return;

      if (!resolvedRole) {
        setStatus("Connecté : nouveau profil");
        router.replace("/onboarding");
        return;
      }

      setStatus(`Connecté : ${resolvedRole}`);
      tracerAiguillage(localUser || authUser, resolvedRole);

      void hydraterDepuisSupabase();

      if (resolvedRole === "client") {
        router.replace("/");
        return;
      }

      if (resolvedRole === "dg" || localUser?.estDG === true) {
        notifierFluxDG(
          "moderation",
          `Connexion DG détectée sur le routeur Dashboard (${userId || getOwnerKey(localUser)})`,
          { role: "dg", ownerKey: getOwnerKey(localUser || authUser) }
        );
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("wenze-update"));
      }
    };

    void check();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div
      className="p-6 min-h-screen flex items-center justify-center"
      style={{ background: "var(--wenze-bg, #F9FAFB)" }}
    >
      <div
        className="p-5 rounded-2xl border-2 border-black max-w-sm w-full"
        style={{ background: "var(--wenze-surface, #FFFFFF)" }}
      >
        <h1 className="text-xl font-bold">WENZE Dashboard</h1>
        <p className="text-sm text-gray-500 mt-1">{status}</p>
      </div>
    </div>
  );
}
