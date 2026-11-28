import { redirect } from "next/navigation";

// No marketing landing page: the app opens straight to the dashboard (login redirects if needed).
export default function Root() {
  redirect("/dashboard");
}
