import Link from "next/link";

/** The two admin pages, linked from each other. */
export function AdminNav({ current }: { current: "invites" | "spend" }) {
  const links = [
    { id: "invites", href: "/admin/invites", label: "Waitlist" },
    { id: "spend", href: "/admin/spend", label: "AI spend" },
  ] as const;
  return (
    <nav aria-label="Admin" className="flex gap-4 text-sm">
      {links.map((l) => (
        <Link key={l.id} href={l.href} aria-current={l.id === current ? "page" : undefined} className="tap font-semibold text-stone-600 underline-offset-4 hover:text-stone-900 aria-[current=page]:text-stone-900 aria-[current=page]:underline">
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
