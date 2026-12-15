import { Heading } from "@hair/ui";
export const metadata = { title: "Contact & showrooms" };
export default function Contact() {
  return (
    <>
      <Heading eyebrow="Human Hair Centre / Visit" title="Contact & showrooms">
        Visit Hair Innovate in Nairobi or Mombasa, or contact the team before
        you travel.
      </Heading>
      <div className="split">
        <section className="panel stack">
          <p className="eyebrow">Find us</p>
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
        </section>
        <aside className="panel stack">
          <p className="eyebrow">Get in touch</p>
          <h2>Talk to the team</h2>
          <p>
            <a className="quiet-link" href="tel:+254712343325">
              +254 712 343 325
            </a>
          </p>
          <p>
            Delivery is available across Kenya. Confirm the fee and timing for
            your destination with the team.
          </p>
          <a className="button" href="https://wa.me/254712343325">
            Open WhatsApp
          </a>
          <nav aria-label="Social profiles" className="actions">
            <a href="https://www.instagram.com/human.hair.centre.kenya/">
              Instagram
            </a>
            <a href="https://www.tiktok.com/@hairinnovate">TikTok</a>
            <a href="https://x.com/hair_innovate">X</a>
            <a href="https://www.facebook.com/HumanHairCentreKenyaHairInnovateKe/">
              Facebook
            </a>
          </nav>
        </aside>
      </div>
    </>
  );
}
