import Link from "next/link";
import { api, type Products } from "@/lib/api";
import { ProductList } from "@/components/catalogue";
import { Icon } from "@/components/studio-icons";
import { TextureEdit, TextureRail } from "@/components/texture-edit";
import {
  productTexture,
  studyFor,
  type TextureIndex,
} from "@/components/texture-studies";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ texture?: string }>;
}) {
  const query = await searchParams;
  const selected =
    typeof query.texture === "string" ? query.texture.trim().slice(0, 100) : "";
  const params = new URLSearchParams({ page: "1" });
  if (selected) params.set("texture", selected);
  const [products, textures] = await Promise.all([
    api<Products>(`store/products?${params}`).catch(() => null),
    api<TextureIndex>("store/textures").catch(() => null),
  ]);
  const active =
    textures?.items.find(
      ({ name }) => name.toLowerCase() === selected.toLowerCase(),
    )?.name ?? selected;
  const feature =
    products?.items.find(
      (p) =>
        productTexture(p, active || "Wave")?.toLowerCase() ===
        (active || "Wave").toLowerCase(),
    ) ?? products?.items[0];
  const study = studyFor(
    active || (feature && productTexture(feature, "Wave")),
  );
  return (
    <div className="studio-home">
      {textures ? (
        <TextureRail textures={textures.items} selected={active} />
      ) : (
        <p className="catalogue-warning" role="status">
          Texture filters are temporarily unavailable.{" "}
          <Link href="/shop">Browse the catalogue</Link>
        </p>
      )}
      <TextureEdit product={feature} study={study} selected={active} />
      <section className="edit-shelf" aria-label="Shop the edit">
        <div className="section-head">
          <div>
            <p className="eyebrow">On the rail</p>
            <h2>{active ? `${active} selection` : "The studio shelf"}</h2>
          </div>
          <Link
            className="shop-all"
            href={
              active
                ? `/shop?${new URLSearchParams({ texture: active })}`
                : "/shop"
            }
          >
            {active ? "View selection" : "Shop all"}
            <Icon name="arrow" />
          </Link>
        </div>
        {products ? (
          <ProductList
            items={products.items.slice(0, 4)}
            texture={active || undefined}
          />
        ) : (
          <div className="empty" role="status">
            <strong>The catalogue couldn’t be loaded</strong>
            <p>
              We can’t confirm prices or availability at the moment.{" "}
              <a
                href={
                  active ? `/?${new URLSearchParams({ texture: active })}` : "/"
                }
              >
                Try again
              </a>
              .
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
