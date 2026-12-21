// Shared widgets: art, the chunky navy-outlined box, buttons, outlined text, the "?" button, the nudge wiggle.
// Ported from the Kotlin app (ui/Common.kt, ui/Art.kt, parts of ui/GameScreen.kt).
import { createContext, type ComponentChildren, type JSX } from "preact";
import { useContext, useRef, useState } from "preact/hooks";
import type { Game } from "../game/game.ts";
import type { BtnStyle } from "../game/types.ts";
import { artUrl, drawnSvg, isDrawn } from "./art.ts";
import { strokePx, type Bridge } from "./bridge.ts";

export const NAVY = "#1D2A5B";
export const AD_RED = "#FF3B4D";
export const GOLD = "#FFD24A";

export interface Ctx { game: Game; b: Bridge; appW: number; appH: number }
export const GameCtx = createContext<Ctx>(null as unknown as Ctx);
export const useG = () => useContext(GameCtx);

type Style = JSX.CSSProperties & Record<`--${string}`, string | number>;

/** Draws a game art by id: a bundled image, or one of the drawn keycaps / eggs. */
export function Art(p: { id: string; size?: number | string; gray?: boolean; alpha?: number; class?: string; style?: Style }) {
  const sz = typeof p.size === "number" ? p.size + "px" : p.size ?? "100%";
  const style: Style = { width: sz, height: sz, ...p.style };
  if (p.gray) style.filter = "grayscale(1)";
  if (p.alpha !== undefined && p.alpha < 1) style.opacity = p.alpha;
  const cls = "art" + (p.class ? " " + p.class : "");
  if (isDrawn(p.id)) return <div class={cls} style={style} dangerouslySetInnerHTML={{ __html: drawnSvg(p.id) }} />;
  return <img class={cls} style={style} src={artUrl(p.id)} alt="" draggable={false} />;
}

/** Text with a navy outline, like the prototype's stroked labels. stroke is in device px, as in the Kotlin app. */
export function Outlined(p: { text: string; size: number; color?: string; weight?: number; stroke?: number; class?: string }) {
  const style: Style = { fontSize: p.size + "px", color: p.color ?? "#fff", fontWeight: p.weight ?? 700, "--sw": strokePx(p.stroke ?? 5) + "px" };
  return <span class={"ol" + (p.class ? " " + p.class : "")} data-t={p.text} style={style}>{p.text}</span>;
}

/** The small markup the game uses in texts: <b>bold</b> and <br>. */
export function Markup({ text }: { text: string }) {
  const out: ComponentChildren[] = [];
  text.split("<br>").forEach((line, li) => {
    if (li > 0) out.push(<br />);
    let rest = line;
    while (rest.length > 0) {
      const b = rest.indexOf("<b>");
      if (b < 0) { out.push(rest); break; }
      out.push(rest.slice(0, b));
      const e = rest.indexOf("</b>", b);
      const end = e < 0 ? rest.length : e;
      out.push(<b>{rest.slice(b + 3, end)}</b>);
      rest = e < 0 ? "" : rest.slice(e + 4);
    }
  });
  return <>{out}</>;
}

/** A box with the navy outline and the flat bottom shadow every widget in this game has. */
export function Chunky(p: {
  class?: string; style?: Style; radius?: number | string; bg?: string; shadow?: string; shadowY?: number; border?: number;
  press?: boolean; onClick?: (e: MouseEvent) => void; elRef?: (el: HTMLElement | null) => void; children?: ComponentChildren;
}) {
  const style: Style = {
    "--r": typeof p.radius === "string" ? p.radius : (p.radius ?? 16) + "px",
    "--bg": p.bg ?? "linear-gradient(#fff,#D7DDF8)",
    "--sh": p.shadow ?? "rgba(29,42,91,.35)",
    "--sy": (p.shadowY ?? 4) + "px",
    "--bw": (p.border ?? 3) + "px",
    ...p.style,
  };
  return (
    <div ref={p.elRef} class={"chunky" + (p.press ? " press" : "") + (p.onClick ? " tappable" : "") + (p.class ? " " + p.class : "")} style={style} onClick={p.onClick}>
      {p.children}
    </div>
  );
}

const BUY: Record<string, [string, string, string]> = {
  off: ["#E2E4EE", "#BFC3D6", "#8A8FA8"],
  red: ["#FF9A9A", "#E33B3B", "#8E1E1E"],
  gray: ["#FFFFFF", "#CFD6F2", "#8A8FA8"],
  green: ["#8CEC54", "#3FB52A", "#2A8A1C"],
};

/** The green / gray / red "buy" button. */
export function BuyButton(p: {
  text: string; style?: BtnStyle; off?: boolean; fontSize?: number; height: number; class?: string;
  elRef?: (el: HTMLElement | null) => void; onClick: () => void;
}) {
  const st = p.style ?? "green";
  const [top, bottom, sh] = BUY[p.off ? "off" : st];
  const color = p.off ? "#6B7190" : st === "gray" ? NAVY : "#fff";
  const outline = !(p.off || st === "gray");
  return (
    <Chunky
      class={"buy" + (p.class ? " " + p.class : "")} elRef={p.elRef} press radius={12} bg={`linear-gradient(${top},${bottom})`} shadow={sh}
      style={{ height: p.height + "px" }} onClick={() => p.onClick()}
    >
      <span class={"buy-t" + (outline ? " shadowed" : "")} style={{ color, fontSize: (p.fontSize ?? 15) + "px" }}>{p.text}</span>
    </Chunky>
  );
}

/** The purple "?" button that explains a locked feature. */
export function QButton(p: { size: number; fontSize: number; style?: Style; elRef?: (el: HTMLElement | null) => void; onClick: () => void }) {
  return (
    <Chunky
      class="qbtn" elRef={p.elRef} radius="50%" bg="linear-gradient(#D9CCFF,#9A82EE)" shadowY={3}
      style={{ width: p.size + "px", height: p.size + "px", ...p.style }} onClick={(e) => { e.stopPropagation(); p.onClick(); }}
    >
      <Outlined text="?" size={p.fontSize} stroke={3} />
    </Chunky>
  );
}

/** The "tap me" wiggle on things that want attention. */
export function Nudge(p: { on: boolean; class?: string; style?: Style; children: ComponentChildren }) {
  return <div class={(p.on ? "nudge" : "") + (p.class ? " " + p.class : "")} style={p.style}>{p.children}</div>;
}

/** Size of an element, kept up to date (Compose BoxWithConstraints). */
export function useSize(): [(el: HTMLElement | null) => void, number, number] {
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useRef((el: HTMLElement | null) => {
    ro.current?.disconnect();
    if (el === null) return;
    ro.current = new ResizeObserver(([e]) => {
      const r = e.contentRect;
      // Next frame: a re-render inside the observer callback would trip "ResizeObserver loop" errors.
      requestAnimationFrame(() => setSize((o) => (o[0] === r.width && o[1] === r.height ? o : [r.width, r.height])));
    });
    ro.current.observe(el);
  });
  return [ref.current, size[0], size[1]];
}
