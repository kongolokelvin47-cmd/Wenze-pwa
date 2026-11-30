import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin, envoyerViaResend } from "@/lib/otp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH_LIMIT = 10;
const PAUSE_MS = 300;
const MAX_ATTEMPTS = 3;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET non configuré" },
      { status: 500 }
    );
  }

  const auth = req.headers.get("authorization") || "";
  if (auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json(
      { ok: false, error: "Non autorisé" },
      { status: 401 }
    );
  }

  try {
    const admin = getSupabaseAdmin();

    const { data: pendingRows, error: fetchErr } = await admin
      .from("email_queue")
      .select("id, to_email, subject, html, type, attempts, created_at")
      .eq("status", "pending")
      .lt("attempts", MAX_ATTEMPTS)
      .order("created_at", { ascending: true })
      .limit(BATCH_LIMIT);

    if (fetchErr) {
      return NextResponse.json(
        { ok: false, error: fetchErr.message },
        { status: 500 }
      );
    }

    const items = Array.isArray(pendingRows) ? pendingRows : [];
    let sentCount = 0;
    let failedCount = 0;
    const now = Date.now();

    for (let i = 0; i < items.length; i++) {
      const row = items[i];
      const isOtpType = row.type === "otp" || row.type === "identity_otp";
      const createdAtMs = row.created_at
        ? new Date(row.created_at).getTime()
        : now;

      if (isOtpType && now - createdAtMs > 5 * 60 * 1000) {
        await admin
          .from("email_queue")
          .update({
            status: "failed",
            last_error: "Code OTP expiré (> 5 min) avant traitement",
          })
          .eq("id", row.id);
        failedCount++;
        continue;
      }

      const nextAttempts = Number(row.attempts || 0) + 1;

      await admin
        .from("email_queue")
        .update({ status: "processing", attempts: nextAttempts })
        .eq("id", row.id);

      const res = await envoyerViaResend({
        to: row.to_email,
        subject: row.subject,
        html: row.html,
      });

      if (!res.ok) {
        await admin
          .from("email_queue")
          .update({
            status: nextAttempts >= MAX_ATTEMPTS ? "failed" : "pending",
            last_error: String(res.error || "Erreur Resend").slice(0, 400),
          })
          .eq("id", row.id);
        failedCount++;
      } else {
        await admin
          .from("email_queue")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            last_error: null,
          })
          .eq("id", row.id);
        sentCount++;
      }

      if (i < items.length - 1) {
        await sleep(PAUSE_MS);
      }
    }

    return NextResponse.json({
      ok: true,
      processed: items.length,
      sent: sentCount,
      failed: failedCount,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Erreur interne process-email" },
      { status: 500 }
    );
  }
}
