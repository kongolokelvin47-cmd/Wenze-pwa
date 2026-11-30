import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin, envoyerViaResend } from "@/lib/otp-server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (!cronSecret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET non configuré" },
      { status: 500 }
    );
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json(
      { ok: false, error: "Non autorisé" },
      { status: 401 }
    );
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { data: pendingList, error: fetchError } = await supabaseAdmin
      .from("email_queue")
      .select("id, to_email, subject, html, type, attempts, created_at")
      .eq("status", "pending")
      .lt("attempts", 3)
      .order("created_at", { ascending: true })
      .limit(10);

    if (fetchError) {
      return NextResponse.json(
        { ok: false, error: fetchError.message },
        { status: 500 }
      );
    }

    const items = pendingList || [];
    let sentCount = 0;
    let skippedExpiredCount = 0;
    const now = Date.now();

    for (const item of items) {
      const isOtpType = item.type === "otp" || item.type === "identity_otp";
      const createdAtMs = item.created_at ? new Date(item.created_at).getTime() : now;

      // Éviter d'envoyer un code OTP déjà expiré (> 5 min)
      if (isOtpType && now - createdAtMs > 5 * 60 * 1000) {
        await supabaseAdmin
          .from("email_queue")
          .update({
            status: "failed",
            last_error: "Code OTP expiré (> 5 min) avant rattrapage cron",
          })
          .eq("id", item.id);
        skippedExpiredCount++;
        continue;
      }

      const nextAttempts = Number(item.attempts || 0) + 1;
      const res = await envoyerViaResend({
        to: item.to_email,
        subject: item.subject,
        html: item.html,
      });

      const nextStatus = res.ok
        ? "sent"
        : nextAttempts >= 3
        ? "failed"
        : "pending";

      const { error: updateError } = await supabaseAdmin
        .from("email_queue")
        .update({
          status: nextStatus,
          attempts: nextAttempts,
          last_error: res.ok ? null : res.error || "Erreur envoi",
          sent_at: res.ok ? new Date().toISOString() : null,
        })
        .eq("id", item.id);

      if (!updateError && res.ok) {
        sentCount++;
      }

      await new Promise((r) => setTimeout(r, 300));
    }

    return NextResponse.json({
      ok: true,
      processed: items.length,
      sent: sentCount,
      skippedExpired: skippedExpiredCount,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Erreur interne du cron" },
      { status: 500 }
    );
  }
}
