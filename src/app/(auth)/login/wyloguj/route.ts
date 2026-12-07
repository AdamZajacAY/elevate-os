import { redirect } from "next/navigation";
import { signOut } from "@/lib/auth";
import { getCurrentUser } from "@/server/session";

/**
 * Wylogowanie niewaznej sesji — tu odsyla `requireUser`, gdy ciasteczko jest, ale sesja
 * juz nie obowiazuje (konto wylaczone, haslo zmienione, "wyloguj wszedzie").
 *
 * GET, bo trafia sie tu przekierowaniem. Wazna sesja NIE jest kasowana — inaczej obcy
 * link moglby wylogowac kazdego; dostaje pulpit. Kasujemy tylko to, co i tak nie dziala.
 */
export async function GET() {
  if (await getCurrentUser()) redirect("/dashboard");
  await signOut({ redirectTo: "/login?sesja=wygasla" });
}
