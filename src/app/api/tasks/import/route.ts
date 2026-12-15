import { withAuth, ok, fail } from "@/server/api";
import { IMPORT_MAX_BYTES, tasksWord } from "@/lib/taskImport";
import { commitImport, prepareImport } from "@/server/services/taskImport";

/**
 * Import zadan z pliku CSV / XLSX (multipart: `file`, `defaultProjectId`, `commit`).
 * Bez `commit=1` zwraca podglad i niczego nie zapisuje. Z `commit=1` zapisuje —
 * tylko gdy kazdy wiersz jest poprawny; inaczej 422 z tym samym podgladem.
 */
export const POST = withAuth("tasks", async (user, req) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return fail(422, "Wybierz plik CSV albo XLSX.");
  if (file.size > IMPORT_MAX_BYTES) {
    return fail(413, `Plik jest za duży — najwyżej ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`);
  }

  const defaultProjectId = String(form.get("defaultProjectId") ?? "").trim() || null;
  const commit = form.get("commit") === "1";
  const fileName = file.name.slice(0, 200) || "plik";

  const prepared = await prepareImport(
    user,
    Buffer.from(await file.arrayBuffer()),
    fileName,
    defaultProjectId,
  );
  if ("error" in prepared) return fail(422, prepared.error);
  if (!commit) return ok(prepared.preview);

  const { preview } = prepared;
  if (preview.valid !== preview.total) {
    const bad = preview.total - preview.valid;
    return fail(
      422,
      `${bad} ${bad === 1 ? "wiersz ma" : "wiersze mają"} błędy — popraw plik i wczytaj go ponownie.`,
      preview,
    );
  }

  const result = await commitImport(user, prepared.resolved, fileName);
  return ok(
    {
      created: result.codes.length,
      codes: result.codes,
      projectIds: result.projectIds,
      message: `Zaimportowano ${result.codes.length} ${tasksWord(result.codes.length)}.`,
    },
    201,
  );
});
