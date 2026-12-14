import { redirect } from "next/navigation";

// DSA practice has its own page now, shown only to students who turned it on.
export default function OldDSAPage() {
  redirect("/dsa");
}
