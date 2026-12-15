import { Heading } from "@hair/ui";
import Link from "next/link";
export default function NotFound() {
  return (
    <>
      <Heading title="Page not found">
        This item or page isn’t available.
      </Heading>
      <Link className="button" href="/shop">
        Browse the catalogue
      </Link>
    </>
  );
}
