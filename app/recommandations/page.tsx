"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { CATEGORIES_BOUTIQUES } from "@/lib/categories";

export type NotifPerso = {
  id: string;
  titre: string;
  message: string;
  categorie?: "abonnement" | "plateforme" | "tombola" | "compte";
  date: string;
  lu: boolean;
};

function getOwnerKey(): string {
  try {
    if (typeof window === "undefined") return "";
    const rawUser = localStorage.getItem("wenze_user");
    const u = rawUser ? JSON.parse(rawUser) : null;
    if (!u) return "";
    const wa = String(u.ownerWhatsapp || u.whatsapp || u.telephone || "")
      .replace(/[^0-9]/g, "")
      .replace(/^0+/, "");
    return wa || String(u.id || u.uid || u.email || "").trim().toLowerCase();
  } catch {
    return "";
  }
}

export function useNotificationsPerso() {
  const [notifs, setNotifs] = useState<NotifPerso[]>([]);
  const [open, setOpen] = useState(false);

  const charger = useCallback(() => {
    try {
      if (typeof window === "undefined") return;
      const key = getOwnerKey();
      const raw = key
        ? localStorage.getItem(`wenze_notifications_perso_${key}`)
        : localStorage.getItem("wenze_notifications_perso");
      const parsed = raw ? JSON.parse(raw) : [];
      setNotifs(Array.isArray(parsed) ? parsed : []);
    } catch {
      setNotifs([]);
    }
  }, []);

  useEffect(() => {
    charger();
    if (typeof window === "undefined") return;
    const onSync = () => charger();
    window.addEventListener("storage", onSync);
    window.addEventListener("wenze-update", onSync);
    return () => {
      window.removeEventListener("storage", onSync);
      window.removeEventListener("wenze-update", onSync);
    };
  }, [charger]);

  const marquerToutLu = () => {
    try {
      const updated = notifs.map((n) => ({ ...n, lu: true }));
      setNotifs(updated);
      const key = getOwnerKey();
      const target = key
        ? `wenze_notifications_perso_${key}`
        : "wenze_notifications_perso";
      localStorage.setItem(target, JSON.stringify(updated));
    } catch {}
  };

  const unreadCount = notifs.filter((n) => !n.lu).length;

  return { notifs, unreadCount, open, setOpen, marquerToutLu };
}

export function TiroirNotificationsPerso({
  open,
  onClose,
  notifs,
  onMarkAllRead,
}: {
  open: boolean;
  onClose: () => void;
  notifs: NotifPerso[];
  onMarkAllRead: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
      <div className="w-full max-w-[380px] bg-white h-full p-4 flex flex-col justify-between overflow-y-auto">
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="font-black text-[14px]">
              🔔 Mes notifications ({notifs.length})
            </h2>
            <div className="flex items-center gap-2">
              {notifs.length > 0 ? (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-[10px] font-bold underline"
                >
                  Tout lu
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-gray-100 font-black"
              >
                ×
              </button>
            </div>
          </div>

          {notifs.length === 0 ? (
            <p className="text-[12px] text-gray-500 py-10 text-center">
              Aucune notification personnelle pour le moment (abonnements,
              plateforme, tombola, activité compte).
            </p>
          ) : (
            <div className="space-y-2">
              {notifs.map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-xl border text-[11px] ${
                    n.lu ? "bg-gray-50 border-gray-200" : "bg-[#FFFBF0] border-black"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black">
                      {n.titre || "Activité compte"}
                    </span>
                    <span className="text-[9px] text-gray-500">{n.date}</span>
                  </div>
                  <p className="text-gray-700 mt-1">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function TopBarWenze({
  isLoggedIn,
  zone,
  onZoneChange,
  filtre,
  onFiltreChange,
}: {
  isLoggedIn: boolean;
  zone: string;
  onZoneChange: (z: string) => void;
  filtre: string;
  onFiltreChange: (f: string) => void;
}) {
  const { notifs, unreadCount, open, setOpen, marquerToutLu } =
    useNotificationsPerso();

  return (
    <>
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Link href="/" className="font-black text-[15px] truncate">
            Wenze Wenze
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Notifications personnelles"
              className="relative w-9 h-9 rounded-full border bg-white flex items-center justify-center text-[15px]"
            >
              🔔
              {unreadCount > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              ) : null}
            </button>

            <Link
              href="/auth"
              className="px-3.5 py-2 rounded-full bg-black text-white text-[11px] font-black shrink-0"
            >
              {isLoggedIn ? "Changer de compte" : "Connexion"}
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={zone}
            onChange={(e) => onZoneChange(e.target.value)}
            aria-label="Localisation"
            className="border rounded-xl px-2.5 py-1.5 text-[11px] font-bold bg-[#FFFBF0]"
          >
            <option value="all">📍 Toutes zones</option>
            <option value="Kinshasa">📍 Kinshasa</option>
            <option value="Limete">📍 Limete</option>
            <option value="Gombe">📍 Gombe</option>
            <option value="Lubumbashi">📍 Lubumbashi</option>
            <option value="Goma">📍 Goma</option>
          </select>

          <select
            value={filtre}
            onChange={(e) => onFiltreChange(e.target.value)}
            aria-label="Filtre"
            className="flex-1 border rounded-xl px-2.5 py-1.5 text-[11px] font-bold bg-white"
          >
            <option value="all">Tout filtrer</option>
            {CATEGORIES_BOUTIQUES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      <TiroirNotificationsPerso
        open={open}
        onClose={() => setOpen(false)}
        notifs={notifs}
        onMarkAllRead={marquerToutLu}
      />
    </>
  );
}
