"use client";

import Link from "next/link";
import { Suspense, use, useState } from "react";
import { Icon } from "./studio-icons";

const slides = [
  {
    key: "trio",
    title: "Straight, curls or waves: find your texture.",
    text: "Compare each option’s length, price and availability before you add it to your cart.",
    cta: "Explore the catalogue",
    href: "/shop",
    alt: "Illustrative photo: three models wearing a sleek straight bob, a curl halo and long loose waves",
  },
  {
    key: "wave",
    title: "Long waves, chosen by length.",
    text: "Pick the exact texture and length first, then check the price and availability of that option.",
    // The call to action comes from the catalogue's own wave texture (see Campaign).
    cta: "",
    href: "",
    alt: "Illustrative photo: a model with long, loose wave hair",
  },
  {
    key: "fitting",
    title: "Fittings and wig care, by request.",
    text: "Ask for a fitting, maintenance or a custom unit. After intake, check progress with your job number and private code.",
    cta: "Request a service",
    href: "/services",
    alt: "Illustrative photo: a stylist adjusting a model’s curly wig",
  },
] as const;

// The wave slide opens the catalogue's own wave texture; without one it opens the whole catalogue.
function WaveAction({ name }: { name: string | null }) {
  return (
    <Link
      className="button campaign-cta"
      href={name ? `/shop?${new URLSearchParams({ texture: name })}` : "/shop"}
    >
      {name ? `Shop ${name}` : "Browse the catalogue"}
      <Icon name="forward" />
    </Link>
  );
}
function WaveCta({ wave }: { wave: Promise<string | null> }) {
  return <WaveAction name={use(wave)} />;
}

/** `wave` streams in: the banner shows at once and its wave link follows the texture list. */
export function Campaign({ wave }: { wave: Promise<string | null> }) {
  const [index, setIndex] = useState(0);
  const count = slides.length;
  const show = (next: number) => setIndex((next + count) % count);
  return (
    <section
      className="campaign"
      aria-roledescription="carousel"
      aria-label="Featured campaigns"
    >
      <div className="campaign-track">
        {slides.map((slide, i) => {
          const active = i === index;
          return (
            <div
              key={slide.key}
              className={`campaign-slide slide-${slide.key}`}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${count}`}
              aria-hidden={active ? undefined : true}
              inert={!active}
              data-active={active || undefined}
            >
              <picture>
                <source
                  media="(max-width: 39.99rem)"
                  srcSet={`/photos/campaign/${slide.key}-phone.webp`}
                  width={800}
                  height={615}
                />
                <source
                  media="(max-width: 79.99rem)"
                  srcSet={`/photos/campaign/${slide.key}-mid.webp`}
                  width={1400}
                  height={500}
                />
                <img
                  src={`/photos/campaign/${slide.key}-wide-1440.webp`}
                  srcSet={`/photos/campaign/${slide.key}-wide-1440.webp 1440w, /photos/campaign/${slide.key}-wide.webp 2400w`}
                  sizes="100vw"
                  width={2400}
                  height={577}
                  alt={slide.alt}
                  loading={i ? "lazy" : "eager"}
                  fetchPriority={i ? "low" : "high"}
                  decoding={i ? "async" : "sync"}
                />
              </picture>
              <div className="campaign-copy">
                <h2>{slide.title}</h2>
                <p>{slide.text}</p>
                {slide.key === "wave" ? (
                  <Suspense fallback={<WaveAction name={null} />}>
                    <WaveCta wave={wave} />
                  </Suspense>
                ) : (
                  <Link className="button campaign-cta" href={slide.href}>
                    {slide.cta}
                    <Icon name="forward" />
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="campaign-controls shell">
        <button
          type="button"
          className="campaign-step"
          aria-label="Previous banner"
          onClick={() => show(index - 1)}
        >
          <Icon name="back" />
        </button>
        <div className="campaign-dots">
          {slides.map((slide, i) => (
            <button
              type="button"
              key={slide.key}
              aria-label={`Show banner ${i + 1}: ${slide.title}`}
              aria-current={i === index ? "true" : undefined}
              onClick={() => show(i)}
            />
          ))}
        </div>
        <button
          type="button"
          className="campaign-step"
          aria-label="Next banner"
          onClick={() => show(index + 1)}
        >
          <Icon name="forward" />
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {`Banner ${index + 1} of ${count}: ${slides[index]!.title}`}
      </p>
    </section>
  );
}
