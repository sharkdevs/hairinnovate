import Link from "next/link";
import { api, type Category, type Products } from "@/lib/api";
import { catalogueSnapshot } from "@/lib/data-mode";
import { Streamed, settleWithin, streamBudgetMs } from "@/lib/streaming";
import { Campaign } from "@/components/campaign";
import { ProductList } from "@/components/catalogue";
import { LengthGuide } from "@/components/length-guide";
import { GridSkeleton, SectionSkeleton } from "@/components/skeletons";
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
type Services = { items: ServiceOffer[]; branches: unknown[] };
const both = <A, B>(a?: { value: A }, b?: { value: B }) =>
  a && b ? { value: [a.value, b.value] as [A, B] } : undefined;

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ texture?: string }>;
}) {
  const query = await searchParams;
  const selected =
    typeof query.texture === "string" ? query.texture.trim().slice(0, 100) : "";
  const params = new URLSearchParams({ page: "1", texture: selected });
  // Every request starts now; each section waits only for its own data.
  const filtered = selected
    ? api<Products>(`store/products?${params}`).catch(() => null)
    : Promise.resolve(null);
  const textures = api<TextureIndex>("store/textures").catch(() => null);
  // The unfiltered shelf and the length guide compare the catalogue's first 100 products.
  const all = api<Products>("store/products?page=1&pageSize=100").catch(
    () => null,
  );
  const categories = api<{ items: Category[] }>("store/categories").catch(
    () => null,
  );
  const services = api<Services>("service-types").catch(() => null);
  const settled = await settleWithin(streamBudgetMs, {
    filtered,
    textures,
    all,
    categories,
    services,
  });
  const shelfData = Promise.all([selected ? filtered : all, textures]);
  const shortcutData = Promise.all([textures, all]);
  return (
    <div className="studio-home">
      <Campaign
        wave={textures.then((t) => (t && waveTexture(t.items)) ?? null)}
      />
      <Streamed
        settled={both(settled.textures, settled.all)}
        request={shortcutData}
        fallback={<ShortcutsSkeleton />}
      >
        {([t, a]) => <Shortcuts textures={t} all={a} selected={selected} />}
      </Streamed>
      <Streamed
        settled={both(
          selected ? settled.filtered : settled.all,
          settled.textures,
        )}
        request={shelfData}
        fallback={
          <ShelfFrame
            title={selected ? `${selected} selection` : "Shop the edit"}
            href={
              selected
                ? `/shop?${new URLSearchParams({ texture: selected })}`
                : "/shop"
            }
            cta={selected ? "View selection" : "Shop all"}
          >
            <GridSkeleton />
          </ShelfFrame>
        }
      >
        {([products, t]) => (
          <Shelf products={products} textures={t} selected={selected} />
        )}
      </Streamed>
      <Streamed
        settled={settled.categories}
        request={categories}
        fallback={
          <SectionSkeleton
            className="home-choose"
            label="Loading the ways to wear hair…"
          />
        }
      >
        {(c) => <ChooseKinds categories={c} />}
      </Streamed>
      <Streamed
        settled={settled.all}
        request={all}
        fallback={<SectionSkeleton label="Loading the length guide…" />}
      >
        {(a) => <Lengths all={a} />}
      </Streamed>
      <Streamed
        settled={settled.services}
        request={services}
        fallback={<SectionSkeleton label="Loading services…" />}
      >
        {(s) => <HomeServices services={s} />}
      </Streamed>
      <Visit />
    </div>
  );
}

function activeTexture(textures: TextureIndex | null, selected: string) {
  return (
    textures?.items.find(
      ({ name }) => name.toLowerCase() === selected.toLowerCase(),
    )?.name ?? selected
  );
}

function ShortcutsSkeleton() {
  // The heading never waits for data; only the texture list is marked busy.
  return (
    <section
      className="shell texture-shortcuts"
      aria-labelledby="texture-title"
    >
      <h1 id="texture-title">Shop by texture</h1>
      <div data-skeleton="" aria-busy="true">
        <p className="sr-only">Loading textures…</p>
        <ul aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="texture-link">
              <span className="texture-photo skeleton-block" />
              <span className="skeleton-block skeleton-line short" />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Shortcuts({
  textures,
  all,
  selected,
}: {
  textures: TextureIndex | null;
  all: Products | null;
  selected: string;
}) {
  if (!textures)
    return (
      <div className="shell texture-shortcuts">
        <h1>Shop by texture</h1>
        <p className="catalogue-warning" role="status">
          Texture filters are temporarily unavailable.{" "}
          <Link href="/shop">Browse the catalogue</Link>
        </p>
      </div>
    );
  return (
    <TextureShortcuts
      textures={textures.items}
      covers={all ? textureCovers(all.items) : {}}
      selected={activeTexture(textures, selected)}
    />
  );
}

function ShelfFrame({
  title,
  href,
  cta,
  children,
}: {
  title: string;
  href: string;
  cta: string;
  children: React.ReactNode;
}) {
  return (
    <section className="edit-shelf shell" aria-label="Shop the edit">
      <div className="section-head">
        <h2>{title}</h2>
        <Link className="shop-all" href={href}>
          {cta}
          <Icon name="forward" />
        </Link>
      </div>
      {children}
    </section>
  );
}

function Shelf({
  products,
  textures,
  selected,
}: {
  products: Products | null;
  textures: TextureIndex | null;
  selected: string;
}) {
  const active = activeTexture(textures, selected);
  // A texture keeps the API's order; the unfiltered shelf shows a lead from each range.
  const shelf = products
    ? selected
      ? products.items.slice(0, 4)
      : shelfLeads(products.items)
    : null;
  return (
    <ShelfFrame
      title={active ? `${active} selection` : "Shop the edit"}
      href={
        active ? `/shop?${new URLSearchParams({ texture: active })}` : "/shop"
      }
      cta={active ? "View selection" : "Shop all"}
    >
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
    </ShelfFrame>
  );
}

function ChooseKinds({
  categories,
}: {
  categories: { items: Category[] } | null;
}) {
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
  if (!kinds.length) return null;
  return (
    <section className="home-choose shell" aria-labelledby="choose-title">
      <div className="choose-head">
        <h2 id="choose-title">
          {kinds.length > 1 ? "A complete wig, or bundles?" : kinds[0]!.title}
        </h2>
        <p>
          The difference is how the hair is worn, so it changes what to check
          before you choose.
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
  );
}

function Lengths({ all }: { all: Products | null }) {
  const lengths = all
    ? lengthGroups(all.items).map((group) => ({
        ...group,
        fall: typicalFall(group.inches),
      }))
    : [];
  if (lengths.length < 2) return null;
  return <LengthGuide lengths={lengths} counted={catalogueSnapshot()?.short} />;
}

function HomeServices({ services }: { services: Services | null }) {
  const open = !!services?.items.length && !!services.branches.length;
  const choices = open
    ? needs.filter((need) => serviceForNeed(need, services.items))
    : [];
  if (!choices.length) return null;
  return (
    <section className="home-services" aria-labelledby="home-services-title">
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
          <h2 id="home-services-title">Fittings, refreshes and custom wigs</h2>
          <p>
            Ask the team to assess a piece you own, or share a custom wig
            specification. Requests are assessed first, and any quote is yours
            to approve or decline.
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
  );
}

function Visit() {
  return (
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
  );
}
