"use client";

import { useState } from "react";
import { saveSessionResults } from "@/app/actions/sessions";
import { RATING_MAX, RATING_MIN } from "@/lib/game";

// Round "ball" handle and a purple filled track, drawn with CSS because the
// browser's default slider cannot be restyled directly. Two rule sets are
// needed (webkit = Chrome/Safari/Edge, moz = Firefox).
const SLIDER_CLASSES =
  "h-8 w-full cursor-pointer appearance-none rounded-full bg-transparent outline-none " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86] " +
  "[&::-webkit-slider-runnable-track]:h-3 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:[background:var(--track)] [&::-webkit-slider-runnable-track]:border-2 [&::-webkit-slider-runnable-track]:border-[#B7C9B1] " +
  "[&::-webkit-slider-thumb]:-mt-2.5 [&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:w-7 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-4 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-[var(--ball)] [&::-webkit-slider-thumb]:shadow-md " +
  "[&::-moz-range-track]:h-3 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:[background:var(--track)] [&::-moz-range-track]:border-2 [&::-moz-range-track]:border-[#B7C9B1] " +
  "[&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-4 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-[var(--ball)] [&::-moz-range-thumb]:shadow-md";

// One question: a slider from 1 to 10 with a ball. The value starts empty
// (value === null) so we know the user really answered: the ball is grey
// until it is touched. Arrow keys also work (it is a real range input).
function RatingQuestion({
  id,
  question,
  lowLabel,
  highLabel,
  value,
  onChange,
}: {
  id: string;
  question: string;
  lowLabel: string;
  highLabel: string;
  value: number | null;
  onChange: (n: number) => void;
}) {
  // Where the purple fill stops, as a percent of the track.
  const percent =
    value === null ? 0 : ((value - RATING_MIN) / (RATING_MAX - RATING_MIN)) * 100;

  return (
    <div className="w-full min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-base font-semibold">
          {question}
        </label>
        <output
          htmlFor={id}
          className="min-w-8 text-right text-2xl font-medium text-[#6E4A86]"
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          {value ?? "-"}
        </output>
      </div>
      {/* The slider with tick marks under the line, one for each number. The
          padding matches half the ball's width, because the ball's centre
          travels from 14px in to 14px short of each end. */}
      <div className="relative pb-2">
        <input
          id={id}
          type="range"
          min={RATING_MIN}
          max={RATING_MAX}
          step={1}
          // A range input always has a value, so before the first touch we show
          // the middle but remember that nothing was chosen.
          value={value ?? Math.round((RATING_MIN + RATING_MAX) / 2)}
          aria-valuetext={value === null ? "not answered" : String(value)}
          // onChange covers dragging and arrow keys. A click exactly on the
          // starting position does not change the value, so onPointerUp also
          // counts as an answer.
          onChange={(e) => onChange(Number(e.target.value))}
          onPointerUp={(e) => onChange(Number(e.currentTarget.value))}
          className={SLIDER_CLASSES}
          style={
            {
              "--track": `linear-gradient(to right, #6E4A86 ${percent}%, #CFDCC9 ${percent}%)`,
              "--ball": value === null ? "#9AA79C" : "#6E4A86",
            } as React.CSSProperties
          }
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3.5 top-[1.625rem] flex justify-between"
        >
          {Array.from({ length: RATING_MAX - RATING_MIN + 1 }, (_, i) => (
            <span key={i} className="h-2 w-0.5 rounded-full bg-[#6E4A86]/50" />
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between text-xs">
        <span>
          {RATING_MIN} = {lowLabel}
        </span>
        <span>
          {RATING_MAX} = {highLabel}
        </span>
      </div>
    </div>
  );
}

// The "results" screen shown after a finished session. onDone runs after the
// answers are saved, or when the user skips.
export default function ResultsForm({
  sessionId,
  onDone,
}: {
  sessionId: string;
  onDone: () => void;
}) {
  const [satisfaction, setSatisfaction] = useState<number | null>(null);
  const [awakeness, setAwakeness] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (satisfaction === null || awakeness === null) {
      setError("Move both sliders to answer, or skip.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await saveSessionResults(sessionId, satisfaction, awakeness);
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    onDone();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex w-full flex-col items-center gap-4 rounded-2xl border-2 border-[#CFDCC9] bg-white/70 p-4"
    >
      <p className="text-center text-base">
        Nice work! How did that session go?
      </p>

      <RatingQuestion
        id="satisfaction"
        question="How satisfied are you with this session?"
        lowLabel="not at all"
        highLabel="very satisfied"
        value={satisfaction}
        onChange={setSatisfaction}
      />

      <RatingQuestion
        id="awakeness"
        question="How awake did you feel?"
        lowLabel="could fall asleep"
        highLabel="wide awake"
        value={awakeness}
        onChange={setAwakeness}
      />

      {error && (
        <p role="alert" className="text-center text-sm font-semibold text-[#9B2C2C]">
          {error}
        </p>
      )}

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-[#6E4A86] px-8 py-2.5 text-lg font-semibold text-white outline-none transition hover:bg-[#59396D] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86] disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save results"}
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={saving}
          className="rounded-full px-3 py-2 text-base font-semibold underline underline-offset-4 outline-none hover:text-[#6E4A86] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
        >
          Skip
        </button>
      </div>
    </form>
  );
}
