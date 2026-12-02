// components/WhatsappButton.tsx - BOUTON WHATSAPP POLI WENZE WENZE
"use client";

import React, { useState, useEffect } from "react";
import { lireSession, cle9 } from "@/lib/connexion";
import { supabase, notifierFluxDG } from "@/lib/supabase";

interface Props {
  telephone: string; // Ex. : 2438XXXXXXXX, +243... ou 08...
  titre: string;
  prix: string;
  categorie: string;
  zone?: string;
}

function normaliserNumeroWaRdc(raw: string): string {
  let digits = String(raw || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("243")) {
    digits = digits.slice(3).replace(/^0+/, "");
    return `243${digits}`;
  }
  digits = digits.replace(/^0+/, "");
  if (digits.length === 9 && /^[89]/.test(digits)) {
    return `243${digits}`;
  }
  return digits;
}

function getRayonCartePerso(): string {
  try {
    if (typeof window === "undefined") return "16px";
    const rawTheme = localStorage.getItem("wenze_theme_design");
    const rawPub = localStorage.getItem("wenze_design_pub");
    const theme = rawTheme ? JSON.parse(rawTheme) : {};
    const pub = rawPub ? JSON.parse(rawPub) : {};
    return pub?.rayonCarte || theme?.radius || "16px";
  } catch {
    return "16px";
  }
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

export default function WhatsappButton({
  telephone,
  titre,
  prix,
  categorie,
  zone = "Kinshasa",
}: Props) {
  const [rayonCarte, setRayonCarte] = useState<string>(() =>
    getRayonCartePerso()
  );

  useEffect(() => {
    const syncDesign = () => setRayonCarte(getRayonCartePerso());
    syncDesign();
    window.addEventListener("wenze-design-update", syncDesign);
    window.addEventListener("storage", syncDesign);
    return () => {
      window.removeEventListener("wenze-design-update", syncDesign);
      window.removeEventListener("storage", syncDesign);
    };
  }, []);

  const cleanPhone = normaliserNumeroWaRdc(telephone);
  const zoneLabel = (zone || "Kinshasa").trim();

  const message = `Bonjour 👋,

Je vous contacte depuis *WENZE WENZE*.

Je suis intéressé(e) par :
📦 *${titre}*
📂 Catégorie : ${categorie}
💰 Prix : ${prix}

L'offre est-elle toujours disponible à ${zoneLabel} ?
Quelle est la possibilité de livraison ?

Merci beaucoup 🙏`;

  const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;

  const handleClickContact = () => {
    try {
      if (typeof window === "undefined") return;
      const session: any = lireSession();
      const owner = getOwnerKeyFromUser(session);
      const vendeurWa = cle9(cleanPhone);
      const msg = `Contact WhatsApp initié pour "${titre}" (${prix}) • Zone : ${zoneLabel}`;

      const targets = new Set<string>();
      if (owner) targets.add(owner);
      if (vendeurWa) targets.add(vendeurWa);

      for (const targetOwner of targets) {
        const key = `wenze_notifications_perso_${targetOwner}`;
        const raw = localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : [];
        const prev = Array.isArray(parsed) ? parsed : [];
        const entry = {
          id: `notif_wa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ownerKey: targetOwner,
          ts: Date.now(),
          date: new Date().toLocaleString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }),
          titre: "Contact WhatsApp WENZE",
          type: "contact",
          message: msg,
          lu: false,
        };
        localStorage.setItem(key, JSON.stringify([entry, ...prev].slice(0, 60)));

        if (supabase?.from) {
          void supabase
            .from("notifications_perso")
            .insert({
              owner_key: targetOwner,
              titre: "Contact WhatsApp WENZE",
              message: msg,
              lu: false,
            })
            .then(() => {});
        }
      }

      notifierFluxDG("boutique", msg, {
        acheteurWa: owner || undefined,
        vendeurWa: vendeurWa || undefined,
        titre,
        prix,
        zone: zoneLabel,
      });
      window.dispatchEvent(new Event("wenze-notifications-update"));
    } catch {}
  };

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleClickContact}
      style={{ borderRadius: rayonCarte }}
      className="fixed bottom-6 left-4 right-4 md:static md:w-full bg-[#25D366] hover:bg-[#128C7E] text-white font-black py-4 px-4 flex items-center justify-center gap-3 text-[16px] md:text-[18px] shadow-[0_8px_24px_rgba(37,211,102,0.4)] z-50 transition"
    >
      <span className="text-2xl">💬</span> CONTACTER SUR WHATSAPP
    </a>
  );
}
