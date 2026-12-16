import { randomInt, randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type {
  SimulatedWhatsAppEnquiry,
  WhatsAppIntakeReceipt,
} from "@hair/contracts";
import { Heading } from "@hair/ui";
import { ActionForm, Submit, type Result } from "@hair/ui/forms";
import { call, issue, requirePerm, seg, StaffError, text } from "@/lib/api";
import "@/components/care.css";
import { IntakeFields } from "./intake-fields";

async function receive(_: Result, form: FormData): Promise<Result> {
  "use server";
  await requirePerm("communications.manage");
  const event: SimulatedWhatsAppEnquiry = {
    eventId: text(form, "eventId", 36),
    phone: text(form, "phone", 35),
    text: text(form, "text", 1000),
  };
  let receipt: WhatsAppIntakeReceipt;
  try {
    receipt = await call("admin/whatsapp-simulations", "POST", event);
  } catch (e) {
    if (e instanceof StaffError && e.status === 400)
      return {
        error:
          "Check the test phone number, enquiry text and event ID (UUID v4).",
      };
    if (e instanceof StaffError && e.status === 409)
      return {
        error:
          "Check that the event ID matches the original phone and text, and that this branch has verified the contact.",
      };
    return { error: issue(e) };
  }
  redirect(`/inbox/${seg(receipt.conversationId)}`);
}

export default async function SimulateEnquiry() {
  await requirePerm("communications.manage");
  const { enabled } = await call<{ enabled: boolean }>(
    "admin/whatsapp-simulations",
  );
  if (!enabled) notFound();
  return (
    <div className="care">
      <Heading
        eyebrow="Inbox / Offline simulation"
        title="Simulate WhatsApp enquiry"
      >
        Record a test message in the branch inbox. No account is connected,
        nothing is sent and consent stays unchanged.
      </Heading>
      <div className="care-split">
        <section className="care-section" aria-labelledby="test-message-title">
          <h2 id="test-message-title">Incoming test message</h2>
          <p className="care-brief">
            Use fictional details only. Never enter payment or sign-in codes.
          </p>
          <ActionForm action={receive}>
            <IntakeFields
              initialId={randomUUID()}
              initialPhone={`+2547${randomInt(10000000, 99999999)}`}
            />
            <Submit>Record simulated enquiry</Submit>
          </ActionForm>
        </section>
        <aside className="care-section" aria-labelledby="after-title">
          <h2 id="after-title">After recording</h2>
          <p>
            The matching WhatsApp conversation opens for assignment or order
            linking. A new test number creates a branch contact.
          </p>
          <Link href="/inbox">Back to inbox</Link>
        </aside>
      </div>
    </div>
  );
}
