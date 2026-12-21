// Levels, chains and constants. Ported 1:1 from the Kotlin app (game/Content.kt).

/** Display names of every art id that can show up in player-facing text. */
export const NAMES: Record<string, string> = {
  b1: "Wheat", b2: "Flour sack", b3: "Dough ball", b4: "Bread roll",
  b5: "Croissant", b6: "Baguette", b7: "Cupcake", b8: "Layer cake",
  p1: "Bone", p2: "Kibble bowl", p3: "Ball", p4: "Plush toy",
  p5: "Collar", p6: "Pet bed", p7: "Dog house", p8: "Trophy",
  tap_button: "Button", egg0: "Egg", egg1: "Cracked egg", egg2: "Hatching egg",
  puppy: "Puppy", kitty: "Kitty", coin: "Coin", gem: "Gem",
  t1: "Little button", t2: "Dot button", t3: "Star button", t4: "Heart button", t5: "Aura key",
  ne1: "Tiny egg", ne2: "Speckled egg", ne3: "Sky egg", ne4: "Rose egg",
  dm: "Meat", dc: "Dog food can", dy: "Yarn", dk: "Basket", dq: "Cushion",
  dr: "Ribbon", db: "Bell", dt: "Name tag",
  kf1: "Milk", kf2: "Fish", kf3: "Sushi", kf4: "Feast bowl",
  kb1: "Box", kb2: "Blanket", kb3: "Basket", kb4: "Cat sofa",
  dso: "Sock", dsc: "Scarf", dsk: "Steak", dj: "Treat jar", dth: "Thread", dst: "Star charm",
  kb5: "Sock", kb6: "Yarn ball", kf5: "Shrimp", kf6: "Tuna can",
  kc1: "Ribbon", kc2: "Bell", kc3: "Paw charm", kc4: "Tag", kc5: "Heart charm",
};

/** Tiered coins: each tier has a fixed face value. */
export interface CoinTier { id: string; v: number }

export const COINS: CoinTier[] = [
  { id: "cs1", v: 0.1 }, { id: "cs2", v: 0.5 }, { id: "cg1", v: 2.0 }, { id: "cg2", v: 10.0 }, { id: "cd", v: 50.0 },
];

export const NEXT_EGG = ["ne1", "ne2", "ne3", "ne4", "egg0"];

/** A set's role on the main screen. */
export type Role = "aura" | "under" | "right" | "neck" | "next";

/**
 * One level: merge every chain to its last item to evolve the tap object.
 * Roles: aura (button glow), under (cushion the pet sits on), right (bowl beside it),
 * neck (collar, waits for the hatch), next (egg chain that ends the level).
 */
export interface Level {
  kind: "button" | "pet";
  name: string;
  pet: string;
  eggGoal: number;
  drop: number;
  nextDrop: number;
  tapGoal: number;
  cost: number;
  roles: Role[];
  chains: string[][];
}

export const LEVELS: Level[] = [
  {
    kind: "button", name: "Button", pet: "", eggGoal: 0, drop: 0.06, nextDrop: 0.008, tapGoal: 120, cost: 1.0,
    roles: ["aura", "next"], chains: [["t1", "t2", "t3", "t4", "t5"], NEXT_EGG],
  },
  {
    kind: "pet", name: "Puppy", pet: "puppy", eggGoal: 900, drop: 0.034, nextDrop: 0, tapGoal: 300, cost: 1.6,
    roles: ["under", "right", "neck", "next"],
    chains: [
      ["dy", "dso", "dsc", "dk", "dq", "p6"],
      ["p1", "dm", "dsk", "dc", "dj", "p2"],
      ["dth", "dr", "db", "dt", "dst", "p5"],
      NEXT_EGG,
    ],
  },
  {
    kind: "pet", name: "Kitty", pet: "kitty", eggGoal: 1800, drop: 0.024, nextDrop: 0, tapGoal: 600, cost: 2.2,
    roles: ["under", "right", "neck"],
    chains: [
      ["kb1", "kb5", "kb2", "kb6", "kb3", "kb4"],
      ["kf1", "kf2", "kf5", "kf3", "kf6", "kf4"],
      ["kc1", "kc2", "kc3", "kc4", "kc5", "p5"],
    ],
  },
];

export const COLS = 6;
export const ROWS = 9;
export const CELLS = COLS * ROWS;
export const MAXLV = 12;

/** No items until this many bars are filled (and Gain 3); then one guaranteed item drops. */
export const FIRST_ITEM_FILLS = 10;

/** Board value of the gift tile placed on the first Home visit. */
export const GIFT_TILE = 99;

/** Chance an ad-locked copy of a lone item appears on the board when an item reaches the bag. */
export const AD_ITEM_CHANCE = 0.25;

export const LOOT_MAX = 30;

export type UpgradeKey = "gain" | "luck" | "auto";
export const UPGRADES: UpgradeKey[] = ["gain", "luck", "auto"];
export const UPGRADE_NAMES: Record<UpgradeKey, string> = { gain: "Gain", luck: "Luck", auto: "Auto" };
export const GATE_HINT: Record<string, string> = { luck: "Find your first item", auto: "Finish the aura" };
export const QTIP: Record<string, string> = {
  home: "Coming soon: Home unlocks after your first item",
  luck: "Coming soon: Luck unlocks after your first item",
  auto: "Coming soon: Auto unlocks after you finish the aura",
  f1: "New feature coming soon!",
  f2: "New feature coming soon!",
};
