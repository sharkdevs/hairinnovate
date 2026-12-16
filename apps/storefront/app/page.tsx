import Link from "next/link";
import { api, type Category, type Products } from "@/lib/api";
import { catalogueSnapshot } from "@/lib/data-mode";
import { Campaign } from "@/components/campaign";
import { ProductList } from "@/components/catalogue";
import { LengthGuide } from "@/components/length-guide";
import { Icon } from "@/components/studio-icons";
import { TextureShortcuts } from "@/components/texture-shortcuts";
import { type TextureIndex } from "@/components/texture-studies";
import {
  lengthGroups,
  shelfLeads,
  textureCovers,
  typicalFall,
  waveTexture,
} from "@/lib/home-guide";
import { needs, serviceForNeed, type ServiceOffer } from "@/lib/service-needs";

const shopCategory = (slug: string) =>
  `/shop?${new URLSearchParams({ category: slug })}`;

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ texture?: string }>;
}) {
  const query = await searchParams;
  const selected =
    typeof query.texture === "string" ? query.texture.trim().slice(0, 100) : "";
  const params = new URLSearchParams({ page: "1", texture: selected });
  const [filtered, textures, all, categories, services] = await Promise.all([
    selected
      ? api<Products>(`store/products?${params}`).catch(() => null)
      : null,
    api<TextureIndex>("store/textures").catch(() => null),
    // The unfiltered shelf and the length guide compare the catalogue's first 100 products.
    api<Products>("store/products?page=1&pageSize=100").catch(() => null),
    api<{ items: Category[] }>("store/categories").catch(() => null),
    api<{ items: ServiceOffer[]; branches: unknown[] }>("service-types").catch(
      () => null,
    ),
  ]);
  // A texture keeps the API's order; the unfiltered shelf shows a lead from each range.
  const shelf = selected
    ? filtered?.items.slice(0, 4)
    : all && shelfLeads(all.items);
  const active =
    textures?.items.find(
      ({ name }) => name.toLowerCase() === selected.toLowerCase(),
    )?.name ?? selected;
  const slugs = new Set(categories?.items.map((c) => c.slug));
  const kinds = [
    {
      slug: "wigs",
      title: "A complete wig",
      body: "The hair arrives already attached to a cap, ready to wear or to be fitted.",
      checks: [
        "Check the cap size.",
        "Check the lace: a frontal or a closure, and its size.",
        "Then choose the texture and length.",
      ],
      cta: "Shop wigs",
      image: "wig",
      alt: "Style example: a complete lace-front wig against a blue background; not a specific product",
    },
    {
      slug: "bundles",
      title: "Bundles of separate wefts",
      body: "Lengths of hair sewn along a weft, for your stylist to install and blend into your own look.",
      checks: [
        "Check the length of each bundle.",
        "Ask your stylist how many bundles your look needs.",
        "Then match the texture across them.",
      ],
      cta: "Shop bundles",
      image: "wefts",
      alt: "Style example: two separate hair wefts against a sky-blue background; not a specific product or pack size",
    },
  ].filter((kind) => slugs.has(kind.slug));
  const lengths = all
    ? lengthGroups(all.items).map((group) => ({
        ...group,
        fall: typicalFall(group.inches),
      }))
    : [];
  const open = !!services?.items.length && !!services.branches.length;
  const choices = open
    ? needs.filter((need) => serviceForNeed(need, services.items))
    : [];
  return (
    <div className="studio-home">
      <Campaign wave={(textures && waveTexture(textures.items)) ?? null} />
      {textures ? (
        <TextureShortcuts
          textures={textures.items}
          covers={all ? textureCovers(all.items) : {}}
          selected={active}
        />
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
        {shelf ? (
          <ProductList
            items={shelf}
            texture={active || undefined}
            counted={catalogueSnapshot()?.day}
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

      {kinds.length > 0 && (
        <section className="home-choose shell" aria-labelledby="choose-title">
          <div className="choose-head">
            <h2 id="choose-title">
              {kinds.length > 1
                ? "A complete wig, or bundles?"
                : kinds[0]!.title}
            </h2>
            <p>
              The difference is how the hair is worn, so it changes what to
              check before you choose.
            </p>
          </div>
          <div className="choose-pair">
            {kinds.map((kind) => (
              <article key={kind.slug} className="choose-kind">
                <picture>
                  <source
                    media="(max-width: 39.99rem)"
                    srcSet={`/photos/sections/${kind.image}-720.webp`}
                  />
                  <img
                    src={`/photos/sections/${kind.image}-1200.webp`}
                    width={1200}
                    height={800}
                    alt={kind.alt}
                    loading="lazy"
                  />
                </picture>
                <h3>{kind.title}</h3>
                <p>{kind.body}</p>
                <ul className="choose-checks">
                  {kind.checks.map((check) => (
                    <li key={check}>{check}</li>
                  ))}
                </ul>
                <Link className="button" href={shopCategory(kind.slug)}>
                  {kind.cta}
                  <Icon name="forward" />
                </Link>
              </article>
            ))}
          </div>
        </section>
      )}

      {lengths.length > 1 && (
        <LengthGuide lengths={lengths} counted={catalogueSnapshot()?.short} />
      )}

      {choices.length > 0 && (
        <section
          className="home-services"
          aria-labelledby="home-services-title"
        >
          <div className="shell home-services-layout">
            <figure className="home-services-photo">
              <img
                src="/photos/sections/services.webp"
                width={1200}
                height={800}
                alt="Illustrative photo: a stylist shaping a wig on a block; not a member of staff or a real job"
                loading="lazy"
              />
            </figure>
            <div className="home-services-copy">
              <h2 id="home-services-title">
                Fittings, refreshes and custom wigs
              </h2>
              <p>
                Ask the team to assess a piece you own, or share a custom wig
                specification. Requests are assessed first, and any quote is
                yours to approve or decline.
              </p>
              <ul className="need-list">
                {choices.map((need) => (
                  <li key={need.id}>
                    <Link
                      className="need-link"
                      href={`/services?need=${need.id}#request`}
                    >
                      <strong>{need.title}</strong>
                      <span>{need.summary}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p>
                <Link className="quiet-link" href="/services/status">
                  Check a job you’ve already handed over
                </Link>
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="home-visit shell" aria-labelledby="visit-title">
        <div className="home-visit-copy">
          <h2 id="visit-title">Prefer to see it in person?</h2>
          <p>
            Visit a showroom in Nairobi or Mombasa. Call ahead for opening hours
            and to check a particular piece.
          </p>
          <div className="visit-places">
            <div>
              <h3>Nairobi</h3>
              <address>
                Jubilee Building, first floor
                <br />
                Moktar Daddah Street, opposite Family Bank Towers
              </address>
            </div>
            <div>
              <h3>Mombasa</h3>
              <address>
                SBS Mall, basement
                <br />
                Marikiti, Mombasa
              </address>
            </div>
          </div>
          <div className="actions">
            <Link className="button secondary" href="/contact">
              Contact &amp; showrooms
            </Link>
            <Link className="quiet-link" href="/guide">
              Read the shopping guide
            </Link>
          </div>
        </div>
        <figure className="home-visit-photo">
          <img
            src="/photos/sections/contact.webp"
            width={1400}
            height={787}
            alt="Illustrative photo: two women comparing a hair bundle; not a showroom, customer or member of staff"
            loading="lazy"
          />
        </figure>
      </section>
    </div>
  );
}
