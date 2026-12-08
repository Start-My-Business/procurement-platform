import { redirect } from "next/navigation";

// Procurement is the first module. Point this at the customer dashboard once it's built.
export default function Home() {
  redirect("/procurement");
}
