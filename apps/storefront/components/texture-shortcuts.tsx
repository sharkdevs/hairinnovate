import Link from "next/link";
import { sortedTextures, studyFor, type TextureIndex } from "./texture-studies";

const portraits = new Set(["curly", "straight", "wave", "yaki"]);

export function TextureShortcuts({
  textures,
  selected,
}: {
  textures: TextureIndex["items"];
  selected: string;
}) {
  return (
    <section
      className="texture-shortcuts shell"
      aria-labelledby="texture-title"
    >
      <h1 id="texture-title">Shop by texture</h1>
      <nav aria-labelledby="texture-title">
        <ul>
          <li>
            <Link
              className="texture-link"
              href="/"
              scroll={false}
              aria-current={!selected ? "page" : undefined}
            >
              <span className="texture-photo is-all">
                <img
                  src="/photos/catalogue/assortment.webp"
                  alt=""
                  width={240}
                  height={240}
                />
              </span>
              <span className="texture-name">
                All<span className="sr-only"> textures</span>
              </span>
            </Link>
          </li>
          {sortedTextures(textures).map(({ name }) => {
            const key = studyFor(name).key;
            return (
              <li key={name}>
                <Link
                  className="texture-link"
                  href={`/?${new URLSearchParams({ texture: name })}`}
                  scroll={false}
                  aria-current={selected === name ? "page" : undefined}
                >
                  <span className="texture-photo">
                    {portraits.has(key) ? (
                      <img
                        src={`/photos/textures/${key}.webp`}
                        alt=""
                        width={240}
                        height={240}
                      />
                    ) : (
                      <span className="texture-initial" aria-hidden="true">
                        {name.slice(0, 1)}
                      </span>
                    )}
                  </span>
                  <span className="texture-name">{name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </section>
  );
}
