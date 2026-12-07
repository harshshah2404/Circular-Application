import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Access Control" };

export default function AccessControlPage() {
  redirect("/master-data");
}
