// Plays the game day by day with the game's own rules (src/game: economy, drops, config) and a simple, steady player.
// Not a forecast of real players: it shows where the numbers lead and where a player gets stuck.
import { type Config } from "../../src/game/config.ts";
import { CELLS, nextRow, openCells, openGift, refill, rollDrop, type Cell, type Meta, type Piece } from "../../src/game/drops.ts";
import * as E from "../../src/game/economy.ts";
import { ITEMS } from "../../src/game/items.ts";

export interface Player { days: number; minutes: number; tps: number; visits: number; sra: number }
export interface Day {
  day: number; stage: number; loop: number; bosses: number; income: number; items: number; upgrades: number; coins: number;
  gems: number; gemsEarned: number; cells: number; sra: number; sraTopUp: number; jars: number; full: number; bossFails: number;
  /** income: the highest Income level reached that day; coins: earned that day.
   *  wait: the longest wait for an upgrade that day, minutes of play. */
  wait: number;
}
export interface Run { days: Day[]; boardDay: number; collDay: number; total: number }

const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Seconds of tapping lost per piece picked up and merged, per boss fight and its popups, and per ad. */
const T = { piece: 2, boss: 45, ad: 35 }, BOSS_PUSH = 1.5; // taps faster in a fight
export const DROPPING = Object.values(ITEMS).length;

export function simulate(c: Config, pl: Player, seed: number): Run {
  const rnd = rng(seed);
  const s: Meta & { x2: boolean } = { stage: 1, loop: 0, income: 0, items: 0, auto: 0, done: [], stars: {}, x2: false, phase: 0, slots: 1, active: ["led_aura"],
    board: Array(CELLS).fill(null), rows: 0, giftOpened: false, giftMiss: 0 };
  let coins = 0, gems = 0, gemsEarned = 0, bosses = 0, upgrades = 0, jars = 0, fills = 0, firstAt = 0, seen = false, stageStart = 0, gateNeed = 2, prep = -1, slot3At = 0, clock = 0, lastUp = 0;
  let boardDay = 0, collDay = 0; const queue: Cell[] = [], out: Day[] = [];
  let d: Day;

  const collect = (id: string) => {
    if (s.done.includes(id)) return;
    s.done.push(id); s.stars[id] = 5;
    if (id === "led_aura" && s.phase === 0) { s.phase = 1; s.active = ["cap_kitty"]; }
    else if (id === "cap_kitty" && s.phase <= 1) { s.phase = 2; s.slots = 2; slot3At = s.done.length + 2; refill(s, rnd); }
    else { s.active = s.active.filter((x) => x !== id); if (s.phase === 2) { if (s.slots < 3 && s.done.length >= slot3At) s.slots = 3; refill(s, rnd); } }
  };
  const merge = () => { // every pair, lowest first, as an attentive player does
    for (let again = true; again;) {
      again = false;
      const at = new Map<string, number>(), open = openCells(s, c);
      for (let i = 0; i < open; i++) {
        const v = s.board[i] as Piece | null; if (!v || !("c" in v) || v.t >= 7) continue;
        const k = v.c + v.t, j = at.get(k); if (j === undefined) { at.set(k, i); continue; }
        const nt = v.t + 1; s.board[i] = null; s.board[j] = null; again = true; at.delete(k);
        if (nt === 5 && !s.done.includes(v.c)) collect(v.c);
        else if (nt >= 6 && (s.stars[v.c] || 5) < nt) s.stars[v.c] = nt;
        else s.board[j] = { c: v.c, t: nt };
        break;
      }
    }
  };
  const place = (v: Cell) => {
    if (!v) return; seen = true; clock += T.piece / 60;
    if ("j" in v) { jars++; return; }
    if ("g" in v) { for (const x of openGift(s, c, rnd).cells) place(x); return; }
    const i = s.board.findIndex((x, k) => !x && k < openCells(s, c));
    if (i < 0) { queue.push(v); d.full++; return; }
    s.board[i] = v; merge();
  };
  const buyRows = () => { for (let p = nextRow(s, c); p !== null && gems >= p; p = nextRow(s, c)) { gems -= p; s.rows++; if (nextRow(s, c) === null && !boardDay) boardDay = d.day; } while (queue.length && s.board.some((x, k) => !x && k < openCells(s, c))) place(queue.shift()!); };
  const ups = () => (["income", "items", "auto"] as const).filter((k) => s[k] < E.MAXLV && (k === "income" || (k === "items" ? s.income >= 2 || seen : s.done.includes("led_aura") || s.stage > 1 || s.loop > 0)));
  const buy = (adsLeft: () => boolean) => {
    for (;;) {
      const k = ups().sort((a, b) => E.cost(s, a) - E.cost(s, b))[0]; if (!k) return;
      const price = E.cost(s, k), up = E.topUp(s, c, price, coins), wait = clock - lastUp;
      if (coins < price && up.bySra && wait > 1.5 && adsLeft()) { coins += up.sraCoins; d.sra++; d.sraTopUp++; clock += T.ad / 60; }
      if (coins < price) { d.wait = Math.max(d.wait, wait); return; }
      coins -= price; s[k]++; d.income = Math.max(d.income, s.income); upgrades++; d.upgrades++; lastUp = clock;
    }
  };

  for (let day = 1; day <= pl.days; day++) {
    d = { day, stage: 1, loop: 0, bosses: 0, income: s.income, coins: 0, items: 0, upgrades: 0, gems: 0, gemsEarned: 0, cells: 0, sra: 0, sraTopUp: 0, jars: 0, full: 0, bossFails: 0, wait: 0 };
    const len = pl.minutes / pl.visits;
    for (let v = 0; v < pl.visits; v++) {
      clock = lastUp = 0;
      if (seen && d.sra < pl.sra) { d.sra++; gems += c.gems.freeAd; gemsEarned += c.gems.freeAd; clock += T.ad / 60; } // the free diamond first
      while (clock < len) {
        const M = E.barMax(s), rate = (pl.tps + E.autoRate(s)) * E.tapMul(s);
        clock += M / rate / 60; fills++; coins += E.barReward(s); d.coins += E.barReward(s);
        if (s.items >= 1 && !firstAt) firstAt = fills + 3;
        if (firstAt && fills === firstAt) place({ c: "led_aura", t: 1 });
        else if (seen && s.items > 0) for (const x of rollDrop(s, rnd).cells) place(x);
        buyRows();
        buy(() => d.sra < pl.sra);
        if (prep < 0 && s.done.length - stageStart >= gateNeed) prep = 0;
        if (prep >= 0 && (prep += M) >= E.prepMax(s)) {
          clock += T.boss / 60;
          const eq = Math.min(5, s.done.length), time = E.bossHp(s) / (E.bossDmg(s, c, eq) * pl.tps * BOSS_PUSH);
          if (time > 30 && d.sra < pl.sra) { d.sra++; clock += (T.ad + T.boss) / 60; }
          if (time > 30) { d.bossFails++; prep = 0; continue; }
          bosses++; gems += c.gems.bossWin; gemsEarned += c.gems.bossWin; jars += c.jar.perBoss;
          collect(s.stage === 1 ? "cap_banana" : "cap_melon");
          if (s.stage === 2) { s.stage = 1; s.loop++; } else s.stage = 2;
          coins = 0; s.income = s.items = s.auto = 0; stageStart = s.done.length; prep = -1; s.slots = 4; lastUp = clock; refill(s, rnd);
          gateNeed = Math.min(2, Object.values(ITEMS).filter((x) => x.drop && (x.cat !== "base" || x.core === (s.stage > 1 ? 2 : 1)) && !s.done.includes(x.id)).length);
          buyRows();
        }
      }
    }
    if (!collDay && s.done.length >= DROPPING) collDay = day;
    out.push({ ...d, stage: s.stage, loop: s.loop, bosses, items: s.done.length, gems, gemsEarned, cells: openCells(s, c), jars });
  }
  return { days: out, boardDay, collDay, total: DROPPING };
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
/** Many players with the same habits: the average day, and the median day the board and the Collection are complete (0 = not yet). */
export function average(c: Config, pl: Player, runs = 40): Run {
  const all = Array.from({ length: runs }, (_, i) => simulate(c, pl, 1 + i * 7919)), late = (k: "boardDay" | "collDay") => { const m = median(all.map((r) => r[k] || 999)); return m === 999 ? 0 : m; };
  const days = all[0].days.map((d0, i) => Object.fromEntries(Object.keys(d0).map((k) => [k, mean(all.map((r) => r.days[i][k as keyof Day]))])) as unknown as Day);
  return { days, boardDay: late("boardDay"), collDay: late("collDay"), total: DROPPING };
}
