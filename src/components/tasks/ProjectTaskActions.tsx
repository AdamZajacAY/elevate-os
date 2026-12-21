"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { NewTaskDialog } from "@/components/NewTaskDialog";
import { ImportTasksDialog } from "@/components/tasks/ImportTasksDialog";

type Project = { id: string; code: string; name: string; stages: { id: string; name: string }[] };

/**
 * Akcje sekcji "Zadania" na karcie projektu: nowe zadanie (z wyborem etapu) i import
 * z pliku. Projekt jest staly — wiersze pliku bez kodu projektu trafiaja do niego.
 */
export function ProjectTaskActions({
  project,
  assignees,
}: {
  project: Project;
  assignees: { id: string; fullName: string }[];
}) {
  const [open, setOpen] = useState<"new" | "import" | null>(null);
  const router = useRouter();
  const close = () => setOpen(null);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen("new")}
        className="text-[12.5px] font-semibold text-accent hover:underline"
      >
        + Nowe zadanie
      </button>
      <button
        type="button"
        onClick={() => setOpen("import")}
        className="text-[12.5px] font-semibold text-accent hover:underline"
      >
        Importuj
      </button>
      {open === "new" && (
        <NewTaskDialog
          projects={[project]}
          assignees={assignees}
          defaultProjectId={project.id}
          onClose={close}
          onCreated={() => {
            close();
            router.refresh();
          }}
        />
      )}
      {open === "import" && (
        <ImportTasksDialog
          projects={[project]}
          defaultProjectId={project.id}
          lockProject
          onClose={close}
          onImported={() => router.refresh()}
        />
      )}
    </>
  );
}
