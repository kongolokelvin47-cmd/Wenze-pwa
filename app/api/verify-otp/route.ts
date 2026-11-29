import { NextRequest, NextResponse } from "next/server";
import {
  getSupabaseAdmin,
  normaliserRdcE164,
  extraireCle9,
  hashOtp,
} from "@/lib/otp-server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const phoneE164 = normaliserRdcE164(body?.phone || "");
    const code = String(body?.code || "").replace(/\D/g, "").slice(0, 6);
    const requestedRole = body?.role === "vendor" ? "vendor" : "customer";

    if (!phoneE164 || code.length !== 6) {
      return NextResponse.json(
        { ok: false, error: "Numéro ou code à 6 chiffres invalide." },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    // 1. Récupérer le dernier OTP pour ce numéro
    const { data: otpRow } = await supabaseAdmin
      .from("otps")
      .select("*")
      .eq("identifier", phoneE164)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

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

    // 4. Comparer le hash
    const expectedHash = hashOtp(phoneE164, code);
    if (expectedHash !== otpRow.code_hash) {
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
    let { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("phone_e164", phoneE164)
      .maybeSingle();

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
        // Si l'email existe déjà dans auth.users, on le retrouve via profiles ou listUsers
        const { data: listData } = await supabaseAdmin.auth.admin.listUsers();
        const found = listData?.users?.find(
          (u) => u.email?.toLowerCase() === targetEmail
        );
        if (!found) {
          throw new Error(authErr.message || "Erreur création compte utilisateur.");
        }
        const { data: inserted } = await supabaseAdmin
          .from("profiles")
          .upsert({
            id: found.id,
            phone_e164: phoneE164,
            whatsapp: waCle9,
            email: targetEmail,
            whatsapp_verified: true,
            role: requestedRole,
            user_type: requestedRole === "vendor" ? "vendeur" : "client",
            is_visible: true,
          })
          .select("*")
          .single();
        profile = inserted;
      } else if (createdAuth?.user) {
        const { data: inserted } = await supabaseAdmin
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
          .select("*")
          .single();
        profile = inserted;
      }
    } else {
      await supabaseAdmin
        .from("profiles")
        .update({
          whatsapp_verified: true,
          email: profile.email || targetEmail,
          updated_at: new Date().toISOString(),
        })
        .eq("id", profile.id);
    }

    // 7. Générer un lien/jeton magique interne pour ouvrir la session Supabase côté client
    let tokenHash: string | null = null;
    if (targetEmail) {
      const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email: targetEmail,
      });
      tokenHash = linkData?.properties?.hashed_token || null;
    }

    return NextResponse.json({
      ok: true,
      isNewUser,
      userId: profile?.id,
      phone: phoneE164,
      whatsapp: waCle9,
      email: profile?.email || targetEmail,
      role: profile?.role || requestedRole,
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
