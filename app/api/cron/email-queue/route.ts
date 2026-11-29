import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin, envoyerViaResend } from "@/lib/otp-server";

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (
    process.env.CRON_SECRET &&
    authHeader !== `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data: pendingList } = await supabaseAdmin
    .from("email_queue")
    .select("*")
    .eq("status", "pending")
    .lt("attempts", 3)
    .order("created_at", { ascending: true })
    .limit(10);

  let sentCount = 0;
  for (const item of pendingList || []) {
    const res = await envoyerViaResend({
      to: item.to_email,
      subject: item.subject,
      html: item.html,
    });

    await supabaseAdmin
      .from("email_queue")
      .update({
        status: res.ok ? "sent" : item.attempts + 1 >= 3 ? "failed" : "pending",
        attempts: Number(item.attempts || 0) + 1,
        last_error: res.ok ? null : res.error || "Erreur envoi",
        sent_at: res.ok ? new Date().toISOString() : null,
      })
      .eq("id", item.id);

    if (res.ok) sentCount++;
    await new Promise((r) => setTimeout(r, 300));
  }

  return NextResponse.json({
    ok: true,
    processed: (pendingList || []).length,
    sent: sentCount,
  });
}
