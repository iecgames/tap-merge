// The game's formulas, pure: used by the game (game.js), the tests and the 14-day simulation (Tools/sim).
import type { Config } from "./config.ts";

/** The part of the save the formulas read. */
export interface Eco {
  stage: number; loop: number; income: number; items: number; auto: number;
  done: string[]; stars: Record<string, number>; x2?: boolean;
}

export const MAXLV = 30, DROP_P = 0.35;
const BARMAX = [20, 30], LOOP_BAR = 5, LOOP_HP = 1.25, LOOP_DMG = 0.15, TAPB = 0.03, STARB = 0.015;
export const PERK = { item: TAPB, star: STARB };
export const BOSS_HP = [140, 170];

/** Taps to fill the bar: 20 / 30 per stage, +5 per loop, at most 50. */
export const barMax = (s: Eco) => Math.min(50, BARMAX[s.stage - 1] + LOOP_BAR * (s.loop || 0));
/** The boss bar: 30 normal bars of taps. */
export const prepMax = (s: Eco) => 30 * barMax(s);
export const bossHp = (s: Eco) => Math.round(BOSS_HP[s.stage - 1] * LOOP_HP ** (s.loop || 0));
/** Damage of one tap in a fight: +2% per part on the key, +15% per loop, and the Collection's tap bonus. */
export const bossDmg = (s: Eco, c: Config, equipped: number) => (1 + 0.02 * equipped) * (1 + LOOP_DMG * (s.loop || 0)) * (1 + (tapMul(s) - 1) * c.boss.perkDmg);
/** Lv 0 and 1 pay one coin per bar, then +0.5 a level. */
export const incomeBase = (lv: number) => lv <= 1 ? 1 : 1 + 0.5 * (lv - 1);
export const coinMul = (s: Eco) => (s.x2 ? 2 : 1) * (s.stage >= 2 ? 1.6 : 1);
export const barReward = (s: Eco) => incomeBase(s.income) * coinMul(s);
/** Tap strength: +3% per item in the Collection, +1.5% per level above 5. */
export const tapMul = (s: Eco) => 1 + TAPB * s.done.length + STARB * s.done.reduce((a, c) => a + Math.max(0, (s.stars[c] || 5) - 5), 0);
export const autoRate = (s: Eco) => s.auto > 0 ? 0.5 + 0.25 * (s.auto - 1) : 0;
export const luckyP = (s: Eco) => Math.min(0.6, 0.05 + 0.015 * s.items);
const r1 = (n: number) => Math.round(n * 10) / 10;
export const cost = (s: Eco, k: "income" | "items" | "auto") =>
  k === "income" ? r1(5 * 1.25 ** s.income) : k === "items" ? r1(8 * 1.22 ** s.items) : s.auto === 0 ? 25 : r1(30 * 1.22 ** s.auto);

/** Coins of `min` minutes of play now: steady tapping plus Auto. */
export const playCoins = (s: Eco, c: Config, min: number) =>
  min * 60 * (c.sra.tapsPerSec + autoRate(s)) * tapMul(s) / barMax(s) * barReward(s);
/** Coins of one rewarded ad. */
export const sraCoins = (s: Eco, c: Config) => playCoins(s, c, c.sra.minutes);

export interface TopUp { short: number; sraCoins: number; bySra: boolean; gems: number; gemCoins: number }
/** Ways to pay what is missing: one ad when its coins cover it, else diamonds (one diamond = one ad's worth of time). */
export function topUp(s: Eco, c: Config, price: number, coins: number): TopUp {
  const short = Math.max(0, price - coins), one = sraCoins(s, c), n = Math.max(1, Math.ceil(short / one - 1e-9));
  return { short, sraCoins: one, bySra: short <= one + 1e-9, gems: Math.max(1, Math.ceil(n * c.sra.gemPerSra)), gemCoins: n * one };
}
