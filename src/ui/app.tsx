// The main tap screen: top bar, goal bar, stats, Home button row, tap stage with floor pickups, upgrade cards,
// the flying ad button, and the root layers (effects, tips). Ported from the Kotlin app (ui/GameScreen.kt).
import type { JSX } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { UPGRADE_NAMES, type UpgradeKey } from "../game/content.ts";
import { fmt, trimNum, type Game } from "../game/game.ts";
import type { Loot } from "../game/state.ts";
import { A } from "../game/types.ts";
import type { Bridge } from "./bridge.ts";
import { EASE_LOOT } from "./bridge.ts";
import { AD_RED, Art, BuyButton, Chunky, GameCtx, Markup, Nudge, Outlined, QButton, useG, useSize } from "./common.tsx";
import { MergePanel } from "./merge.tsx";
import { DialogLayer, RevealLayer } from "./overlays.tsx";

export function GameApp({ game, b }: { game: Game; b: Bridge }) {
  const [appRef, appW, appH] = useSize();
  const setApp = useRef((el: HTMLElement | null) => { b.appEl = el; appRef(el); }).current;
  // Slide a finger across the floor to sweep up every pickup it touches.
  const sweep = (e: PointerEvent) => {
    if (e.type === "pointermove" && e.buttons === 0 && e.pointerType === "mouse") return;
    game.sweepAt(e.clientX, e.clientY);
  };
  return (
    <GameCtx.Provider value={{ game, b, appW, appH }}>
      <div class="root">
        <div class="safe">
          <div
            class="app" ref={setApp}
            style={{ background: `radial-gradient(circle ${Math.max(1, appW * 1.2)}px at 50% 38%, #fff 0%, #F4F0FF 45%, #E6E0FB 100%)` }}
            onPointerDownCapture={sweep} onPointerMoveCapture={sweep}
          >
            <div class="col">
              <TopBar />
              <GoalBar />
              <Stats />
              <BagRow />
              <StageArea />
              <Cards />
            </div>
            <AdButton />
            <MergePanel />
            <DialogLayer />
            <RevealLayer />
          </div>
        </div>
        <div class="fxlayer" ref={(el) => { b.fxLayer = el; }} />
        <TipLayer />
      </div>
    </GameCtx.Provider>
  );
}

// ---------- top bar ----------
function TopBar() {
  const { game, b } = useG();
  return (
    <div class="topbar">
      <div ref={b.bumpRef("coinpill")}>
        <Chunky class="pill coinpill" radius={20} bg="linear-gradient(#FFE88A,#FFC83A)" shadowY={3}>
          <div ref={b.anchor(A.coinIcon)}><Art id="coin" size={24} /></div>
          <span class="t18">${fmt(game.s.coins)}</span>
        </Chunky>
      </div>
      <Chunky class="pill gempill" radius={20} bg="linear-gradient(#8FD0FF,#3B9BF0)" shadowY={3}>
        <Art id="gem" size={24} />
        <Outlined text={String(game.s.gems)} size={18} stroke={4} />
        <div class="plus">+</div>
      </Chunky>
      <div class="grow" />
      <Chunky class="gear" radius="50%" bg="linear-gradient(#fff,#CFD6F2)" shadowY={3} onClick={() => game.openSettings()}>
        <Art id="gear" size={25} />
      </Chunky>
    </div>
  );
}

// ---------- goal bar ----------
function GoalBar() {
  const { game, b } = useG();
  const m = game.barMax();
  const bar = Math.min(m, game.s.bar);
  const mul = game.decorMul();
  return (
    <div class="goalbar" ref={b.bumpRef("goal")}>
      <div class="goal-track" ref={b.anchor(A.goalBar)}>
        <div class="goal-fill" style={{ width: Math.max(0, Math.min(1, bar / m)) * 100 + "%" }} />
        <div class="goal-text"><Outlined text={`${Math.trunc(bar)} / ${m}`} size={15} stroke={3} /></div>
      </div>
      {mul > 1 && (
        <div class="tmul" ref={b.anchor(A.tmul)}>
          <div ref={b.bumpRef("tmul")}>
            <Chunky class="tmul-box" radius={14} bg="linear-gradient(#FFE88A,#FFC83A)" shadowY={3} onClick={() => game.multTip()}>
              <span class="t17">x{trimNum(mul)}</span>
            </Chunky>
          </div>
        </div>
      )}
    </div>
  );
}

function Stats() {
  const { game, b } = useG();
  return (
    <div class="stats">
      <div class="total t26" ref={b.bumpRef("total")}>{Math.trunc(game.sessTaps).toLocaleString("en-US")}</div>
      <div class="tps">{trimNum(Math.round(game.tapsPerSec * 10) / 10)} taps/sec</div>
    </div>
  );
}

// ---------- Home button row ----------
function BagRow() {
  const { game, b } = useG();
  const badge = game.badge();
  const seen = game.s.seenItem;
  return (
    <div class="bagrow">
      <Chunky class="bag" elRef={b.anchor(A.bag)} radius={20} onClick={() => game.bagClick()}>
        <Art id="home" size={40} gray={!seen} alpha={seen ? 1 : 0.55} />
      </Chunky>
      {badge !== null && (
        <div class="badge-pos"><div ref={b.bumpRef("badge")} class="badge" style={{ background: badge ? AD_RED : "#2A8CFF" }}>!</div></div>
      )}
      {!seen && <QButton size={34} fontSize={20} style={{ position: "absolute", left: "72px", top: "-8px" }} elRef={b.anchor(A.q("home"))} onClick={() => game.qTip("home")} />}
      {game.lv().pet === "kitty" && (
        <>
          <QButton size={62} fontSize={42} style={{ position: "absolute", left: "14px", top: "72px" }} elRef={b.anchor(A.q("f1"))} onClick={() => game.qTip("f1")} />
          <QButton size={62} fontSize={42} style={{ position: "absolute", right: "14px", top: "0" }} elRef={b.anchor(A.q("f2"))} onClick={() => game.qTip("f2")} />
        </>
      )}
    </div>
  );
}

// ---------- stage ----------
function StageArea() {
  const { game, b, appW, appH } = useG();
  const [areaRef, , areaH] = useSize();
  const maxStage = Math.min(300, appW * 0.78, appH * 0.44);
  // Small phones: fit the stage and the 36px chip row into the space the other rows leave.
  const stage = Math.max(120, Math.min(maxStage, areaH - 36));
  const mega = game.megaOn();
  const boost = game.boostLabel();
  const down = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    game.tap();
    b.press();
  };
  return (
    <div class="stagearea" ref={areaRef}>
      <div class="stagecol">
        <div class="stage" ref={(el) => { b.stageEl = el; }} style={{ width: stage + "px", height: stage + "px" }} onPointerDown={down}>
          {/* Compose's size() is capped by the parent box: the rays fill the stage, glow and art fill the base. */}
          {!game.auraHidden() && <div class={"rays" + (mega ? " mega" : "")} style={{ width: stage + "px", height: stage + "px", left: 0, top: 0 }} />}
          <StageObject stage={stage} mega={mega} />
          {game.decor().map((d) => {
            const sz = stage * d.s * 1.25;
            return <Art id={d.art} size={sz} class="decor" style={{ left: (stage * d.x) / 100 - sz / 2 + "px", top: (stage * d.y) / 100 - sz / 2 + "px" }} />;
          })}
        </div>
        <div class="chips">
          {mega && <Chip text={game.megaLabel()} />}
          {boost !== null && <Chip text={boost} />}
        </div>
      </div>
      <div class="lootlayer" ref={(el) => { b.lootEl = el; }}>
        {game.s.loot.map((o) => <LootPick key={o.id} o={o} />)}
      </div>
    </div>
  );
}

function Chip({ text }: { text: string }) {
  return <div class="chip"><Outlined text={text} size={14} weight={600} stroke={3} /></div>;
}

function StageObject({ stage, mega }: { stage: number; mega: boolean }) {
  const { game, b } = useG();
  const [art, combo] = game.stageArt();
  const base = stage * 0.72;
  const sz = base;
  return (
    <div class="stageobj" ref={b.anchor(A.base)} style={{ width: base + "px", height: base + "px" }}>
      {mega && <div class="megaglow" style={{ width: base + "px", height: base + "px" }} />}
      <div class="squash" ref={(el) => { b.pressEl = el; }} style={{ width: sz + "px", height: sz + "px", top: combo ? -base * 0.06 + "px" : "0" }}>
        <Art id={art} />
      </div>
    </div>
  );
}

function LootPick({ o }: { o: Loot }) {
  const { game, b } = useG();
  const ref = useRef<HTMLDivElement>(null);
  const half = o.coin ? 17 : 19;
  useLayoutEffect(() => {
    // Flies in from where it dropped: up in an arc, then down into place.
    const a = b.lootAnims.get(o.id);
    const el = ref.current;
    if (a === undefined || el === null) return;
    b.lootAnims.delete(o.id);
    const og = game.lootCenter(o);
    const dx = a.from.x - og.x;
    const dy = a.from.y - og.y;
    el.animate(
      [
        { offset: 0, transform: `translate(${dx}px,${dy}px) scale(.4)` },
        { offset: 0.5, transform: `translate(${dx * 0.4}px,${dy * 0.4 - 60}px) scale(1.15)` },
        { offset: 1, transform: "translate(0,0) scale(1)" },
      ],
      { duration: a.dur, easing: EASE_LOOT },
    );
  }, []);
  return (
    <div ref={ref} class="loot" style={{ left: o.x - half + "px", top: o.y - half + "px", width: half * 2 + "px", height: half * 2 + "px" }}>
      <div class={"loot-in" + (o.coin ? "" : " item")}>
        <Art id={o.coin ? o.cid : game.itemId(o.item)} size={o.coin ? 25 : 27} />
      </div>
    </div>
  );
}

// ---------- upgrade cards ----------
function Cards() {
  const { game, b } = useG();
  return (
    <div class="cards">
      {game.cards().map((c) => (
        <div class="card" ref={b.anchor(A.card(c.k))}>
          <Chunky class="card-box" radius={16} bg="#fff">
            <div class="card-col">
              <div class="card-icon"><Art id={c.locked ? "lock" : c.k} size={36} gray={c.locked} /></div>
              <div class="t16">{UPGRADE_NAMES[c.k as UpgradeKey] ?? c.k}</div>
              <div class="card-eff">{c.effect}</div>
              <Nudge on={c.nudge} class="card-buy">
                <BuyButton text={c.label} height={34} off={c.off} elRef={b.anchor(A.cardBuy(c.k))} onClick={() => game.buy(c.k)} />
              </Nudge>
            </div>
          </Chunky>
          <div class="lvtag">{c.locked ? "Locked" : `Lv ${c.lv}`}</div>
          {c.gated && <QButton size={28} fontSize={16} style={{ position: "absolute", right: "-6px", top: "-10px" }} elRef={b.anchor(A.q(c.k))} onClick={() => game.qTip(c.k)} />}
        </div>
      ))}
    </div>
  );
}

// ---------- flying ad button ----------
function AdButton() {
  const { game, appW, appH } = useG();
  const ad = game.adFly;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (ad === null || el === null) return;
    // Across the screen in a shallow arc; the game ends it after ad.dur.
    const elapsed = Math.max(0, game.now - ad.start);
    const a = el.animate(
      [
        { offset: 0, transform: "translate(-90px,0)" },
        { offset: 0.5, transform: `translate(${appW * 0.5}px,-50px)` },
        { offset: 1, transform: `translate(${appW + 30}px,0)` },
      ],
      { duration: ad.dur, fill: "forwards" },
    );
    a.currentTime = elapsed;
    return () => a.cancel();
  }, [ad?.start, appW]);
  if (ad === null) return null;
  return (
    <div ref={ref} class="adbtn" style={{ top: appH * 0.34 + "px" }} onClick={() => game.clickAd()}>
      <Chunky radius={18} bg="linear-gradient(#fff,#FFD5E0)" style={{ width: "64px", height: "64px" }}>
        <Art id="ad" size={42} />
      </Chunky>
      <div class="adlabel">MEGA</div>
    </div>
  );
}

// ---------- tips (viewport coordinates) ----------
function TipLayer() {
  const { game, b } = useG();
  const ref = useRef<HTMLDivElement>(null);
  const tip = game.tip;
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || tip === null) return;
    const a = b.anchorEl(tip.anchor);
    const app = b.appEl?.getBoundingClientRect();
    if (a === null || app === undefined) { el.style.visibility = "hidden"; return; }
    const r = a.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const cx = r.left + r.width / 2;
    const lo = app.left + w / 2 + 6;
    const hi = app.right - w / 2 - 6;
    const x = lo <= hi ? Math.min(hi, Math.max(lo, cx)) : cx;
    // Below the anchor, or above it when that would leave the screen (the buy buttons sit at the bottom).
    const y = r.bottom + 8 + h > app.bottom ? r.top - 8 - h : r.bottom + 8;
    el.style.left = x - w / 2 + "px";
    el.style.top = y + "px";
    el.style.visibility = "visible";
  });
  if (tip === null) return null;
  return (
    <div ref={ref} class="tip" style={{ visibility: "hidden" } as JSX.CSSProperties}>
      <div class="tip-text"><Markup text={tip.text} /></div>
      {tip.icons.length > 0 && <div class="tip-icons">{tip.icons.map((i) => <Art id={i} size={24} />)}</div>}
    </div>
  );
}

