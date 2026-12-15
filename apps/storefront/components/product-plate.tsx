"use client";

import { useState } from "react";
import { isCatalogueImage, isStudioIllustration } from "@hair/shared";
import type { Product } from "@/lib/api";
import { studyFor } from "./texture-studies";

export function Plate({
  media,
  name,
  texture,
  eager = false,
}: {
  media?: Product["media"][number];
  name: string;
  texture?: string;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const url =
    media && isCatalogueImage(media.url) && failed !== media.url
      ? media.url
      : undefined;
  const isStudioAsset = isStudioIllustration(url);
  const illustrated = !url || isStudioAsset;
  const study = studyFor(
    isStudioAsset ? url?.slice("/illustrations/".length, -4) : texture,
  );
  const src = url ?? `/illustrations/${study.key}.svg`;
  const caption =
    study.key === "studio" ? "Studio illustration" : "Texture illustration";
  return (
    <figure className="product-plate">
      <img
        src={src}
        alt={
          illustrated
            ? `${caption} · ${study.name}; not a product photograph`
            : media?.alt || name
        }
        width={400}
        height={440}
        loading={eager ? "eager" : "lazy"}
        decoding={eager ? "sync" : "async"}
        referrerPolicy="no-referrer"
        onError={url && !isStudioAsset ? () => setFailed(url) : undefined}
      />
      {illustrated && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
