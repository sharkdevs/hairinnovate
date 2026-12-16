import Link from "next/link";
import { api, type Products } from "@/lib/api";
import { Campaign } from "@/components/campaign";
import { ProductList } from "@/components/catalogue";
import { Icon } from "@/components/studio-icons";
import { TextureShortcuts } from "@/components/texture-shortcuts";
import { type TextureIndex } from "@/components/texture-studies";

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
  return (
    <div className="studio-home">
      <Campaign />
      {textures ? (
        <TextureShortcuts textures={textures.items} selected={active} />
      ) : (
        <div className="shell texture-shortcuts">
          <h1>Shop by texture</h1>
          <p className="catalogue-warning" role="status">
            Texture filters are temporarily unavailable.{" "}
            <Link href="/shop">Browse the catalogue</Link>
          </p>
        </div>
      )}
      <section className="edit-shelf shell" aria-label="Shop the edit">
        <div className="section-head">
          <h2>{active ? `${active} selection` : "Shop the edit"}</h2>
          <Link
            className="shop-all"
            href={
              active
                ? `/shop?${new URLSearchParams({ texture: active })}`
                : "/shop"
            }
          >
            {active ? "View selection" : "Shop all"}
            <Icon name="forward" />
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
