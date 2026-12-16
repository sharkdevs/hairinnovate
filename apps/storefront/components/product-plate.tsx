"use client";

import { useCallback, useState } from "react";
import { isCatalogueImage, isStudioIllustration } from "@hair/shared";
import type { Product } from "@/lib/api";
import { studyFor } from "./texture-studies";

const photographed = new Set(["wave", "straight", "curly", "yaki"]);

/**
 * Renders catalogue media. Staff-supplied and imported photos always win; the four synthetic
 * studio sample paths map to their matching illustrative photo. Anything unpictured (or a
 * photo that fails to load) gets a neutral four-bundle photo when it is known to be hair,
 * and a plain "no photo" tile otherwise, so a tool never shows hair.
 */
export function Plate({
  media,
  name,
  texture,
  hair = Boolean(texture),
  eager = false,
}: {
  media?: Product["media"][number];
  name: string;
  texture?: string;
  /** Known to be hair: it has a texture or belongs to a hair range. */
  hair?: boolean;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const url =
    media && isCatalogueImage(media.url) && failed !== media.url
      ? media.url
      : undefined;
  const isStudioAsset = isStudioIllustration(url);
  const study = isStudioAsset
    ? studyFor(url?.slice("/illustrations/".length, -4))
    : undefined;
  const key = study && photographed.has(study.key) ? study.key : undefined;
  const genuine = url && !isStudioAsset ? url : undefined;
  // A server-rendered photo can fail before hydration attaches onError; catch that case on mount.
  const detectEarlyFailure = useCallback(
    (img: HTMLImageElement | null) => {
      if (genuine && img?.complete && !img.naturalWidth)
        img.decode().catch(() => setFailed(genuine));
    },
    [genuine],
  );
  if (!genuine && !key && !hair)
    return (
      <figure
        className="product-plate is-neutral"
        role="img"
        aria-label="No photograph of this item yet"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <rect x="3.5" y="5" width="17" height="14" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m4 17 5-4.5 3.5 3 2.5-2 5 4" />
        </svg>
      </figure>
    );
  const src = genuine ?? `/photos/catalogue/${key ?? "assortment"}.webp`;
  const alt = genuine
    ? media?.alt || name
    : key
      ? `Illustrative photo · ${study!.name} texture; not a photograph of this product`
      : "Illustrative photo of four hair bundles; not a photograph of this product";
  return (
    <figure
      className={`product-plate ${genuine ? "is-photo" : key ? "is-cutout" : "is-assortment"}`}
    >
      <img
        ref={detectEarlyFailure}
        src={src}
        alt={alt}
        width={560}
        height={560}
        loading={eager ? "eager" : "lazy"}
        decoding={eager ? "sync" : "async"}
        referrerPolicy="no-referrer"
        onError={genuine ? () => setFailed(genuine) : undefined}
      />
    </figure>
  );
}
