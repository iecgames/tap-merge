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

/** Stage 2 is played on two keys. */
export const coreOf = (stage: number) => stage >= 2 ? 2 : 1;
/** What can drop in a stage: bases only for its own core. */
export const poolOf = (stage: number) => Object.values(ITEMS).filter((x) => x.drop && (x.cat !== "base" || x.core === coreOf(stage))).map((x) => x.id);
