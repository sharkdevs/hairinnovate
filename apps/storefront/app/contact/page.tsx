import { Heading } from "@hair/ui";
export const metadata = { title: "Contact & showrooms" };
export default function Contact() {
  return (
    <>
      <Heading title="Contact & showrooms">
        Our Nairobi and Mombasa showrooms handle real enquiries. For help with a
        test order or trade account, ask your pilot or training contact, not a
        showroom.
      </Heading>
      <div className="split">
        <section className="panel stack">
          <h2>Our showrooms</h2>
          <div className="record">
            <h3>Nairobi</h3>
            <address>
              Jubilee Building, first floor
              <br />
              Moktar Daddah Street, opposite Family Bank Towers
            </address>
          </div>
          <div className="record">
            <h3>Mombasa</h3>
            <address>
              SBS Mall, basement
              <br />
              Marikiti, Mombasa
            </address>
          </div>
          <p className="muted">
            Call ahead for opening hours and to check a particular piece.
          </p>
          <figure className="page-photo photo-wide">
            <img
              src="/photos/sections/contact.webp"
              width={1400}
              height={787}
              alt="Illustrative photo: two women comparing a hair bundle; not a showroom, customer or member of staff"
              loading="lazy"
            />
          </figure>
        </section>
        <aside className="panel stack">
          <h2>Talk to the team</h2>
          <p className="notice" role="note" id="live-contacts">
            <strong>These are real business contacts.</strong> Never send test
            orders, personal details or private codes.
          </p>
          <p>
            <a
              className="quiet-link"
              href="tel:+254712343325"
              aria-describedby="live-contacts"
            >
              +254 712 343 325
            </a>
          </p>
          <p>
            Delivery within Kenya depends on your destination. Confirm
            availability, the fee and expected timing before ordering.
          </p>
          <a
            className="button"
            href="https://wa.me/254712343325"
            aria-describedby="live-contacts"
          >
            Open WhatsApp
          </a>
          <nav aria-label="Social profiles" className="actions">
            <a
              href="https://www.instagram.com/human.hair.centre.kenya/"
              aria-describedby="live-contacts"
            >
              Instagram
            </a>
            <a
              href="https://www.tiktok.com/@hairinnovate"
              aria-describedby="live-contacts"
            >
              TikTok
            </a>
            <a
              href="https://x.com/hair_innovate"
              aria-describedby="live-contacts"
            >
              X
            </a>
            <a
              href="https://www.facebook.com/HumanHairCentreKenyaHairInnovateKe/"
              aria-describedby="live-contacts"
            >
              Facebook
            </a>
          </nav>
        </aside>
      </div>
    </>
  );
}
