import { createClient } from "npm:@supabase/supabase-js@2";
import { timingSafeEqual } from "node:crypto";
import { createAfroMessageSender, dispatchOrderStatusSms, parseTrackingBase } from "./dispatch.mjs";

const encoder = new TextEncoder();

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const expected = encoder.encode(Deno.env.get("HALLO_SMS_DISPATCH_SECRET") ?? "");
  const supplied = encoder.encode(req.headers.get("x-hallo-sms-dispatch-secret") ?? "");
  if (expected.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response(null, { status: 401 });
  }

  const mode = Deno.env.get("HALLO_SMS_MODE");
  if (mode !== "test" && mode !== "live") return new Response(null, { status: 503 });

  const testTo = mode === "test" ? Deno.env.get("HALLO_SMS_TEST_TO")?.trim() ?? "" : null;
  const token = Deno.env.get("AFROMESSAGE_API_TOKEN")?.trim();
  const identifier = Deno.env.get("AFROMESSAGE_IDENTIFIER_ID")?.trim();
  const sender = Deno.env.get("AFROMESSAGE_SENDER_NAME")?.trim() ?? "";
  const trackingBase = parseTrackingBase(Deno.env.get("HALLO_SMS_TRACKING_BASE_URL")?.trim() ?? "");
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key || !token || !identifier || !trackingBase ||
      (mode === "test" && !/^\+251[79]\d{8}$/.test(testTo ?? "")) ||
      (mode === "live" && !sender)) {
    return new Response(null, { status: 503 });
  }

  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const send = createAfroMessageSender({ token, identifier, sender, trackingBase, isTest: mode === "test" });

  try {
    const counts = await dispatchOrderStatusSms({
      send,
      async claim() {
        const { data, error } = await db.rpc("claim_order_status_sms", { p_mode: mode, p_test_to: testTo });
        if (error) throw error;
        return data?.[0];
      },
      async finish(id: string, result: { state: string; messageId: string | null }) {
        const { data, error } = await db.rpc("finish_order_status_sms", {
          p_id: id,
          p_state: result.state,
          p_message_id: result.messageId,
        });
        if (error || data !== true) throw new Error("Failed to finish SMS claim");
      },
    });
    return Response.json(counts);
  } catch {
    console.error("Order SMS dispatch failed. Check the outbox.");
    return new Response(null, { status: 500 });
  }
});
