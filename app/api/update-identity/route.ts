import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  getSupabaseAdmin,
  normaliserRdcE164,
  extraireCle9,
  hashOtp,
  genererCode6,
  envoyerViaResend,
} from "@/lib/otp-server";

export const dynamic = "force-dynamic";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hashesEgaux(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const supabaseAdmin = getSupabaseAdmin();

    // 1. Demander un code OTP sur l'e-mail cible (nouveau Gmail ou Gmail de récupération)
    if (action === "request_email_otp") {
      const targetEmail = String(body?.email || "").trim().toLowerCase();
      if (!targetEmail || !EMAIL_REGEX.test(targetEmail)) {
        return NextResponse.json(
          { ok: false, error: "Adresse Gmail invalide." },
          { status: 400 }
        );
      }

      const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { count } = await supabaseAdmin
        .from("email_queue")
        .select("id", { count: "exact", head: true })
        .eq("to_email", targetEmail)
        .eq("type", "identity_otp")
        .gte("created_at", tenMinAgo);

      if ((count || 0) >= 3) {
        return NextResponse.json(
          { ok: false, error: "Trop de demandes. Attends 10 minutes." },
          { status: 429 }
        );
      }

      const code = genererCode6();
      const codeHash = hashOtp(targetEmail, code);
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

      const { data: insertedOtp, error: otpErr } = await supabaseAdmin
        .from("otps")
        .insert({
          identifier: targetEmail,
          channel: "email",
          target_email: targetEmail,
          code_hash: codeHash,
          expires_at: expiresAt,
          attempts: 0,
        })
        .select("id")
        .single();

      if (otpErr || !insertedOtp?.id) {
        throw new Error(
          otpErr?.message
            ? `Impossible d'enregistrer le code OTP (${otpErr.message}).`
            : "Impossible d'enregistrer le code OTP."
        );
      }

      await supabaseAdmin
        .from("otps")
        .delete()
        .eq("identifier", targetEmail)
        .neq("id", insertedOtp.id);

      const subject = `Ton code WENZE est ${code}`;
      const html = `
        <div style="font-family:sans-serif;max-width:440px;margin:0 auto;padding:20px;border:1px solid #eee;border-radius:12px;">
          <h2 style="margin:0 0 8px;">WENZE WENZE<span style="color:#FF6B00;">.</span></h2>
          <p style="color:#444;font-size:14px;">Code de vérification pour ton identifiant <b>${targetEmail}</b> :</p>
          <div style="font-size:28px;font-weight:900;letter-spacing:6px;background:#FFFBF0;border:1px solid #F3D9A4;padding:14px;text-align:center;border-radius:10px;margin:16px 0;">
            ${code}
          </div>
          <p style="color:#666;font-size:12px;">Expire dans <b>5 minutes</b> (3 tentatives max).</p>
        </div>
      `;

      const { data: queued } = await supabaseAdmin
        .from("email_queue")
        .insert({
          to_email: targetEmail,
          subject,
          html,
          type: "identity_otp",
          status: "pending",
        })
        .select("id")
        .single();

      const res = await envoyerViaResend({ to: targetEmail, subject, html });
      if (queued?.id) {
        await supabaseAdmin
          .from("email_queue")
          .update({
            status: res.ok ? "sent" : "pending",
            attempts: 1,
            last_error: res.ok ? null : res.error || "Retry cron",
            sent_at: res.ok ? new Date().toISOString() : null,
          })
          .eq("id", queued.id);
      }

      return NextResponse.json({
        ok: true,
        message: "Code envoyé sur votre Gmail.",
      });
    }

    // 2. Valider le code OTP et mettre à jour Gmail (Cas A) ou récupérer/changer le WhatsApp (Cas B)
    if (action === "confirm_update") {
      const targetEmail = String(body?.email || "").trim().toLowerCase();
      const newPhoneE164 = normaliserRdcE164(body?.phone || "");
      const code = String(body?.code || "").replace(/\D/g, "").slice(0, 6);
      const mode =
        body?.mode === "recover_phone" ? "recover_phone" : "link_email";

      if (
        !targetEmail ||
        !EMAIL_REGEX.test(targetEmail) ||
        !newPhoneE164 ||
        code.length !== 6
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Paramètres invalides (Gmail, numéro +243 ou code à 6 chiffres).",
          },
          { status: 400 }
        );
      }

      const { data: otpRow } = await supabaseAdmin
        .from("otps")
        .select("id, code_hash, expires_at, attempts")
        .eq("identifier", targetEmail)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!otpRow) {
        return NextResponse.json(
          { ok: false, error: "Demande un nouveau code." },
          { status: 400 }
        );
      }

      if (new Date(otpRow.expires_at).getTime() <= Date.now()) {
        await supabaseAdmin.from("otps").delete().eq("id", otpRow.id);
        return NextResponse.json(
          { ok: false, error: "Code expiré. Demande un nouveau code." },
          { status: 400 }
        );
      }

      const attempts = Number(otpRow.attempts || 0);
      if (attempts >= 3) {
        await supabaseAdmin.from("otps").delete().eq("id", otpRow.id);
        return NextResponse.json(
          { ok: false, error: "Trop de tentatives. Demande un nouveau code." },
          { status: 400 }
        );
      }

      if (!hashesEgaux(hashOtp(targetEmail, code), String(otpRow.code_hash || ""))) {
        const nextAttempts = attempts + 1;
        if (nextAttempts >= 3) {
          await supabaseAdmin.from("otps").delete().eq("id", otpRow.id);
          return NextResponse.json(
            { ok: false, error: "Trop de tentatives. Demande un nouveau code." },
            { status: 400 }
          );
        }
        await supabaseAdmin
          .from("otps")
          .update({ attempts: nextAttempts })
          .eq("id", otpRow.id);
        return NextResponse.json(
          {
            ok: false,
            error: `Code incorrect. Il te reste ${3 - nextAttempts} tentative(s).`,
          },
          { status: 400 }
        );
      }

      await supabaseAdmin.from("otps").delete().eq("id", otpRow.id);
      const waCle9 = extraireCle9(newPhoneE164);

      if (mode === "link_email") {
        // Cas A : lier ou mettre à jour l'email sur le profil identifié par phone_e164
        const { data: profile, error: profErr } = await supabaseAdmin
          .from("profiles")
          .update({
            email: targetEmail,
            updated_at: new Date().toISOString(),
          })
          .eq("phone_e164", newPhoneE164)
          .select("id, phone_e164, whatsapp, email, role")
          .maybeSingle();

        if (profErr || !profile) {
          return NextResponse.json(
            { ok: false, error: "Profil introuvable pour ce numéro WhatsApp." },
            { status: 404 }
          );
        }

        await supabaseAdmin.auth.admin.updateUserById(profile.id, {
          email: targetEmail,
          email_confirm: true,
        });

        return NextResponse.json({
          ok: true,
          profile,
          message: "Adresse Gmail liée à ton compte.",
        });
      } else {
        // Cas B : récupération via Gmail et remplacement de l'ancien numéro WhatsApp
        const { data: profile, error: profErr } = await supabaseAdmin
          .from("profiles")
          .update({
            phone_e164: newPhoneE164,
            whatsapp: waCle9,
            whatsapp_verified: true,
            updated_at: new Date().toISOString(),
          })
          .eq("email", targetEmail)
          .select("id, phone_e164, whatsapp, email, role")
          .maybeSingle();

        if (profErr) {
          return NextResponse.json(
            {
              ok: false,
              error:
                profErr.code === "23505"
                  ? "Ce numéro WhatsApp est déjà lié à un autre compte."
                  : profErr.message || "Mise à jour impossible.",
            },
            { status: profErr.code === "23505" ? 409 : 400 }
          );
        }

        if (!profile) {
          return NextResponse.json(
            { ok: false, error: "Aucun compte associé à ce Gmail." },
            { status: 404 }
          );
        }

        const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
          type: "magiclink",
          email: targetEmail,
        });

        return NextResponse.json({
          ok: true,
          profile,
          tokenHash: linkData?.properties?.hashed_token || null,
          message: "Compte récupéré et nouveau numéro WhatsApp enregistré.",
        });
      }
    }

    return NextResponse.json(
      { ok: false, error: "Action non reconnue." },
      { status: 400 }
    );
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Erreur serveur." },
      { status: 500 }
    );
  }
}
