export type SoundKind = "done" | "error" | "ask";

let ctx: AudioContext | null = null;

function audio(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(c: AudioContext, freq: number, at: number, dur: number, type: OscillatorType, peak: number) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

export function playSound(kind: SoundKind): void {
  try {
    const c = audio();
    const t = c.currentTime + 0.01;
    if (kind === "done") {
      tone(c, 660, t, 0.16, "sine", 0.07);
      tone(c, 880, t + 0.12, 0.22, "sine", 0.07);
    } else if (kind === "error") {
      tone(c, 330, t, 0.18, "triangle", 0.08);
      tone(c, 220, t + 0.14, 0.26, "triangle", 0.08);
    } else {
      tone(c, 520, t, 0.14, "sine", 0.06);
      tone(c, 520, t + 0.18, 0.14, "sine", 0.05);
    }
  } catch {
    /* audio unavailable */
  }
}