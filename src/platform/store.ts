// Save store: the state as one JSON string in localStorage (the WebView keeps it across restarts; "clear data"
// wipes it, like the Kotlin app's SharedPreferences). Same key and format as the Kotlin PrefsStore.
import { State, type Store } from "../game/state.ts";

export const SAVE_KEY = "tapmerge.v3";

const storage: Storage | null = (() => {
  try { const s = window.localStorage; s.setItem("__probe", "1"); s.removeItem("__probe"); return s; } catch { return null; }
})();
/** In-memory fallback when storage is blocked (sandboxed frame): the game runs, it just forgets on reload. */
const memory = new Map<string, string>();

export const readRaw = (k: string): string | null => (storage ? storage.getItem(k) : memory.get(k) ?? null);
export const writeRaw = (k: string, v: string) => { if (storage) storage.setItem(k, v); else memory.set(k, v); };
const remove = (k: string) => { if (storage) storage.removeItem(k); else memory.delete(k); };

export const LocalStore: Store = {
  save(s) { writeRaw(SAVE_KEY, JSON.stringify(s)); },
  load() {
    const raw = readRaw(SAVE_KEY);
    if (raw === null) return null;
    try {
      return State.parse(raw);
    } catch {
      // Keep the unreadable save next to the new one instead of losing it on the next save.
      writeRaw(SAVE_KEY + ".broken", raw);
      return null;
    }
  },
  clear() { remove(SAVE_KEY); },
};
