import Link from "next/link";
import { Heading } from "@hair/ui";
export default function Restricted() {
  return (
    <>
      <Heading
        eyebrow="Staff workspace / Permissions"
        title="Access restricted"
      >
        Your current permissions do not include this action.
      </Heading>
      <Link href="/" className="button">
        Return to dashboard
      </Link>
    </>
  );
}
