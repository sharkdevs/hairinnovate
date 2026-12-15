import Link from "next/link";
import { mediaForTexture } from "@hair/shared";
import type { Product } from "@/lib/api";
import { demoProduct, ProductPrice, ProductStock } from "./catalogue";
import { detailHref } from "@/lib/catalogue-selection";
import { Plate } from "./product-plate";
import { Icon } from "./studio-icons";
import {
  sortedTextures,
  StrandStudy,
  studyFor,
  TextureMark,
  type Study,
  type TextureIndex,
} from "./texture-studies";

export function TextureRail({
  textures,
  selected,
}: {
  textures: TextureIndex["items"];
  selected: string;
}) {
  return (
    <nav className="texture-rail" aria-label="Shop by texture">
      <span className="rail-label">
        <Icon name="sliders" /> Shop by texture
      </span>
      <div className="texture-links">
        <Link
          className="texture-chip"
          href="/"
          scroll={false}
          aria-current={!selected ? "page" : undefined}
          aria-label="All textures"
        >
          <span>
            All<span className="chip-detail"> textures</span>
          </span>
        </Link>
        {sortedTextures(textures).map(({ name }) => (
          <Link
            className="texture-chip"
            key={name}
            href={`/?${new URLSearchParams({ texture: name })}`}
            scroll={false}
            aria-current={selected === name ? "page" : undefined}
          >
            <TextureMark kind={studyFor(name).key} />
            {name}
          </Link>
        ))}
      </div>
    </nav>
  );
}

function StudioDesk() {
  return (
    <aside className="studio-desk" aria-label="Studio directory">
      <Link href="/services" className="desk-card service-card">
        <span className="desk-top">
          <Icon name="cut" />
          <Icon name="arrow" />
        </span>
        <span className="desk-copy">
          <span className="studio-label">At the atelier</span>
          <strong>Service desk</strong>
          <span>Make a request for your piece.</span>
        </span>
      </Link>
      <Link href="/contact" className="desk-card visit-card">
        <span className="desk-top">
          <Icon name="store" />
          <Icon name="arrow" />
        </span>
        <span className="desk-copy">
          <span className="studio-label">Visit in person</span>
          <strong>Our showrooms</strong>
          <span>Nairobi &amp; Mombasa</span>
        </span>
      </Link>
    </aside>
  );
}

export function TextureEdit({
  product,
  study,
  selected,
}: {
  product?: Product;
  study: Study;
  selected: string;
}) {
  const split = study.headline.lastIndexOf(" ") + 1;
  const featuredTexture =
    selected ||
    (product?.variants.some((v) => v.attributes?.Texture === study.name)
      ? study.name
      : undefined);
  return (
    <section
      className={`edit-spread mood-${study.key}`}
      aria-label="Featured style"
    >
      <div className="cover-tile">
        <Plate
          eager
          media={product && mediaForTexture(product.media, featuredTexture)[0]}
          name={product?.name || "Atelier texture study"}
          texture={study.name}
        />
        <span className="cover-caption">
          <span className="registration" aria-hidden="true" />
          The portrait series
        </span>
        {product && (
          <Link
            className="inset-product"
            href={detailHref(product, featuredTexture)}
          >
            <span>
              <span className="studio-label">
                {demoProduct(product)
                  ? "Catalogue sample"
                  : product.category.name}
              </span>
              <strong>{product.name}</strong>
              <span className="inset-price">
                <ProductPrice product={product} texture={featuredTexture} />
                <ProductStock product={product} texture={featuredTexture} />
              </span>
            </span>
            <span className="round-arrow">
              <Icon name="arrow" />
            </span>
          </Link>
        )}
      </div>
      <div className="edit-feature">
        <div className="feature-copy">
          <div className="feature-id">
            <span className="studio-label">The texture edit</span>
            <span className="edition">Study {study.number}</span>
          </div>
          <h1>
            {study.headline.slice(0, split)}
            <em>{study.headline.slice(split)}</em>
          </h1>
          <p>{study.description}</p>
          <Link
            className="button"
            href={
              selected
                ? `/shop?${new URLSearchParams({ texture: selected })}`
                : "/shop"
            }
          >
            {selected ? `Shop ${selected}` : "Explore the catalogue"}
            <Icon name="arrow" />
          </Link>
        </div>
        <div className="swatch-sheet" aria-hidden="true">
          <StrandStudy kind={study.key} />
          <span className="swatch-note">
            {study.name} <i>/</i> Strand study
          </span>
        </div>
      </div>
      <StudioDesk />
    </section>
  );
}
