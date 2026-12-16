import { Heading } from "@hair/ui";
import Link from "next/link";

export const metadata = { title: "About Hair Innovate" };

export default function About() {
  return (
    <div className="with-photo">
      <div className="stack">
        <Heading title="About Hair Innovate">
          Hair Innovate has showrooms in Nairobi and Mombasa. In person, you can
          see how the lace sits, compare textures and judge which length feels
          right.
        </Heading>
        <section className="panel stack">
          <h2>Bring your shortlist</h2>
          <p>
            Note the name, length and texture of the piece you want to see. Ask
            the showroom whether that exact option is there before you travel.
            For a fitting or custom wig, ask about the branch, price and
            appointment.
          </p>
          <div className="actions">
            <Link className="button" href="/contact">
              Find a showroom
            </Link>
            <Link href="/guide">Read the shopping guide</Link>
          </div>
        </section>
      </div>
      <figure className="page-photo photo-square">
        <img
          src="/photos/sections/about.webp"
          width={960}
          height={960}
          alt="Illustrative photo: a model with a sleek straight bob against a raspberry backdrop; not a customer or member of staff"
          loading="lazy"
        />
      </figure>
    </div>
  );
}
