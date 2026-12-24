// Every item of the game: what a chain of merges ends in.
export interface Item { id: string; cat: "cap" | "base" | "sw" | "charm" | "led"; name: string; art: string; drop: boolean; core?: 1 | 2 }

export const ITEMS: Record<string, Item> = {};
const def = (id: string, cat: Item["cat"], name: string, o: Partial<Item> = {}) => { ITEMS[id] = { id, cat, name, art: id, drop: true, ...o }; };
def("led_aura", "led", "Aura");
for (const n of ["Kitty", "Puppy", "Frog", "Flame", "Ghost", "Cloud"]) def("cap_" + n.toLowerCase(), "cap", n + " cap");
def("cap_banana", "cap", "Banana keycap", { drop: false }); // from the bosses
def("cap_melon", "cap", "Melon keycap", { drop: false });
def("base1_mint", "base", "Mint base", { core: 1 }); def("base1_pink", "base", "Pink base", { core: 1 }); def("base1_wood", "base", "Wood base", { core: 1 });
def("base2_mint", "base", "Mint 2-key base", { core: 2 }); def("base2_pink", "base", "Pink 2-key base", { core: 2 });
def("sw_red", "sw", "Red switch"); def("sw_blue", "sw", "Blue switch"); def("sw_brown", "sw", "Brown switch");
def("kd_cherry", "charm", "Cherry charm"); def("kd_star", "charm", "Star charm"); def("kd_bow", "charm", "Bow charm"); def("kd_crown", "charm", "Crown charm");

/** Caps with their own pictures at level 6 (accessory) and 7 (special form), drawn by Tools/art/draw_levels.py. The other
 *  caps keep their picture and show stars. */
export const LEVELS: Record<string, { 6: string; 7: string }> = { cap_kitty: { 6: "Belt Kitty", 7: "Ninja Kitty" } };
const own = (id: string, lv: number) => lv >= 6 && id in LEVELS ? (Math.min(7, lv) as 6 | 7) : 0;
export const artAt = (id: string, lv: number) => { const n = own(id, lv); return n ? `${ITEMS[id].art}_l${n}` : ITEMS[id].art; };
export const nameAt = (id: string, lv: number) => { const n = own(id, lv); return n ? LEVELS[id][n] : ITEMS[id].name; };

/** Stage 2 is played on two keys. */
export const coreOf = (stage: number) => stage >= 2 ? 2 : 1;
/** What can drop in a stage: bases only for its own core. */
export const poolOf = (stage: number) => Object.values(ITEMS).filter((x) => x.drop && (x.cat !== "base" || x.core === coreOf(stage))).map((x) => x.id);
