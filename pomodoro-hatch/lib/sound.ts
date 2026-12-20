// A tiny chime made with the browser's built-in Web Audio API. There is no
// sound file to download: the browser draws three soft notes itself. This
// file only runs in the browser (it is called from a client component).

// Browsers refuse to play sound until the user has clicked or pressed a key
// on the page (an "autoplay policy"). So we create the audio engine lazily,
// from inside a click, and keep reusing it.
let audioContext: AudioContext | null = null;

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

// Call this from a user action (a click or key press) so the browser lets
// sound play later, for example when a timer ends minutes afterwards.
export function prepareAudio() {
  if (typeof window === "undefined") return;

  if (!audioContext) {
    const Ctor =
      window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!Ctor) return; // this browser has no Web Audio
    audioContext = new Ctor();
  }
  if (audioContext.state === "suspended") {
    void audioContext.resume();
  }
}

// Notes of the chime: pitch in Hz, and when it starts (seconds from now).
const NOTES = [
  { hz: 659.25, at: 0 }, // E5
  { hz: 880, at: 0.2 }, // A5
  { hz: 1318.5, at: 0.4 }, // E6
];

// volume is 0 to 1. If sound was never prepared (no click yet) this does
// nothing, which is the right fallback.
export function playChime(volume: number) {
  if (!audioContext || audioContext.state !== "running" || volume <= 0) return;

  const start = audioContext.currentTime;
  // Keep the loudest point gentle, even with the slider at 100%.
  const peak = Math.min(Math.max(volume, 0), 1) * 0.35;

  for (const { hz, at } of NOTES) {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = "sine";
    oscillator.frequency.value = hz;

    // A quick fade in and a slow fade out, so it sounds like a bell and not
    // a harsh beep. (The value must stay above 0 for the exponential ramp.)
    gain.gain.setValueAtTime(0.0001, start + at);
    gain.gain.exponentialRampToValueAtTime(peak, start + at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.9);

    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(start + at);
    oscillator.stop(start + at + 1);
  }
}
