// Every number to tune, in one place. Remote Config key MTK_Game_Parameters (JSON) overrides any of them: same names,
// only the fields to change, e.g. {"sra":{"minutes":3},"gift":{"pityAfter":4}}. A fetched value is kept and used from the
// next launch on, so prices never change during a session.
export const DEFAULTS = {
  /** What one rewarded ad (SRA) is worth: this many minutes of play. One diamond = gemPerSra-th of it. */
  sra: { minutes: 2, tapsPerSec: 4, gemPerSra: 1 },
  /** After this many ad or diamond choices the next popup adds a paid offer. */
  offer: { moreAfter: 5 },
  /** Merge board: cells open from the start, then the diamond price of each further row of 6. */
  board: { open: 24, rowGems: [10, 15, 20, 30, 40, 45] },
  /** Gifts: the first one holds a pair to merge at once; later ones are random, and after pityAfter random gifts in a
   *  row each next gift holds the piece the board needs (tier maxTier at most) with chance pityChance. */
  gift: { pityAfter: 5, pityChance: 1, maxTier: 3 },
  /** Paint jars: from a gift (chance), from a boss win, or for one ad or `gems` diamonds. */
  jar: { giftChance: 0.15, perBoss: 1, gems: 2 },
  /** Tap meter: full after `taps` manual taps, then pays this many minutes of play. */
  rage: { taps: 300, minutes: 0.5 },
  /** Try a cap with an effect: how long, and from how many taps on it is offered. */
  trial: { minutes: 2, fromTaps: 150, everyMin: 6 },
  /** Boss fights: how much of the Collection's tap bonus counts as damage (0 = none, 1 = all). */
  boss: { perkDmg: 0 },
  /** What the packs of the shop give (src/game/iap.ts has the product ids; prices are set in Play Console). Diamonds of the
   *  three packs and the starter pack; the starter pack shows after starterWins boss wins; board_slots opens slotRows rows;
   *  a chest holds [tier 3, tier 4] pieces, the big one a paint jar too. The piggy bank fills with ads watched, bosses
   *  beaten and bars filled, and can be opened from piggyMin diamonds. */
  iap: { gems: [20, 120, 280], starterGems: 50, starterWins: 1, slotRows: 3, chestSmall: [6, 0], chestBig: [5, 5],
    piggyMin: 40, piggyMax: 120, piggyPerSra: 2, piggyPerBoss: 15, piggyPerBars: 40 },
  gems: { bossWin: 10, freeAd: 1, freeEveryHours: 4 },
};
export type Config = typeof DEFAULTS;

const KEY = "mtk.cfg";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Defaults with the given values over them; unknown names, wrong types and negative numbers are ignored. */
export function withOverrides(json: string | null): Config {
  const out = structuredClone(DEFAULTS);
  let o: unknown;
  try { o = JSON.parse(json || "{}"); } catch { return out; }
  if (!isObj(o)) return out;
  for (const [group, fields] of Object.entries(out) as [string, Record<string, unknown>][]) {
    const from = o[group];
    if (!isObj(from)) continue;
    for (const k of Object.keys(fields)) {
      const v = from[k], num = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
      if (Array.isArray(fields[k]) ? Array.isArray(v) && v.length > 0 && v.every(num) : num(v)) fields[k] = v;
    }
  }
  return out;
}

const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
/** The values of this session. */
export const CFG: Config = withOverrides(read());

/** Keeps a fetched Remote Config value for the next launch. */
export function keepRemote(json: string) {
  try { if (json) localStorage.setItem(KEY, json); else localStorage.removeItem(KEY); } catch { /* storage full */ }
}
