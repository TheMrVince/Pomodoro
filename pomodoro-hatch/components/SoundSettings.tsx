"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { playChime, prepareAudio } from "@/lib/sound";

// Where the settings are remembered (in this browser only).
const STORAGE_KEY = "hatch-sound";

type SoundValue = {
  volume: number; // 0 to 1
  muted: boolean;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  // Play the end-of-timer chime, unless muted.
  chime: () => void;
  // Play a sample at the current volume (used when the slider is released).
  preview: () => void;
};

// A "context" is a way to share one value with many components without
// passing it down by hand. The NavBar (in the layout) shows the settings and
// the Timer (in the page) plays the sound; both read the same value from here.
const SoundContext = createContext<SoundValue | null>(null);

export function SoundProvider({ children }: { children: React.ReactNode }) {
  // Defaults first, so the server and the browser render the same thing.
  // The saved values are loaded right after arrival.
  const [volume, setVolumeState] = useState(0.7);
  const [muted, setMutedState] = useState(false);

  // The latest values, readable from callbacks that were created earlier
  // (for example, the timer's countdown callback).
  const latest = useRef({ volume: 0.7, muted: false });

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved && typeof saved.volume === "number") {
        const v = Math.min(Math.max(saved.volume, 0), 1);
        latest.current.volume = v;
        setVolumeState(v);
      }
      if (saved && typeof saved.muted === "boolean") {
        latest.current.muted = saved.muted;
        setMutedState(saved.muted);
      }
    } catch {
      // Unreadable saved settings are simply ignored.
    }

    // Browsers only allow sound after the user has interacted with the page.
    // A refreshed page has had no interaction yet, so unlock on the first
    // click or key press anywhere.
    const unlock = () => prepareAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const save = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(latest.current));
    } catch {
      // Private browsing can refuse storage; the settings just won't persist.
    }
  }, []);

  const setVolume = useCallback(
    (next: number) => {
      latest.current.volume = next;
      setVolumeState(next);
      save();
    },
    [save],
  );

  const setMuted = useCallback(
    (next: boolean) => {
      latest.current.muted = next;
      setMutedState(next);
      save();
    },
    [save],
  );

  const chime = useCallback(() => {
    if (!latest.current.muted) playChime(latest.current.volume);
  }, []);

  const preview = useCallback(() => {
    prepareAudio();
    playChime(latest.current.volume);
  }, []);

  const value = useMemo(
    () => ({ volume, muted, setVolume, setMuted, chime, preview }),
    [volume, muted, setVolume, setMuted, chime, preview],
  );

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}

export function useSound(): SoundValue {
  const value = useContext(SoundContext);
  if (!value) {
    throw new Error("useSound must be used inside <SoundProvider>");
  }
  return value;
}
