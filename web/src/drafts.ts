// Per-conversation composer drafts: text + attachments survive switching conversations
// (module store) and reloads (localStorage, uploaded files only).

import { useCallback, useSyncExternalStore } from "react";
import { attachmentRef } from "../../shared/attachments.ts";
import { uploadFile } from "./lib.ts";
import { t } from "./i18n.ts";

export interface DraftFile {
  id: number;
  /** Number shown in the text reference, e.g. 1 for "[Image #1]". */
  ref: number;
  image: boolean;
  label: string;
  /** Local preview while uploading (object URL), or null. */
  preview: string | null;
  path: string | null;
  /** Name in the uploads folder, for the preview once uploaded. */
  upload: string | null;
  error: string | null;
}

export interface Draft {
  text: string;
  files: DraftFile[];
  nextRef: number;
}

const EMPTY: Draft = { text: "", files: [], nextRef: 1 };
const KEY = "hameau:drafts";
const store = new Map<string, Draft>();
const listeners = new Set<() => void>();
let seq = 0;

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, Draft>;
  for (const [pane, d] of Object.entries(saved)) {
    store.set(pane, { ...d, files: d.files.map((f) => ({ ...f, id: ++seq, preview: null })) });
  }
} catch {
  /* storage unavailable or corrupt */
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const out: Record<string, Draft> = {};
    for (const [pane, d] of store) {
      const files = d.files.filter((f) => f.path);
      if (d.text.trim() || files.length) out[pane] = { ...d, files };
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(out));
    } catch {
      /* storage unavailable */
    }
  }, 300);
}

function get(pane: string): Draft {
  return store.get(pane) ?? EMPTY;
}

function set(pane: string, fn: (d: Draft) => Draft) {
  const next = fn(get(pane));
  if (!next.text && !next.files.length) store.delete(pane);
  else store.set(pane, next);
  listeners.forEach((l) => l());
  persist();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useDraft(pane: string) {
  const draft = useSyncExternalStore(subscribe, () => get(pane));

  const setText = useCallback((text: string) => set(pane, (d) => ({ ...d, text })), [pane]);

  /** Adds files; returns the text references to insert at the cursor. */
  const addFiles = useCallback(
    (files: Iterable<File>, onError: (name: string, msg: string) => void): string[] => {
      const refs: string[] = [];
      for (const file of files) {
        const image = file.type.startsWith("image/");
        const id = ++seq;
        let ref = 0;
        set(pane, (d) => {
          ref = d.nextRef;
          const f: DraftFile = {
            id, ref, image, label: file.name || (image ? "image.png" : t("common.file")),
            preview: image ? URL.createObjectURL(file) : null, path: null, upload: null, error: null,
          };
          return { ...d, files: [...d.files, f], nextRef: d.nextRef + 1 };
        });
        refs.push(attachmentRef(image, ref));
        const update = (patch: Partial<DraftFile>) =>
          set(pane, (d) => ({ ...d, files: d.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
        uploadFile(file).then(
          (r) => update({ path: r.path, upload: r.name }),
          (e: Error) => {
            update({ error: e.message });
            onError(file.name || t("common.file"), e.message);
          },
        );
      }
      return refs;
    },
    [pane],
  );

  /** Removes a file and its reference from the text. */
  const removeFile = useCallback(
    (id: number) =>
      set(pane, (d) => {
        const f = d.files.find((x) => x.id === id);
        if (!f) return d;
        if (f.preview) URL.revokeObjectURL(f.preview);
        const ref = attachmentRef(f.image, f.ref);
        const text = d.text.split(ref).join("").replace(/ {2,}/g, " ");
        return { ...d, text, files: d.files.filter((x) => x.id !== id) };
      }),
    [pane],
  );

  const clear = useCallback(() => set(pane, () => EMPTY), [pane]);
  const restore = useCallback((d: Draft) => set(pane, () => d), [pane]);

  return { draft, setText, addFiles, removeFile, clear, restore };
}
