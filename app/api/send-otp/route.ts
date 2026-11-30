import { NextRequest, NextResponse } from "next/server";
import {
  getSupabaseAdmin,
  normaliserRdcE164,
  masquerEmail,
  hashOtp,
  genererCode6,
  envoyerViaResend,
} from "@/lib/otp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const phoneE164 = normaliserRdcE164(body?.phone || "");
    const emailInput = String(body?.email || "").trim().toLowerCase();

    if (
      !phoneE164 ||
      phoneE164.length !== 13 ||
      !phoneE164.startsWith("+243")
    ) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Numéro WhatsApp RDC invalide (ex. : +243810000000 ou 0810000000).",
        },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    // 1. Vérifier si un profil existe déjà pour récupérer son email enregistré
    const { data: existingProfile } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("phone_e164", phoneE164)
      .maybeSingle();

    const targetEmail =
      emailInput || String(existingProfile?.email || "").trim().toLowerCase();

    if (!targetEmail || !EMAIL_REGEX.test(targetEmail)) {
      return NextResponse.json(
        {
          ok: false,
          needEmail: true,
          error:
            "Renseignez une adresse Gmail valide une première fois pour recevoir votre code à 6 chiffres.",
        },
        { status: 400 }
      );
    }

    // 2. Rate-limit : max 3 envois / 10 minutes pour cette adresse
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count: recentCount } = await supabaseAdmin
      .from("email_queue")
      .select("id", { count: "exact", head: true })
      .eq("to_email", targetEmail)
      .eq("type", "otp")
      .gte("created_at", tenMinAgo);

    if ((recentCount || 0) >= 3) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Trop de demandes. Attends 10 minutes avant de redemander un code.",
        },
        { status: 429 }
      );
    }

    // 3. Générer le code à 6 chiffres et insérer le nouvel OTP avant de purger les anciens
    const code = genererCode6();
    const codeHash = hashOtp(phoneE164, code);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    const { data: insertedOtp, error: otpError } = await supabaseAdmin
      .from("otps")
      .insert({
        identifier: phoneE164,
        identifiant: phoneE164,
        channel: "email",
        target_email: targetEmail,
        code_hash: codeHash,
        expires_at: expiresAt,
        attempts: 0,
      })
      .select("id")
      .single();

    if (otpError || !insertedOtp?.id) {
      throw new Error(
        otpError?.message
          ? `Impossible d'enregistrer le code OTP (${otpError.message}).`
          : "Impossible d'enregistrer le code OTP."
      );
    }

    await supabaseAdmin
      .from("otps")
      .delete()
      .eq("identifier", phoneE164)
      .neq("id", insertedOtp.id);

    const subject = `Ton code WENZE est ${code}`;
    const html = `
      <div style="font-family:sans-serif;max-width:440px;margin:0 auto;padding:20px;border:1px solid #eee;border-radius:12px;">
        <h2 style="margin:0 0 8px;">WENZE WENZE<span style="color:#FF6B00;">.</span></h2>
        <p style="color:#444;font-size:14px;">Code de vérification pour le numéro <b>${phoneE164}</b> :</p>
        <div style="font-size:28px;font-weight:900;letter-spacing:6px;background:#FFFBF0;border:1px solid #F3D9A4;padding:14px;text-align:center;border-radius:10px;margin:16px 0;">
          ${code}
        </div>
        <p style="color:#666;font-size:12px;">Ce code expire dans <b>5 minutes</b> (3 tentatives maximum). Ne le partage avec personne.</p>
      </div>
    `;

    // 4. Insertion dans email_queue + envoi immédiat via Resend
    const { data: queued } = await supabaseAdmin
      .from("email_queue")
      .insert({
        to_email: targetEmail,
        subject,
        html,
        type: "otp",
        status: "pending",
      })
      .select("id")
      .single();

    const sendRes = await envoyerViaResend({ to: targetEmail, subject, html });

    if (queued?.id) {
      await supabaseAdmin
        .from("email_queue")
        .update({
          status: sendRes.ok ? "sent" : "pending",
          attempts: 1,
          last_error: sendRes.ok ? null : sendRes.error || "Retry cron",
          sent_at: sendRes.ok ? new Date().toISOString() : null,
        })
        .eq("id", queued.id);
    }

    if (!sendRes.ok && !queued?.id) {
      throw new Error(sendRes.error || "Échec d'envoi Resend.");
    }

    return NextResponse.json({
      ok: true,
      phone: phoneE164,
      maskedEmail: masquerEmail(targetEmail),
      queuedFallback: !sendRes.ok,
      message: sendRes.ok
        ? "Code envoyé par e-mail."
        : "Code enregistré et en cours d'envoi par e-mail.",
    });
  } catch (e: any) {
    return NextResponse.json(
      {
        ok: false,
        error: e?.message || "Erreur serveur lors de l'envoi du code.",
      },
      { status: 500 }
    );
  }
}
