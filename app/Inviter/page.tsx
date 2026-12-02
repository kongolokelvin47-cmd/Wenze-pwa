"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { lireSession } from "@/lib/connexion";
import { normalizeTypeCompte } from "@/lib/categories";

export const dynamic = "force-dynamic";

export default function InviterPage() {
  const router = useRouter();

  useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const codeInvite = (
          params.get("code") ||
          params.get("ref") ||
          params.get("amb") ||
          ""
        ).trim();
        if (codeInvite) {
          localStorage.setItem("wenze_code_invitation_recu", codeInvite);
        }
      }
    } catch {}

    const session: any =
      lireSession() ||
      (() => {
        try {
          if (typeof window === "undefined") return null;
          const raw = localStorage.getItem("wenze_user");
          return raw ? JSON.parse(raw) : null;
        } catch {
          return null;
        }
      })();

    if (!session) {
      router.replace("/connexion");
      return;
    }

    const typeCompte = normalizeTypeCompte(
      session?.typeCompte || session?.type_compte || session?.role
    );
    const aBoutique = Boolean(
      session?.aBoutique ||
        session?.boutique_id ||
        session?.nomBoutique ||
        session?.nomEtablissement
    );

    if (typeCompte === "acheteur" && !aBoutique) {
      router.replace("/acheteur");
    } else {
      router.replace("/profil");
    }
  }, [router]);

  return (
    <div className="max-w-[430px] mx-auto min-h-screen bg-[#FFFBF0] p-6 text-[12px]">
      Redirection vers votre espace…
    </div>
  );
}
