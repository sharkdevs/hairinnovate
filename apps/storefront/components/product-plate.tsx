"use client";

import { useCallback, useState } from "react";
import { isCatalogueImage, isStudioIllustration } from "@hair/shared";
import type { Product } from "@/lib/api";
import { studyFor } from "./texture-studies";

const photographed = new Set(["wave", "straight", "curly", "yaki"]);

/**
 * Renders catalogue media. Staff-supplied photos always win; the four synthetic
 * studio sample paths map to their matching illustrative photo, and anything
 * unpictured (or a photo that fails to load) gets a neutral four-bundle photo
 * that never implies one particular texture.
 */
export function Plate({
  media,
  name,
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
