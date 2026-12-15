import type { Product } from "@/lib/api";

const studies = [
  {
    name: "Wave",
    key: "wave",
    number: "01",
    headline: "Soft in motion.",
    description: "Follow the long, loose bends of the wave edit.",
  },
  {
    name: "Straight",
    key: "straight",
    number: "02",
    headline: "A clean line.",
    description:
      "Explore smooth lengths, crisp edges and a quieter silhouette.",
  },
  {
    name: "Curly",
    key: "curly",
    number: "03",
    headline: "Full circle.",
    description: "A study in rounded shapes, close coils and generous volume.",
  },
  {
    name: "Yaki",
    key: "yaki",
    number: "04",
    headline: "In fine detail.",
    description: "Look closer at the softly ridged surface of the Yaki edit.",
  },
] as const;

export function studyFor(texture?: string) {
  return (
    studies.find(
      (study) => study.name.toLowerCase() === texture?.toLowerCase(),
    ) ?? {
      name: texture || "Studio",
      key: "studio",
      number: "—",
      headline: texture ? "In the studio." : "Find your texture.",
      description: texture
        ? `Explore the ${texture} selection from the catalogue.`
        : "Browse the collection by silhouette, finish and texture.",
    }
  );
}
export type Study = ReturnType<typeof studyFor>;
export type TextureIndex = { items: { name: string }[] };

export function productTexture(product: Product, selected = "") {
  const textures = product.variants
    .map((v) => v.attributes?.Texture)
    .filter(Boolean);
  return (
    textures.find((name) => name?.toLowerCase() === selected.toLowerCase()) ??
    textures[0]
  );
}
export function sortedTextures(items: TextureIndex["items"]) {
  return [...items].sort((a, b) => {
    const rank = (name: string) => {
      const i = studies.findIndex(
        (s) => s.name.toLowerCase() === name.toLowerCase(),
      );
      return i < 0 ? studies.length : i;
    };
    return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);
  });
}
export function TextureMark({ kind }: { kind: string }) {
  const line =
    kind === "wave"
      ? "M1 12C8-1 15-1 22 8s13 9 23-5"
      : kind === "curly"
        ? "M0 13c4-5 5-11 11-11 8 0 5 10 0 10-6 0-3-7 3-7 5 0 7 11 13 9 5-1 6-14 12-13 6 0 5 8 0 9"
        : kind === "yaki"
          ? "m0 14 7-6 3 1 4-5 4 2 6-5 3 2 7-5 3 2 7-4"
          : kind === "straight"
            ? "M0 13 45 0"
            : "M1 13q19-15 44-7";
  return (
    <svg
      className="texture-mark"
      aria-hidden="true"
      viewBox="0 0 44 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      {[0, 3.5, 7].map((dy) => (
        <path key={dy} d={line} transform={`translate(0 ${dy})`} />
      ))}
    </svg>
  );
}

export function StrandStudy({ kind }: { kind: string }) {
  const strands = Array.from({ length: 44 }, (_, i) => {
    const t = i / 43;
    if (kind === "straight")
      return `M${-40 + 60 * t} ${160 + 55 * t}C95 ${130 + 55 * t} 190 ${15 + 90 * t} 464 ${-45 + 98 * t}`;
    if (kind === "curly")
      return `M-25 ${120 + 32 * t}C40 ${170 + 36 * t} 53 ${22 - 21 * t} 124 ${41 + 29 * t}S172 ${154 - 30 * t} 113 ${132 - 22 * t}C70 ${116 - 22 * t} 141 ${36 + 13 * t} 203 ${65 + 30 * t}S249 ${199 - 23 * t} 203 ${166 - 12 * t}C150 ${134 - 12 * t} 284 ${23 - 29 * t} 315 ${58 + 17 * t}S294 ${144 - 20 * t} 277 ${110 - 8 * t}C262 ${66 - 15 * t} 360 ${34 - 28 * t} 452 ${25 - 40 * t}`;
    if (kind === "yaki")
      return `M-20 ${133 + 35 * t}l45 -8 19 3 25 -14 14 1 27 -17 12 2 33 -20 11 2 27 -17 11 2 29 -15 12 3 28 -12 12 4 29 -11 15 4 30 -9 13 3 60 -11`;
    return `M-25 ${107 + 70 * t}C${55 + 20 * t} ${142 + 70 * t} ${72 + 15 * t} ${12 - 5 * t} ${151 + 10 * t} ${35 + 40 * t}S${237 + 10 * t} ${178 + 10 * t} ${312 + 20 * t} ${105 - 15 * t}S412 ${-5 - 25 * t} 484 ${44 + 15 * t}`;
  });
  return (
    <svg
      className="strand-study"
      aria-hidden="true"
      viewBox="0 0 440 180"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      stroke="currentColor"
      strokeWidth=".78"
      strokeLinejoin="round"
    >
      {strands.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
