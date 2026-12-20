"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/(auth)/actions";
import { useSound } from "@/components/SoundSettings";

const LINKS = [
  { href: "/", label: "Timer" },
  { href: "/stats", label: "Stats" },
  { href: "/collection", label: "Collection" },
];

export default function NavBar({ email }: { email?: string }) {
  // usePathname is a hook that tells us which page we are on right now,
  // so the matching link can be highlighted.
  const pathname = usePathname();

  // Is the little Settings window open?
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const { volume, muted, setVolume, setMuted, preview } = useSound();

  // While the window is open, close it when the user clicks anywhere outside
  // it, or presses Escape. The listeners exist only while it is open.
  useEffect(() => {
    if (!settingsOpen) return;

    function onPointerDown(e: PointerEvent) {
      if (!settingsRef.current?.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setSettingsOpen(false);
        settingsButtonRef.current?.focus(); // give keyboard focus back
      }
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen]);

  return (
    // "relative z-20" lifts the bar (and the window hanging from it) above
    // the page content underneath.
    <header className="relative z-20 flex h-14 items-center justify-between border-b-2 border-[#CFDCC9] bg-white/70 px-6 text-sm">
      <nav aria-label="Main" className="flex gap-5">
        {LINKS.map((link) => {
          const active = pathname === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "font-semibold underline decoration-[#6E4A86] decoration-2 underline-offset-8"
                  : "font-semibold hover:text-[#6E4A86]"
              }
            >
              {link.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex items-center gap-4">
        {email && <span className="hidden sm:inline">{email}</span>}

        <div ref={settingsRef} className="relative">
          <button
            ref={settingsButtonRef}
            type="button"
            onClick={() => setSettingsOpen((open) => !open)}
            aria-expanded={settingsOpen}
            aria-controls="settings-window"
            className="font-semibold outline-none hover:text-[#6E4A86] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
          >
            Settings
          </button>

          {settingsOpen && (
            <div
              id="settings-window"
              role="group"
              aria-label="Settings"
              className="absolute right-0 top-full mt-3 w-60 rounded-2xl border-2 border-[#CFDCC9] bg-white p-4 shadow-lg"
            >
              {/* Everything in this section is right-aligned. */}
              <div className="flex flex-col items-end gap-3 text-right">
                <h2
                  className="text-base font-medium"
                  style={{ fontFamily: "var(--font-fredoka)" }}
                >
                  Sound
                </h2>

                {/* dir="rtl" (right-to-left) mirrors the slider: its minimum
                    (0%) is on the RIGHT and its maximum (100%) on the LEFT.
                    The purple fill grows from the right edge up to the
                    handle, and the far left is the loudest. Letting go of it
                    plays a sample at the chosen volume. */}
                <div className="flex w-full flex-col items-end gap-1">
                  {/* The volume text and the Mute checkbox share one row. */}
                  <div className="flex items-center justify-end gap-4">
                    <span id="volume-label">
                      Volume: {Math.round(volume * 100)}%
                    </span>
                    <label className="flex items-center gap-2">
                      Mute
                      <input
                        type="checkbox"
                        checked={muted}
                        onChange={(e) => setMuted(e.target.checked)}
                        className="h-4 w-4 accent-[#6E4A86]"
                      />
                    </label>
                  </div>
                  <input
                    type="range"
                    aria-labelledby="volume-label"
                    min={0}
                    max={100}
                    step={5}
                    dir="rtl"
                    value={Math.round(volume * 100)}
                    disabled={muted}
                    aria-valuetext={`${Math.round(volume * 100)} percent`}
                    onChange={(e) => setVolume(Number(e.target.value) / 100)}
                    onPointerUp={preview}
                    onKeyUp={preview}
                    className="w-full accent-[#6E4A86] disabled:opacity-40"
                  />
                  <span
                    aria-hidden="true"
                    className="flex w-full justify-between text-xs"
                  >
                    <span>Loud</span>
                    <span>Quiet</span>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        <form action={logout}>
          <button
            type="submit"
            className="font-semibold underline underline-offset-4 outline-none hover:text-[#6E4A86] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
          >
            Log out
          </button>
        </form>
      </div>
    </header>
  );
}
