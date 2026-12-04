// Sound effects and an optional ambient soundtrack, synthesised with the Web Audio API (no audio files).
// Audio starts only after a user action (browser autoplay rules). Sound effects are on by default,
// music is off by default; both are toggled from the toolbar. Failures (no audio device) are silent.
let context = null;
let effectsOn = true;
let musicOn = false;
let musicTimer = null;
let nextNoteAt = 0;
let step = 0;
function audio() {
    try {
        context ??= new AudioContext();
        if (context.state === 'suspended')
            void context.resume();
        return context;
    }
    catch {
        return null;
    }
}
/** One soft note: frequency (Hz), start offset and length (s), waveform, peak volume. */
function tone(freq, at, length, type = 'sine', volume = 0.12) {
    const c = audio();
    if (!c)
        return;
    const start = Math.max(c.currentTime, at);
    const oscillator = c.createOscillator();
    const gain = c.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    oscillator.connect(gain).connect(c.destination);
    oscillator.start(start);
    oscillator.stop(start + length + 0.05);
}
const now = () => audio()?.currentTime ?? 0;
/** Larger discs sound lower, so each disc has its own voice. */
const discPitch = (disc) => 523.25 / 2 ** ((disc - 1) / 4);
export const sfx = {
    /** A disc is picked up (selected or dragged). */
    pick(disc) {
        if (effectsOn)
            tone(discPitch(disc) * 1.5, now(), 0.09, 'triangle', 0.07);
    },
    /** A confirmed move lands; `delay` matches the slide animation. */
    place(disc, delay = 0) {
        if (!effectsOn)
            return;
        const t = now() + delay;
        tone(discPitch(disc), t, 0.18, 'sine', 0.16);
        tone(discPitch(disc) * 2, t, 0.09, 'triangle', 0.04);
    },
    /** The server rejected the move. */
    illegal() {
        if (!effectsOn)
            return;
        const t = now();
        tone(196, t, 0.11, 'square', 0.045);
        tone(156, t + 0.1, 0.16, 'square', 0.045);
    },
    /** Advice arrived. */
    hint() {
        if (!effectsOn)
            return;
        const t = now();
        tone(880, t, 0.14, 'sine', 0.06);
        tone(1174.66, t + 0.09, 0.2, 'sine', 0.05);
    },
    /** The tower is complete. A brighter flourish for the shortest solution. */
    win(shortest, delay = 0) {
        if (!effectsOn)
            return;
        const t = now() + delay;
        const notes = shortest ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => tone(f, t + i * 0.11, 0.35, 'triangle', 0.09));
    },
    /** Out of moves. */
    lose(delay = 0) {
        if (!effectsOn)
            return;
        const t = now() + delay;
        [392, 349.23, 293.66].forEach((f, i) => tone(f, t + i * 0.16, 0.3, 'sine', 0.08));
    },
};
// --- Ambient soundtrack: a slow pentatonic arpeggio over a soft drone, scheduled ahead of time. -------
const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
const PATTERN = [0, 2, 4, 3, 5, 4, 2, 1, 0, 3, 2, 4, 1, 3, 0, 2];
function scheduleMusic() {
    const c = audio();
    if (!c || !musicOn)
        return;
    while (nextNoteAt < c.currentTime + 0.6) {
        const note = SCALE[PATTERN[step % PATTERN.length] ?? 0] ?? 261.63;
        tone(note, nextNoteAt, 0.9, 'sine', 0.035);
        if (step % 8 === 0)
            tone(SCALE[0] / 2, nextNoteAt, 3.6, 'sine', 0.025); // drone every bar
        nextNoteAt += 0.45;
        step += 1;
    }
}
export function setEffects(on) {
    effectsOn = on;
    if (on)
        sfx.pick(1); // confirms sound is back on (and unlocks audio on this click)
}
export function setMusic(on) {
    musicOn = on;
    if (musicTimer !== null) {
        window.clearInterval(musicTimer);
        musicTimer = null;
    }
    if (!on)
        return;
    nextNoteAt = now() + 0.05;
    step = 0;
    scheduleMusic();
    musicTimer = window.setInterval(scheduleMusic, 200);
}
export const effectsEnabled = () => effectsOn;
export const musicEnabled = () => musicOn;
