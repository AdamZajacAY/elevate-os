import { withAuth, ok } from "@/server/api";
import { globalSearch } from "@/server/services/search";

/** Wyszukiwarka globalna — `?q=`, min. 2 znaki; wyniki w zakresie roli. */
export const GET = withAuth("dashboard", async (user, req) => {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return ok({ q, groups: await globalSearch(user.role, user.id, q) });
});
