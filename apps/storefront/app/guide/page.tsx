import { Heading } from "@hair/ui";
import Link from "next/link";
import { catalogueSnapshot } from "@/lib/data-mode";

export const metadata = { title: "Shopping guide & FAQs" };

export default function Guide() {
  const snapshot = catalogueSnapshot();
  return (
    <>
      <div className="with-photo guide-intro">
        <div>
          <Heading title="Shopping guide & FAQs">
            Choosing a piece, checking delivery or trying the pilot checkout?
            Start here.
          </Heading>
          <nav className="actions mb-5" aria-label="In this guide">
            <Link href="#fulfilment">Pickup &amp; delivery</Link>
            <Link href="#faqs">Frequently asked questions</Link>
            <Link href="#pilot">Pilot data, returns &amp; terms</Link>
          </nav>
        </div>
        <figure className="page-photo photo-guide">
          <img
            src="/photos/sections/guide.webp"
            width={1200}
            height={800}
            alt={
              snapshot
                ? "Style illustration of four hair swatches: wavy, straight, curly and finely textured"
                : "Illustrative close-up of four hair swatches, left to right: Wave, Straight, Curly and Yaki"
            }
            loading="lazy"
          />
          <figcaption>
            {snapshot
              ? "Texture styles, illustrated. The shop lists the textures in this stock sheet."
              : "Textures, left to right: Wave, Straight, Curly and Yaki."}
          </figcaption>
        </figure>
      </div>
      <div className="collection max-w-3xl">
        <section id="fulfilment" className="panel stack">
          <h2>Pickup &amp; delivery</h2>
          <p>
            For a showroom pickup, check the exact unit, branch and opening
            hours before travelling. For delivery within Kenya, give the team
            the item name and your town or area. Confirm availability, the fee
            and expected timing before ordering.
          </p>
          <p>
            The pilot lets you try pickup and, when a test fee is shown,
            delivery. Neither schedules a real collection or dispatch.
          </p>
          <Link href="/contact">Find showroom contact details</Link>
        </section>
        <section id="faqs" className="panel stack">
          <h2>Frequently asked questions</h2>
          <h3>Can I get a different length?</h3>
          <p>
            Check the options on the product page. If the length you want isn't
            listed, ask about that style and length together. A similar texture
            doesn't mean the same unit is available.
          </p>
          <h3>Can I see the lace or arrange installation?</h3>
          <p>
            Ask the Nairobi showroom to check the piece before a visit. If you
            want installation, confirm what is included for that wig and whether
            the branch has an appointment before travelling.
          </p>
          <h3>How do I enquire for a salon or resale?</h3>
          <p>
            Send the team your styles, lengths and quantities to request a
            quote. In this pilot, only an approved trade account can review its
            trade prices and minimums.
          </p>
        </section>
        <section id="pilot" className="panel stack">
          <h2>Pilot data, returns &amp; terms</h2>
          <h3>What details should I enter?</h3>
          <p>
            Use fictional names, phone numbers and delivery addresses. These
            details are stored with test orders. Keep the order reference and
            private access code together: anyone with both can view the order.
            Never enter real payment details.
          </p>
          <h3>What does a pilot service request do?</h3>
          <p>
            A test request on the Services page is recorded in the pilot only,
            with the fictional name, phone number and description you enter. It
            does not make a real booking, dispatch anything or send a message to
            a branch, so there is no need to call or visit a showroom about it.
          </p>
          <p>
            Its reference starts REQ-. Keep it for the pilot intake rehearsal:
            the pilot operator finds the request by that reference and the phone
            number you entered. A job number (JOB-…) and private service code
            are different. They are issued only when intake is recorded, and
            they are what Service updates asks for.
          </p>
          <h3>What are the return or exchange conditions?</h3>
          <p>
            For a wig, lace piece or custom order, ask Hair Innovate to confirm
            the conditions for that item before buying. The pilot does not set
            return deadlines, eligibility or refund terms.
          </p>
          <h3>Is a pilot checkout a real purchase?</h3>
          <p>
            No.{" "}
            {snapshot
              ? `Products and prices come from Hair Innovate’s ${snapshot.label} stock sheet, and its stock counts are from that date, not current availability.`
              : "The sample catalogue, stock and prices are for testing."}{" "}
            A test checkout does not take money or place a showroom order.
            Confirm the total and payment instructions directly with Hair
            Innovate for a real purchase; the WhatsApp number is not a payment
            instruction.
          </p>
          <Link href="/contact">Contact Hair Innovate</Link>
        </section>
      </div>
    </>
  );
}
