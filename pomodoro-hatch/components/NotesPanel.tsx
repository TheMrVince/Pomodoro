"use client";

import { useEffect, useRef, useState } from "react";
import { saveNotes } from "@/app/actions/notes";
import { MAX_NOTES_LENGTH } from "@/lib/game";

type SaveState = "saved" | "saving" | "error";

// How long to wait after the last keystroke before saving. This is called
// "debouncing": typing "hello" fires 5 key events but only ONE save.
const SAVE_DELAY_MS = 800;

export default function NotesPanel({ initialContent }: { initialContent: string }) {
  const [content, setContent] = useState(initialContent);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Stop a waiting save if the panel disappears.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function onChange(value: string) {
    setContent(value);
    setSaveState("saving");

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      const result = await saveNotes(value);
      setSaveState(result.ok ? "saved" : "error");
    }, SAVE_DELAY_MS);
  }

  // Erases the notes with no confirmation, then saves the empty
  // text right away (and cancel any save still waiting from earlier typing).
  async function onClear() {
    if (content.length === 0) return; // nothing to erase

    if (timerRef.current) clearTimeout(timerRef.current);
    setContent("");
    setSaveState("saving");
    const result = await saveNotes("");
    setSaveState(result.ok ? "saved" : "error");
  }

  return (
    <section
      aria-labelledby="notes-heading"
      className="flex min-h-0 flex-col rounded-2xl border-2 border-[#CFDCC9] bg-white/70 p-4"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2
          id="notes-heading"
          className="text-base font-medium"
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          Quick notes
        </h2>
        <div className="flex items-center gap-3">
          <span
            aria-live="polite"
            className={`text-xs ${saveState === "error" ? "font-semibold text-[#9B2C2C]" : ""}`}
          >
            {saveState === "saved"
              ? "Saved"
              : saveState === "saving"
                ? "Saving..."
                : "Could not save"}
          </span>
          <button
            type="button"
            onClick={onClear}
            className="rounded-full bg-[#6E4A86] px-3 py-1 text-xs font-semibold text-white outline-none transition hover:bg-[#59396D] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
          >
            Clear
          </button>
        </div>
      </div>
      <label htmlFor="notes" className="sr-only">
        Quick notes
      </label>
      <textarea
        id="notes"
        value={content}
        onChange={(e) => onChange(e.target.value)}
        maxLength={MAX_NOTES_LENGTH}
        placeholder="Jot something down..."
        className="h-24 w-full resize-none rounded-xl border-2 border-[#CFDCC9] bg-white/70 px-3 py-2 text-sm outline-none transition placeholder:text-[#25332B]/40 focus-visible:border-[#6E4A86]"
      />
    </section>
  );
}
