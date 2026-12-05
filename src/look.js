// Randomize: a fresh accent, photo treatment and effect strengths for one card.
// Ranges are kept inside what reads well on the dark glass ticket, so any roll
// still looks like part of the same set, just not the same card.

import { ACCENTS } from './state.js';
import { toHsl, fromHsl, mix, shift } from './color.js';

const rand = (a, b) => a + Math.random() * (b - a);
const r2 = (v) => Math.round(v * 100) / 100;
const hueGap = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const isNeutral = (hsl) => hsl.s < 0.3;

function pick(weighted) {
  let r = Math.random() * weighted.reduce((a, [, w]) => a + w, 0);
  for (const [v, w] of weighted) if ((r -= w) <= 0) return v;
  return weighted[0][0];
}

/** A neon-ish accent at any hue. Blues and violets get a little more light so they read on black. */
function vividAccent() {
  const h = Math.random() * 360;
  const deep = h > 205 && h < 290;
  return fromHsl({ h, s: rand(0.82, 1), l: deep ? rand(0.62, 0.7) : rand(0.55, 0.63) });
}

/**
 * A new accent that's clearly different from the current one and, where it can
 * be, from the other cards' accents too, so a whole set stays varied.
 */
export function randomAccent(current, others = []) {
  const cur = current ? toHsl(current) : null;
  const taken = others.map(toHsl);
  const candidates = [...ACCENTS.map((a) => a.hex), ...Array.from({ length: 14 }, vividAccent)];
  let best = null;
  let bestScore = -Infinity;
  for (const c of candidates) {
    if (current && c.toLowerCase() === String(current).toLowerCase()) continue;
    const hsl = toHsl(c);
    const neutral = isNeutral(hsl);
    if (cur && !neutral && !isNeutral(cur) && hueGap(hsl.h, cur.h) < 35) continue;
    const nearest = taken.length
      ? Math.min(...taken.map((t) => (isNeutral(t) !== neutral ? 180 : neutral ? 0 : hueGap(hsl.h, t.h))))
      : 180;
    // Chance, pulled toward hues the set doesn't have yet. Pearl is a rarer pick.
    const score = Math.random() * 0.5 + (nearest / 180) * 1.2 - (neutral ? 0.3 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best || vividAccent();
}

/**
 * → { accent, look, seed }. `look` holds the card's own photo treatment and
 * effect strengths; `seed` re-rolls where the glows sit behind the glass.
 */
export function randomLook(project, member, others = []) {
  const accent = member.lockAccent ? member.accent : randomAccent(member.accent, others);
  const base = project.style.ticket || '#131315';
  // A faint tint in the glass itself, usually near the accent, sometimes none.
  const ticket = Math.random() < 0.35 ? base : mix(base, shift(accent, rand(-50, 50)), r2(rand(0.05, 0.13)));
  return {
    accent,
    seed: Math.random().toString(36).slice(2, 10),
    look: {
      imageStyle: pick([['duotone', 4], ['mono', 2], ['halftone', 2], ['natural', 1.5]]),
      imageStrength: r2(rand(0.7, 1)),
      grain: r2(rand(0.15, 0.7)),
      aura: r2(rand(0.15, 0.85)),
      glow: r2(rand(0.4, 1)),
      glass: r2(rand(0.15, 0.6)),
      ticket,
    },
  };
}
