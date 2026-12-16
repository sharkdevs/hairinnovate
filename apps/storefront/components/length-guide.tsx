"use client";

import Link from "next/link";
import { useState } from "react";
import { RetailMoney } from "./retail-money";

export type LengthChoice = {
  inches: number;
  label: string;
  fall: string;
  options: {
    href: string;
    name: string;
    detail: string;
    price: string;
    currency: string;
    available: number;
  }[];
};

// Figure heights for a straight fall: chin, shoulders, collarbone, chest, mid-back and waist.
const stops: [number, number][] = [
  [6, 96],
  [8, 108],
  [12, 150],
  [16, 180],
  [18, 196],
  [22, 226],
  [26, 254],
  [40, 292],
];
function fallY(n: number) {
  for (let i = 1; i < stops.length; i++) {
    const [x1, y1] = stops[i]!;
    const [x0, y0] = stops[i - 1]!;
    if (n <= x1) return y0 + ((n - x0) / (x1 - x0)) * (y1 - y0);
  }
  return 292;
}
const hair = (y: number) =>
  `M72 ${y} C68 ${(y + 70) / 2} 70 90 72 66 C76 22 144 22 148 66 C150 90 152 ${(y + 70) / 2} 148 ${y} Q138 ${y + 7} 128 ${y} C130 ${(y + 84) / 2} 138 102 136 78 C132 50 88 50 84 78 C82 102 90 ${(y + 84) / 2} 92 ${y} Q82 ${y + 7} 72 ${y} Z`;

export function LengthGuide({
  lengths,
  counted,
}: {
  lengths: LengthChoice[];
  /** The date of a stock count the options come from, when it isn't live stock. */
  counted?: string;
}) {
  const [chosen, setChosen] = useState(
    lengths[Math.floor((lengths.length - 1) / 2)]!.inches,
  );
  const length = lengths.find((l) => l.inches === chosen) ?? lengths[0]!;
  const y = fallY(length.inches);
  return (
    <section className="length-guide" aria-labelledby="length-title">
      <div className="shell length-layout">
        <div className="length-intro">
          <h2 id="length-title">Find your length</h2>
          <p>
            Hair lengths are measured stretched straight. Choose one to see
            where it usually falls and the options{" "}
            {counted
              ? `counted at that length on ${counted}.`
              : "in stock at that length."}
          </p>
        </div>
        <figure className="length-figure" aria-hidden="true">
          <svg viewBox="0 0 220 300" focusable="false">
            <path
              className="figure-body"
              d="M18 300 C18 238 20 200 30 186 C44 166 78 158 100 151 L100 126 Q110 133 120 126 L120 151 C142 158 176 166 190 186 C200 200 202 238 202 300 Z"
            />
            <ellipse className="figure-head" cx="110" cy="72" rx="29" ry="36" />
            <path className="figure-hair" d={hair(y)} />
            <line className="figure-fall" x1="22" x2="198" y1={y} y2={y} />
            <text className="figure-label" x="198" y={y - 6} textAnchor="end">
              {length.label}
            </text>
          </svg>
        </figure>
        <fieldset className="length-stops">
          <legend>Length</legend>
          <div>
            {lengths.map((l) => (
              <label key={l.inches} className="length-stop">
                <input
                  type="radio"
                  name="length-guide"
                  value={l.inches}
                  checked={l.inches === length.inches}
                  onChange={() => setChosen(l.inches)}
                />
                <span>{l.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="length-readout">
          <p className="length-fall" aria-live="polite">
            <strong>{length.label}</strong> usually falls {length.fall} on
            straight hair.
          </p>
          <p className="length-note">
            Curls and waves look shorter than their stretched length, and where
            any length sits depends on your height and how the piece is worn.
          </p>
        </div>
        <div className="length-options">
          <h3>
            {counted
              ? `${length.label} options, counted ${counted}`
              : `In stock at ${length.label}`}
          </h3>
          <ul>
            {length.options.map((o) => (
              <li key={o.href}>
                <Link href={o.href} prefetch={false}>
                  <strong>{o.name}</strong>
                  {o.detail && <span>{o.detail}</span>}
                  <span className="length-price">
                    <RetailMoney amount={o.price} currency={o.currency} /> ·{" "}
                    {o.available} {counted ? "counted" : "available"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link className="shop-all" href="/shop">
            Browse every length in the catalogue
          </Link>
        </div>
      </div>
    </section>
  );
}
