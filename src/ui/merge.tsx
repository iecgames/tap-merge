// Home: the 6x9 merge board that slides up over the tap screen. Ported from the Kotlin app (ui/MergePanel.kt).
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { CELLS, COLS, GIFT_TILE, ROWS } from "../game/content.ts";
import { A, type CellAnim } from "../game/types.ts";
import { Art, Chunky, Nudge, useG, useSize } from "./common.tsx";

const SLIDE = "cubic-bezier(.2,.8,.2,1)";

export function MergePanel() {
  const { game } = useG();
  const open = game.mergeOpen;
  const [shown, setShown] = useState(open);
  const ref = useRef<HTMLDivElement>(null);
  if (open && !shown) setShown(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const a = el.animate(
      open ? [{ transform: "translateY(105%)" }, { transform: "none" }] : [{ transform: "none" }, { transform: "translateY(105%)" }],
      { duration: 350, easing: SLIDE, fill: "forwards" },
    );
    if (!open) a.onfinish = () => setShown(false);
    return () => a.cancel();
  }, [open]);
  if (!open && !shown) return null;
  return (
    <div ref={ref} class={"merge" + (open ? "" : " closing")}>
      <MergeHeader />
      <BoardFrame />
      <div class="merge-foot">{game.mergeFooter()}</div>
    </div>
  );
}

function MergeHeader() {
  const { game, b } = useG();
  const [title, sub] = game.mergeTitle();
  return (
    <div class="merge-head">
      <Chunky class="merge-title" radius={16} bg="#fff" shadowY={3}>
        <div class="goals">
          {game.goals().map((g, c) => (
            <div class="goal" ref={b.anchor(A.goalIcon(c))} onClick={() => game.goalTip(c)}>
              <Art id={g.art} gray={g.lock} alpha={g.lock ? 0.45 : 1} />
              {g.done && <div class="goal-done">✓</div>}
            </div>
          ))}
        </div>
        <div class="merge-texts">
          <div class="t17 ell">{title}</div>
          <div class="merge-sub">{sub}</div>
        </div>
      </Chunky>
      <Chunky class="close" radius="50%" bg="linear-gradient(#FF8A8A,#E33B3B)" shadow="#8E1E1E" shadowY={3} onClick={() => game.closeMerge()}>
        <span class="t22 white">✕</span>
      </Chunky>
    </div>
  );
}

function BoardFrame() {
  const [ref, w, h] = useSize();
  // Fit the 6x9 board (+18px frame) into what the header and footer leave.
  const frameW = Math.min(w, (h - 18) * (6 / 9) + 18);
  return (
    <div class="board-area" ref={ref}>
      {frameW > 18 && <div class="board-frame" style={{ width: frameW + "px" }}><Board width={frameW - 18} /></div>}
    </div>
  );
}

interface Drag { from: number; id: number; sx: number; sy: number; x: number; y: number }

function Board({ width }: { width: number }) {
  const { game, b } = useG();
  const cw = width / COLS;
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const set = (d: Drag | null) => { dragRef.current = d; setDrag(d); };
  b.onCancelDrag = () => set(null);

  const local = (e: PointerEvent) => {
    const r = boardRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const cellAt = (x: number, y: number): number | null => {
    const c = Math.floor(x / cw);
    const r = Math.floor(y / cw);
    return x < 0 || y < 0 || c >= COLS || r >= ROWS ? null : r * COLS + c;
  };
  const down = (e: PointerEvent) => {
    e.stopPropagation();
    if (dragRef.current !== null) return; // one finger at a time
    if (!game.mergeOpen) return; // sliding closed
    const p = local(e);
    const i = cellAt(p.x, p.y);
    if (i === null || !game.cellDown(i)) return;
    boardRef.current!.setPointerCapture(e.pointerId);
    set({ from: i, id: e.pointerId, sx: p.x, sy: p.y, x: p.x, y: p.y });
  };
  const move = (e: PointerEvent) => {
    const d = dragRef.current;
    if (d === null || e.pointerId !== d.id) return;
    const p = local(e);
    set({ ...d, x: p.x, y: p.y });
  };
  const up = (e: PointerEvent) => {
    const d = dragRef.current;
    if (d === null || e.pointerId !== d.id) return;
    set(null);
    const p = local(e);
    if (Math.hypot(p.x - d.sx, p.y - d.sy) < 12) game.cellTap(d.from);
    else game.dragEnd(d.from, cellAt(p.x, p.y));
  };
  const cancel = (e: PointerEvent) => { if (dragRef.current?.id === e.pointerId) set(null); };

  const hover = drag !== null ? cellAt(drag.x, drag.y) : null;
  const cells = [];
  for (let i = 0; i < CELLS; i++) {
    const r = Math.floor(i / COLS);
    const c = i % COLS;
    const t = game.s.board[i];
    const bg = hover === i ? "#FFE27A" : (r + c) % 2 === 0 ? "#FBF0D6" : "#F1DFB7";
    cells.push(
      <div key={i} class="cell" ref={b.anchor(A.cell(i))} style={{ left: cw * c + "px", top: cw * r + "px", width: cw + "px", height: cw + "px", background: bg }}>
        {t !== 0 && <Tile t={t} cell={i} anim={game.cellAnims.get(i)} selected={game.sel === i} lifted={drag?.from === i} />}
      </div>,
    );
  }
  const gs = cw * 1.12;
  const ghost = drag !== null && game.s.board[drag.from] > 0 ? game.s.board[drag.from] : 0;
  return (
    <div
      class="board" ref={(el) => { boardRef.current = el; b.anchor(A.board)(el); }}
      style={{ width: width + "px", height: cw * ROWS + "px" }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
    >
      {cells}
      {drag !== null && ghost > 0 && (
        <div class="ghost" style={{ width: gs + "px", height: gs + "px", transform: `translate(${drag.x - gs / 2}px,${drag.y - gs / 2 - 14}px)` }}>
          <Tile t={ghost} cell={-1} selected={false} lifted={false} inset={0} />
        </div>
      )}
    </div>
  );
}

const TIER_BG: Record<number, string> = {
  3: "#E8F5DC", 4: "#E8F5DC", 5: "#FFE9B8", 6: "#FFE9B8", 7: "#FFD0D8", 8: "#FFD0D8",
};

const ANIMS: Record<CellAnim["kind"], [Keyframe[], number]> = {
  spawn: [[
    { offset: 0, transform: "translateY(-30px) scale(0)" },
    { offset: 0.7, transform: "translateY(0) scale(1.15)" },
    { offset: 1, transform: "translateY(0) scale(1)" },
  ], 450],
  pop: [[{ offset: 0, transform: "scale(.6)" }, { offset: 0.5, transform: "scale(1.35)" }, { offset: 1, transform: "scale(1)" }], 500],
  // rotation 12 * sin(p * 2.5 PI) * (1 - p), sampled
  wiggle: [Array.from({ length: 11 }, (_, k) => {
    const p = k / 10;
    return { offset: p, transform: `rotate(${12 * Math.sin(p * 2.5 * Math.PI) * (1 - p)}deg)` };
  }), 400],
};

function Tile(p: { t: number; cell: number; anim?: CellAnim; selected: boolean; lifted: boolean; inset?: number }) {
  const { game, b } = useG();
  const ref = useRef<HTMLDivElement>(null);
  const { t, cell, anim } = p;
  useLayoutEffect(() => {
    // Play each spawn/pop/wiggle once: not again when the panel reopens or a tile moves onto this cell.
    if (anim === undefined || cell < 0 || b.playedAnims.get(cell) === anim.nonce || ref.current === null) return;
    b.playedAnims.set(cell, anim.nonce);
    const [kfs, dur] = ANIMS[anim.kind];
    ref.current.animate(kfs, { duration: dur, easing: "linear" });
  }, [anim?.nonce]);
  const gift = t === GIFT_TILE;
  const ad = t < 0;
  const tier = t > 0 && !gift ? game.vT(t) : 0;
  const bg = gift ? "linear-gradient(#FFF6D0,#FFD36B)" : ad ? "rgba(255,255,255,.55)" : `linear-gradient(#fff,${TIER_BG[tier] ?? "#F1EFE9"})`;
  return (
    <Nudge on={gift} class="tile-wrap" style={{ padding: (p.inset ?? 3) + "px" }}>
      <div class={"tile-sel" + (p.selected ? " sel" : "")}>
        <div ref={ref} class={"tile" + (ad ? " ad" : "") + (p.selected ? " sel" : "")} style={{ background: bg, opacity: p.lifted ? 0.25 : 1 }}>
          {gift && <Art id="gift" size="72%" />}
          {ad && (
            <>
              <Art id={game.itemId(-t)} size="72%" alpha={0.45} />
              <div class="ad-tag">AD</div>
              <div class="tier">{game.vT(-t)}</div>
            </>
          )}
          {tier > 0 && (
            <>
              <Art id={game.itemId(t)} size="72%" />
              <div class="tier">{tier}</div>
            </>
          )}
        </div>
      </div>
    </Nudge>
  );
}
