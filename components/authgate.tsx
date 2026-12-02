"use client";

import React, { useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import { lireSession, verifierSession, cheminSur, cle9 } from "@/lib/connexion";
import { normalizeTypeCompte, type TypeCompteWenze } from "@/lib/categories";
import { supabase, notifierFluxDG } from "@/lib/supabase";

export interface AuthGateProps {
  action?: string;
  children: React.ReactNode;
  onAuthorized?: () => void;
  className?: string;
}

function getOwnerKeyFromUser(userObj: any): string {
  if (!userObj) return "";
  const wa = cle9(
    userObj.ownerWhatsapp ||
      userObj.whatsapp ||
      userObj.phone_e164 ||
      userObj.telephone ||
      ""
  );
  const id = String(userObj.id || userObj.uid || userObj.email || "")
    .trim()
    .toLowerCase();
  return wa || id || "";
}

function pousserNotificationAction(
  userObj: any,
  typeCompte: TypeCompteWenze,
  actionLabel: string
) {
  try {
    if (typeof window === "undefined") return;
    const owner = getOwnerKeyFromUser(userObj);
    const msg = `Action effectuée : ${actionLabel} (${typeCompte})`;

    if (owner) {
      const key = `wenze_notifications_perso_${owner}`;
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      const prev = Array.isArray(parsed) ? parsed : [];
      const entry = {
        id: `notif_gate_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ownerKey: owner,
        ts: Date.now(),
        date: new Date().toLocaleString("fr-FR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
        titre: "Activité WENZE WENZE",
        role: typeCompte,
        type: "action",
        message: msg,
        lu: false,
      };
      localStorage.setItem(key, JSON.stringify([entry, ...prev].slice(0, 60)));

      if (supabase?.from) {
        void supabase
          .from("notifications_perso")
          .insert({
            owner_key: owner,
            titre: "Activité WENZE WENZE",
            message: msg,
            lu: false,
          })
          .then(() => {});
      }
    }

    notifierFluxDG("compte", msg, {
      whatsapp: owner || undefined,
      typeCompte,
    });
    window.dispatchEvent(new Event("wenze-notifications-update"));
  } catch {}
}

function lireUtilisateurActif(): any | null {
  if (typeof window === "undefined") return null;
  try {
    const sess = verifierSession<any>();
    if (sess?.data) return sess.data;
    const fromSession = lireSession();
    if (fromSession) return fromSession;
    const raw = window.localStorage.getItem("wenze_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function useAuthGate() {
  const router = useRouter();
  const pathname = usePathname();

  const currentUser = lireUtilisateurActif();
  const typeCompte: TypeCompteWenze = normalizeTypeCompte(
    currentUser?.typeCompte ||
      currentUser?.type_compte ||
      currentUser?.role ||
      "acheteur"
  );

  const requireAuth = useCallback(
    (action: string, callback: () => void, redirectPath?: string): boolean => {
      const user = lireUtilisateurActif();
      if (!user) {
        if (typeof window !== "undefined") {
          const cible = cheminSur(
            redirectPath || pathname || window.location.pathname || "/"
          );
          const confirme = window.confirm(
            `Pour ${action}, créez votre compte WENZE WENZE (1 numéro WhatsApp = 1 compte, 0 % commission). Continuer vers l'inscription ?`
          );
          if (confirme) {
            router.push(
              `/inscription?redirect=${encodeURIComponent(cible)}`
            );
          }
        }
        return false;
      }

      const activeType: TypeCompteWenze = normalizeTypeCompte(
        user?.typeCompte || user?.type_compte || user?.role || "acheteur"
      );
      pousserNotificationAction(user, activeType, action);
      callback();
      return true;
    },
    [router, pathname]
  );

  return {
    requireAuth,
    isAuthenticated: Boolean(currentUser),
    user: currentUser,
    typeCompte,
  };
}

export default function AuthGate({
  action = "effectuer cette action",
  children,
  onAuthorized,
  className = "",
}: AuthGateProps) {
  const { requireAuth } = useAuthGate();

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const user = lireUtilisateurActif();
    if (!user) {
      e.preventDefault();
      e.stopPropagation();
      requireAuth(action, () => {
        if (onAuthorized) onAuthorized();
      });
      return;
    }
    if (onAuthorized) {
      onAuthorized();
    }
  };

  return (
    <div onClickCapture={handleClickCapture} className={className}>
      {children}
    </div>
  );
}
