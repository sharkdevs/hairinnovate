import { Heading } from "@hair/ui";
import Link from "next/link";
export default function NotFound() {
  return (
    <>
      <Heading title="Page not found">
        This item or page isn’t available. If you followed a shared product
        link, the catalogue may have changed.
      </Heading>
      <Link className="button" href="/shop">
        Browse the catalogue
      </Link>
    </>
  );
}
