import { NextResponse, after, type NextRequest } from "next/server";
import { billingState } from "@/lib/billing";
import { isInboundConfigured, isStripeConfigured } from "@/lib/env";
import { prepareReply, unwrittenFields } from "@/lib/email-intake";
import { handleInbound, type InboundEmail, type InboundStore } from "@/lib/inbound";
import { notifyUrgentEmail } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const incoming = (email: InboundEmail) => ({
  originalEmail: email.body,
  senderName: email.fromName,
  subject: email.subject,
});

function inboundStore(): InboundStore {
  const admin = createAdminClient();
  return {
    async findCamp(address) {
      const { data, error } = await admin
        .from("camps")
        .select("id, subscription_status, trial_ends_at, stripe_customer_id, stripe_subscription_id")
        .eq("inbound_address", address)
        .maybeSingle();
      if (error) throw new Error("Couldn't look up the camp");
      return data && { id: data.id, writeReplies: !(isStripeConfigured() && billingState(data).readOnly) };
    },
    async saveConfirmLink(campId, url) {
      const { error } = await admin.from("camps").update({ forwarding_confirm_url: url }).eq("id", campId);
      if (error) throw new Error("Couldn't save the forwarding link");
    },
    async saveEmail(camp, email) {
      const { data, error } = await admin
        .from("email_drafts")
        .insert({
          camp_id: camp.id,
          original_email: email.body,
          sender_name: email.fromName,
          sender_email: email.fromEmail,
          subject: email.subject,
          source: "forward",
          status: "pending",
          inbound_message_id: email.messageId,
          ...unwrittenFields(incoming(email), camp.writeReplies ? "failed" : "paused"),
        })
        .select("id")
        .single();
      if (error?.code === "23505") return null; // delivered twice
      if (error || !data) throw new Error("Couldn't save a forwarded email");
      await admin.from("camps").update({ last_forwarded_at: new Date().toISOString() }).eq("id", camp.id);
      return data.id;
    },
    async writeReply(camp, id, email) {
      const fields = await prepareReply(admin, camp.id, incoming(email));
      if (fields.urgency === "urgent") after(() => notifyUrgentEmail(camp.id));
      // Only if nobody has started on it meanwhile.
      await admin
        .from("email_drafts")
        .update(fields)
        .eq("id", id)
        .eq("camp_id", camp.id)
        .eq("status", "pending")
        .is("edited_draft", null);
    },
  };
}

// The mail provider -> this app. The password is checked before anything is read.
export async function POST(request: NextRequest) {
  if (!isInboundConfigured()) {
    return NextResponse.json({ error: "Email forwarding isn't set up" }, { status: 503 });
  }
  try {
    const { status, message } = await handleInbound({
      headers: request.headers,
      secret: process.env.INBOUND_SECRET!,
      domain: process.env.INBOUND_DOMAIN!,
      read: () => request.json(),
      store: inboundStore(),
    });
    return NextResponse.json({ message }, { status });
  } catch (error) {
    // A 500 makes the provider try again later. Never log the email itself.
    console.error("Inbound email failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Try again later" }, { status: 500 });
  }
}
