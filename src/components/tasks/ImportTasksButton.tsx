"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImportTasksDialog } from "@/components/tasks/ImportTasksDialog";

/** Import zadan z karty projektu — wiersze bez kodu projektu trafiaja do tego projektu. */
export function ImportTasksButton({ project }: { project: { id: string; code: string; name: string } }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[12.5px] font-semibold text-accent hover:underline"
      >
        Importuj
      </button>
      {open && (
        <ImportTasksDialog
          projects={[project]}
          defaultProjectId={project.id}
          lockProject
          onClose={() => setOpen(false)}
          onImported={() => router.refresh()}
        />
      )}
    </>
  );
}
