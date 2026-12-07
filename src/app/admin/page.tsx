import { redirect } from "next/navigation";

// /admin has no page of its own; the waitlist page does the admin check.
export default function AdminIndex() {
  redirect("/admin/invites");
}
