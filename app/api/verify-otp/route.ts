import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  getSupabaseAdmin,
  normaliserRdcE164,
  extraireCle9,
  hashOtp,
} from "@/lib/otp-server";

export const dynamic = "force-dynamic";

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
    const phoneE164 = normaliserRdcE164(body?.phone || "");
    const code = String(body?.code || "").replace(/\D/g, "").slice(0, 6);
    const requestedRole = body?.role === "vendor" ? "vendor" : "customer";

    if (
      !phoneE164 ||
      phoneE164.length !== 13 ||
      !phoneE164.startsWith("+243") ||
      code.length !== 6
    ) {
      return NextResponse.json(
        { ok: false, error: "Numéro RDC ou code à 6 chiffres invalide." },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    // 1. Récupérer le dernier OTP pour ce numéro
    const { data: otpRow, error: otpFetchErr } = await supabaseAdmin
      .from("otps")
      .select("id, target_email, code_hash, expires_at, attempts")
      .eq("identifier", phoneE164)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (otpFetchErr) {
      throw new Error(
        `Erreur lecture OTP (${otpFetchErr.message}).`
      );
    }

    if (!otpRow) {
      return NextResponse.json(
        { ok: false, error: "Demande un nouveau code." },
        { status: 400 }
      );
    }

    // 2. Vérifier expiration (5 min)
    if (new Date(otpRow.expires_at).getTime() <= Date.now()) {
      await supabaseAdmin.from("otps").delete().eq("id", otpRow.id);
      return NextResponse.json(
        { ok: false, error: "Code expiré. Demande un nouveau code." },
        { status: 400 }
      );
    }

    // 3. Vérifier plafond de 3 tentatives
    const currentAttempts = Number(otpRow.attempts || 0);
    if (currentAttempts >= 3) {
      await supabaseAdmin.from("otps").delete().eq("id", otpRow.id);
      return NextResponse.json(
        { ok: false, error: "Trop de tentatives. Demande un nouveau code." },
        { status: 400 }
      );
    }

    // 4. Comparer le hash à temps constant
    const expectedHash = hashOtp(phoneE164, code);
    if (!hashesEgaux(expectedHash, String(otpRow.code_hash || ""))) {
      const nextAttempts = currentAttempts + 1;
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

    // 5. Code valide : suppression immédiate (usage unique)
    await supabaseAdmin.from("otps").delete().eq("id", otpRow.id);

    const targetEmail = String(otpRow.target_email || "").trim().toLowerCase();
    const waCle9 = extraireCle9(phoneE164);

    // 6. Rechercher ou créer le profil + auth.users
    let { data: profile, error: profSelectErr } = await supabaseAdmin
      .from("profiles")
      .select("id, phone_e164, whatsapp, email, role, user_type, preferred_lang")
      .eq("phone_e164", phoneE164)
      .maybeSingle();

    if (profSelectErr) {
      throw new Error(`Erreur lecture profil (${profSelectErr.message}).`);
    }

    let isNewUser = false;

    if (!profile) {
      isNewUser = true;
      const { data: createdAuth, error: authErr } =
        await supabaseAdmin.auth.admin.createUser({
          email: targetEmail,
          email_confirm: true,
          user_metadata: {
            phone_e164: phoneE164,
            whatsapp: waCle9,
            role: requestedRole,
          },
        });

      if (authErr && !createdAuth?.user) {
        let existingUserId: string | null = null;

        const { data: profileByEmail } = await supabaseAdmin
          .from("profiles")
          .select("id")
          .eq("email", targetEmail)
          .limit(1)
          .maybeSingle();

        if (profileByEmail?.id) {
          existingUserId = profileByEmail.id;
        } else {
          const { data: listData } = await supabaseAdmin.auth.admin.listUsers({
            page: 1,
            perPage: 50,
          });
          const found = listData?.users?.find(
            (u) => u.email?.toLowerCase() === targetEmail
          );
          if (found?.id) existingUserId = found.id;
        }

        if (!existingUserId) {
          throw new Error(
            authErr.message || "Erreur création compte utilisateur."
          );
        }

        const { data: upserted, error: upsertErr } = await supabaseAdmin
          .from("profiles")
          .upsert({
            id: existingUserId,
            phone_e164: phoneE164,
            whatsapp: waCle9,
            email: targetEmail,
            whatsapp_verified: true,
            role: requestedRole,
            user_type: requestedRole === "vendor" ? "vendeur" : "client",
            is_visible: true,
          })
          .select("id, phone_e164, whatsapp, email, role, user_type, preferred_lang")
          .single();

        if (upsertErr || !upserted) {
          throw new Error(
            upsertErr?.message || "Erreur mise à jour profil existant."
          );
        }
        profile = upserted;
      } else if (createdAuth?.user) {
        const { data: inserted, error: insertErr } = await supabaseAdmin
          .from("profiles")
          .insert({
            id: createdAuth.user.id,
            phone_e164: phoneE164,
            whatsapp: waCle9,
            email: targetEmail,
            whatsapp_verified: true,
            role: requestedRole,
            user_type: requestedRole === "vendor" ? "vendeur" : "client",
            is_visible: true,
          })
          .select("id, phone_e164, whatsapp, email, role, user_type, preferred_lang")
          .single();

        if (insertErr || !inserted) {
          throw new Error(
            insertErr?.message || "Erreur création profil utilisateur."
          );
        }
        profile = inserted;
      }
    } else {
      const { data: updatedProfile, error: updateErr } = await supabaseAdmin
        .from("profiles")
        .update({
          whatsapp_verified: true,
          email: profile.email || targetEmail,
          updated_at: new Date().toISOString(),
        })
        .eq("id", profile.id)
        .select("id, phone_e164, whatsapp, email, role, user_type, preferred_lang")
        .single();

      if (!updateErr && updatedProfile) {
        profile = updatedProfile;
      }
    }

    // 7. Générer un lien/jeton magique interne pour ouvrir la session Supabase côté client
    const effectiveEmail = String(profile?.email || targetEmail || "")
      .trim()
      .toLowerCase();
    let tokenHash: string | null = null;
    if (effectiveEmail) {
      const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email: effectiveEmail,
      });
      tokenHash = linkData?.properties?.hashed_token || null;
    }

    return NextResponse.json({
      ok: true,
      isNewUser,
      userId: profile?.id,
      phone: phoneE164,
      whatsapp: waCle9,
      email: effectiveEmail,
      role: profile?.user_type || profile?.role || requestedRole,
      preferred_lang: profile?.preferred_lang || "fr",
      tokenHash,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Erreur de vérification OTP." },
      { status: 500 }
    );
  }
}
