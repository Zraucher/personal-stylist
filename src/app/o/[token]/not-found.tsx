import Link from "next/link";
import Wordmark from "@/components/Wordmark";
import { EmptyState } from "@/components/ui";

export default function OpinionNotFound() {
  return (
    <main className="mx-auto max-w-md space-y-6 px-5 py-10">
      <Link href="/" aria-label="valette home">
        <Wordmark />
      </Link>
      <EmptyState title="this link doesn't work anymore" body="The look may have been deleted. Ask your friend to send a new link." />
    </main>
  );
}
