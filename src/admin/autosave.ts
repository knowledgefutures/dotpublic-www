// Drafts save themselves: a second after the last change, everything changed since the
// previous save goes in one request, all or none. Leaving the editor saves at once;
// closing the tab with something unsaved asks first.

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DraftWrite, type Json } from "./api.ts";

const DELAY_MS = 1000;
const key = (type: string, id: string) => `${type}/${id}`;

export type SaveState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "saved"; at: Date }
  | { kind: "error"; message: string };

export function useAutosave(opts: { onSaved?: (saved: DraftWrite[]) => void } = {}) {
  const qc = useQueryClient();
  const queue = useRef(new Map<string, DraftWrite>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  const [problems, setProblems] = useState<Record<string, string[]>>({});
  const onSaved = useRef(opts.onSaved);
  onSaved.current = opts.onSaved;

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (inFlight.current) await inFlight.current;
    if (!queue.current.size) return;
    const batch = [...queue.current.values()];
    queue.current.clear();
    setState({ kind: "saving" });
    inFlight.current = api
      .saveDrafts(batch)
      .then((r) => {
        setProblems((p) => ({ ...p, ...r.problems }));
        setState(queue.current.size ? { kind: "pending" } : { kind: "saved", at: new Date() });
        onSaved.current?.(batch);
        void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "doc" });
      })
      .catch((e: Error) => {
        // Put them back, unless something newer has replaced them meanwhile.
        for (const w of batch)
          if (!queue.current.has(key(w.type, w.id))) queue.current.set(key(w.type, w.id), w);
        setState({ kind: "error", message: e.message });
      })
      .finally(() => {
        inFlight.current = null;
      });
    await inFlight.current;
    if (queue.current.size && !timer.current) timer.current = setTimeout(flush, DELAY_MS);
  }, [qc]);

  const save = useCallback(
    (type: string, id: string, data: Json | null) => {
      queue.current.set(key(type, id), { type, id, data });
      setState({ kind: "pending" });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, DELAY_MS);
    },
    [flush],
  );

  // Leaving the editor saves what's waiting; closing the tab first asks.
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (queue.current.size || inFlight.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      void flush();
    };
  }, [flush]);

  return { save, flush, state, problems };
}
