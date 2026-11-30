import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

export function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) {
    throw new Error("Variable NEXT_PUBLIC_SUPABASE_URL manquante.");
  }
  if (!serviceKey) {
    throw new Error("Variable SUPABASE_SERVICE_ROLE_KEY manquante sur Vercel.");
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function normaliserRdcE164(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("243") && digits.length === 12) {
    return `+${digits}`;
  }
  if (digits.startsWith("0") && digits.length === 10) {
    return `+243${digits.slice(1)}`;
  }
  if (digits.length === 9) {
    return `+243${digits}`;
  }
  return "";
}

export function extraireCle9(phoneE164: string): string {
  const digits = String(phoneE164 || "").replace(/\D/g, "");
  return digits.slice(-9);
}

export function masquerEmail(email: string): string {
  const clean = String(email || "").trim().toLowerCase();
  const [local, domain] = clean.split("@");
  if (!local || !domain) return clean;
  if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function hashOtp(identifier: string, code: string): string {
  const pepper =
    process.env.OTP_HASH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!pepper) {
    throw new Error("Clé secrète OTP_HASH_SECRET manquante.");
  }
  return crypto
    .createHmac("sha256", pepper)
    .update(`${identifier.trim().toLowerCase()}:${code.trim()}`)
    .digest("hex");
}

export function genererCode6(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export async function envoyerViaResend(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || "WENZE <onboarding@resend.dev>";

  if (!apiKey) {
    return { ok: false, error: "RESEND_API_KEY absente." };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "Erreur Resend");
      try {
        const parsed = JSON.parse(errText);
        return {
          ok: false,
          error: parsed?.message || parsed?.error || errText,
        };
      } catch {
        return { ok: false, error: errText };
      }
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Erreur réseau Resend" };
  }
}
