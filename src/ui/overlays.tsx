// Modal dialog and the full-screen reveal. Ported from the Kotlin app (ui/Overlays.kt).
import { useLayoutEffect, useRef } from "preact/hooks";
import type { Icon, Reveal } from "../game/types.ts";
import { Art, BuyButton, GOLD, Markup, Outlined, useG } from "./common.tsx";

function IconView({ icon, size }: { icon: Icon; size: number }) {
  if (icon.kind === "art") return <Art id={icon.id} size={size} />;
  if (icon.kind === "text") return <Outlined text={icon.text} size={size * 0.5} color={GOLD} stroke={10} />;
  const k = size * 0.86;
  return (
    <div class="keycap" style={{ width: k + "px", height: k + "px", paddingLeft: size * 0.12 + "px", paddingTop: size * 0.1 + "px" }}>
      <span style={{ fontSize: size * 0.22 + "px" }}>TAP</span>
    </div>
  );
}

/** Blocks every touch from reaching what is underneath. */
const block = (e: Event) => e.stopPropagation();

export function DialogLayer() {
  const { game } = useG();
  const d = game.dialog;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.animate(
      [{ offset: 0, transform: "scale(0)" }, { offset: 0.7, transform: "scale(1.15)" }, { offset: 1, transform: "scale(1)" }],
      { duration: 350, easing: "linear" },
    );
  }, [d?.title]);
  if (d === null) return null;
  return (
    <div class="dialog-bg" onPointerDown={block}>
      <div ref={ref} class="dialog">
        {/* Scrolls on short screens so the buttons stay reachable. */}
        <div class="dialog-col">
          <div class="t26 dialog-title">{d.title}</div>
          {d.icon !== undefined && <div class="dialog-icon"><IconView icon={d.icon} size={80} /></div>}
          {d.body.map((line) => <div class="dialog-line"><Markup text={line} /></div>)}
          {d.count !== undefined && <div class="t56">{d.count}</div>}
          {d.buttons.length > 0 && (
            <div class="dialog-btns">
              {d.buttons.map((bt) => <BuyButton text={bt.text} style={bt.style} height={44} fontSize={18} class="grow" onClick={() => game.dialogButton(bt)} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RevealLayer() {
  const { game } = useG();
  const r = game.reveal;
  if (r === null) return null;
  return <RevealView key={r.nonce} r={r} />;
}

function RevealView({ r }: { r: Reveal }) {
  const { game, b, appW } = useG();
  const item = useRef<HTMLDivElement>(null);
  const bob = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = item.current;
    if (el === null) return;
    if (r.from === null) { bob.current?.classList.add("bob10"); return; }
    // Flies in from where it happened, overshoots, settles, then sparkles and bobs.
    const rc = el.getBoundingClientRect();
    const c = { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2 };
    const dx = r.from.x - c.x;
    const dy = r.from.y - c.y;
    const a = el.animate(
      [
        { offset: 0, transform: `translate(${dx}px,${dy}px) scale(.25)` },
        { offset: 0.7, transform: "translate(0,-30px) scale(1.25)" },
        { offset: 1, transform: "translate(0,0) scale(1)" },
      ],
      { duration: 800, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
    a.onfinish = () => { b.burst(c, 14); bob.current?.classList.add("bob10"); };
    return () => { a.onfinish = null; a.cancel(); };
  }, []);
  const aura = Math.min(300, appW * 0.8);
  const size = Math.min(170, appW * 0.45);
  return (
    <div class="reveal-bg" onPointerDown={block}>
      <div class="reveal-col">
        <div class="aura" style={{ width: aura + "px", height: aura + "px" }}>
          <div class="rays reveal-rays" style={{ width: aura + "px", height: aura + "px", left: 0, top: 0 }} />
          <div class="aura-glow" style={{ width: aura * 0.76 + "px", height: aura * 0.76 + "px" }} />
          <div ref={item}><div ref={bob}><IconView icon={r.icon} size={size} /></div></div>
        </div>
        <Outlined text={r.title} size={34} stroke={6} class="reveal-title" />
        <div class="reveal-sub"><Markup text={r.sub} /></div>
        <div class="reveal-btns" style={{ width: Math.min(320, appW * 0.86) + "px" }}>
          {r.buttons.map((bt) => <BuyButton text={bt.text} style={bt.style} height={50} fontSize={19} class="grow" onClick={() => game.revealButton(bt)} />)}
        </div>
      </div>
    </div>
  );
}
