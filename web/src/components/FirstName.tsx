import { useState } from "react";
import type { Contact } from "../contacts.ts";
import { postAction } from "../lib.ts";
import { useT } from "../i18n.ts";

/** An agent's first name, with a ✎ to rename it (stored by the bridge, shared by every browser). */
export function FirstName({ c, className, onError }: { c: Contact; className?: string; onError?: (msg: string) => void }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [optimistic, setOptimistic] = useState<string | null>(null);
  const shown = optimistic && optimistic !== c.first ? optimistic : c.first;

  const commit = (value: string) => {
    setEditing(false);
    const name = value.trim();
    if (!name || name === c.first) return;
    setOptimistic(name);
    postAction({ action: "set_name", key: c.nameKey, name })
      .catch((e) => onError?.((e as Error).message))
      .finally(() => setTimeout(() => setOptimistic(null), 3000));
  };

  if (editing)
    return (
      <input
        className="first-edit"
        autoFocus
        defaultValue={shown}
        maxLength={24}
        aria-label={t("name.aria")}
        onClick={(e) => e.stopPropagation()}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  return (
    <span className={`first ${className ?? ""}`}>
      <span className="first-name">{shown}</span>
      <span
        role="button"
        tabIndex={0}
        className="first-pen"
        title={t("name.rename")}
        aria-label={t("name.renameX", { name: shown })}
        onClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            setEditing(true);
          }
        }}
      >
        ✎
      </span>
    </span>
  );
}
