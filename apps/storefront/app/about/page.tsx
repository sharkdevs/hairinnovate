import { Heading } from "@hair/ui";
import Link from "next/link";

export const metadata = { title: "About Hair Innovate" };

export default function About() {
  return (
    <>
      <Heading
        eyebrow="The Human Hair Centre Kenya"
        title="About Hair Innovate"
      >
        Hair Innovate has showrooms in Nairobi and Mombasa. In person, you can
        see how the lace sits, compare textures and judge which length feels
        right.
      </Heading>
      <section className="panel stack max-w-xl">
        <h2>Bring your shortlist</h2>
        <p>
          Note the name, length and texture of the piece you want to see. Ask
          the showroom whether that exact option is there before you travel. For
          a fitting or custom wig, ask about the branch, price and appointment.
        </p>
        <div className="actions">
          <Link className="button" href="/contact">
            Find a showroom
          </Link>
          <Link href="/guide">Read the shopping guide</Link>
        </div>
      </section>
    </>
  );
}
