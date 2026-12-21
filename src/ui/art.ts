// Game art by id: a bundled image (public/art/<id>.png), or one of the keycaps / eggs drawn as SVG.
// Ported from the Kotlin app (ui/Art.kt); the drawn ones use the same 100x100 paths and colours.

const NAVY = "#1D2A5B";

/** Keycap arts of the button level. */
const KEYS: Record<string, { main: string; dark: string; sym: string }> = {
  t1: { main: "#EEF0F8", dark: "#A3A9C8", sym: "" },
  t2: { main: "#8FD6FF", dark: "#2F86DC", sym: "dot" },
  t3: { main: "#9DEE66", dark: "#3AA525", sym: "star" },
  t4: { main: "#FFA3C0", dark: "#E04A80", sym: "heart" },
  t5: { main: "#FFDC55", dark: "#E39A12", sym: "crown" },
};

/** Eggs of the next-pet chain; the last tier (egg0) is a bundled image. */
const EGGS: Record<string, { fill: string; spot: string | null; r: number }> = {
  ne1: { fill: "#FFFAF0", spot: null, r: 0 },
  ne2: { fill: "#FFF1D6", spot: "#F2A54A", r: 6 },
  ne3: { fill: "#CFEEFF", spot: "#4AA3E8", r: 7 },
  ne4: { fill: "#FFD6E4", spot: "#E8558A", r: 8 },
};

const STAR = "M50 26l6.5 12.5 13.5 2-10 9.5 2.5 13.5L50 57l-12.5 6.5 2.5-13.5-10-9.5 13.5-2z";
const HEART = "M50 61C31 49 31 29 42 29c5 0 8 4 8 7 0-3 3-7 8-7 11 0 11 20-8 32z";
const CROWN = "M30 58l-3-26 12 10 11-16 11 16 12-10-3 26z";
const EGG = "M50 8C70 8 86 42 86 64c0 18-16 30-36 30S14 82 14 64C14 42 30 8 50 8Z";

const stroke = (w = 6) => `stroke="${NAVY}" stroke-width="${w}" stroke-linejoin="round"`;

function keySvg(id: string): string {
  const k = KEYS[id];
  let sym = "";
  if (k.sym === "dot") sym = `<circle cx="50" cy="43" r="10" fill="#fff" ${stroke()}/>`;
  else if (k.sym === "star") sym = `<path d="${STAR}" fill="#fff" ${stroke()}/>`;
  else if (k.sym === "heart") sym = `<path d="${HEART}" fill="#fff" ${stroke()}/>`;
  else if (k.sym === "crown") sym = `<path d="${CROWN}" fill="#fff" ${stroke()}/><circle cx="50" cy="26" r="4" fill="#FF5A7A" ${stroke(3)}/>`;
  return (
    `<rect x="9" y="18" width="82" height="74" rx="20" fill="${k.dark}" ${stroke()}/>` +
    `<rect x="9" y="8" width="82" height="70" rx="20" fill="${k.main}" ${stroke()}/>` +
    `<rect x="20" y="15" width="34" height="9" rx="4.5" fill="#fff" fill-opacity=".7"/>` + sym
  );
}

function eggSvg(id: string): string {
  const e = EGGS[id];
  let spots = "";
  if (e.spot !== null) {
    spots =
      `<circle cx="38" cy="40" r="${e.r}" fill="${e.spot}"/><circle cx="64" cy="52" r="${e.r - 1}" fill="${e.spot}"/>` +
      `<circle cx="40" cy="72" r="${e.r + 1}" fill="${e.spot}"/><circle cx="66" cy="78" r="${e.r - 2}" fill="${e.spot}"/>`;
  }
  return (
    `<path d="${EGG}" fill="${e.fill}" ${stroke()}/>` + spots +
    `<ellipse cx="36" cy="30" rx="7" ry="13" fill="#fff" fill-opacity=".75" transform="rotate(-20 36 30)"/>`
  );
}

/** True when the art is drawn in code (an SVG), false for a bundled image. */
export const isDrawn = (id: string) => id in KEYS || id in EGGS;

/** SVG markup of a drawn art (keycap / egg). */
export function drawnSvg(id: string): string {
  const body = id in KEYS ? keySvg(id) : eggSvg(id);
  return `<svg viewBox="0 0 100 100" width="100%" height="100%" overflow="visible">${body}</svg>`;
}

export const artUrl = (id: string) => `art/${id}.png`;

/** A detached element showing the art, for effects drawn outside Preact. */
export function artNode(id: string): HTMLElement {
  if (isDrawn(id)) {
    const d = document.createElement("div");
    d.className = "art";
    d.innerHTML = drawnSvg(id);
    return d;
  }
  const img = document.createElement("img");
  img.className = "art";
  img.src = artUrl(id);
  img.draggable = false;
  img.alt = "";
  return img;
}

/** Warms the image cache so the first fly / burst of an art does not pop in late. */
export function preloadArt(ids: string[]) {
  for (const id of ids) if (!isDrawn(id)) { const i = new Image(); i.src = artUrl(id); }
}
