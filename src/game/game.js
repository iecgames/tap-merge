/* The game: state, tapping, merge board, collection, boss, shop, story intro. Loaded by src/main.ts. */

import { CFG } from './config.ts';
import * as D from './drops.ts';
import * as E from './economy.ts';
import { FX, TapFx, boomParts, tapParts } from './fx.ts';
import { Iap, PACKS, keyOf } from './iap.ts';
import { ITEMS, LEVELS, artAt, coreOf, fitTier, nameAt, poolOf } from './items.ts';
import { PAINT, painted } from './paint.ts';
import { Tracker } from './track.ts';

(() => {
/* ===== art: new PNGs (assets/new/<id>.png) -> old assets -> inline SVG ===== */
const NEWART = new Set(/*NEWART*/["shop_gems1","shop_gems2","shop_gems3","shop_noads","shop_fx","shop_piggy","shop_chest1","shop_chest2","shop_slots","cap_kitty_l6","cap_kitty_l7","jar_blue","jar_green","jar_orange","jar_purple","jar_red","jar_yellow","base1_mint","base1_mint_t1","base1_mint_t2","base1_mint_t3","base1_mint_t4","base1_pink","base1_pink_t1","base1_pink_t2","base1_pink_t3","base1_pink_t4","base1_wood","base1_wood_t1","base1_wood_t2","base1_wood_t3","base1_wood_t4","base2_mint","base2_mint_t1","base2_mint_t2","base2_mint_t3","base2_mint_t4","base2_pink","base2_pink_t1","base2_pink_t2","base2_pink_t3","base2_pink_t4","base_t1","base_t2","base_t3","base_t4","boss_banana","boss_melon","cap_cloud","cap_cloud_t1","cap_cloud_t2","cap_cloud_t3","cap_cloud_t4","cap_flame","cap_flame_t1","cap_flame_t2","cap_flame_t3","cap_flame_t4","cap_frog","cap_frog_t1","cap_frog_t2","cap_frog_t3","cap_frog_t4","cap_ghost","cap_ghost_t1","cap_ghost_t2","cap_ghost_t3","cap_ghost_t4","cap_kitty","cap_kitty_t1","cap_kitty_t2","cap_kitty_t3","cap_kitty_t4","cap_melon","cap_music","cap_ninja_kitty","cap_puppy","cap_puppy_t1","cap_puppy_t2","cap_puppy_t3","cap_puppy_t4","cap_t1","cap_t2","cap_t3","cap_t4","charm_t1","charm_t2","charm_t3","charm_t4","core2_white","icon_book","icon_keys","icon_pile","kbase_nohook","kd_bow_t1","kd_bow_t2","kd_bow_t3","kd_bow_t4","kd_cherry_t1","kd_cherry_t2","kd_cherry_t3","kd_cherry_t4","kd_crown_t1","kd_crown_t2","kd_crown_t3","kd_crown_t4","kd_star_t1","kd_star_t2","kd_star_t3","kd_star_t4","led_aura","led_aura_t1","led_aura_t2","led_aura_t3","led_aura_t4","led_t1","led_t2","led_t3","led_t4","sw_blue","sw_blue_t1","sw_blue_t2","sw_blue_t3","sw_blue_t4","sw_brown","sw_brown_t1","sw_brown_t2","sw_brown_t3","sw_brown_t4","sw_red","sw_red_t1","sw_red_t2","sw_red_t3","sw_red_t4","sw_t1","sw_t2","sw_t3","sw_t4"]/*ENDNEW*/);
const NAVY = '#1d2a5b';
const uri = s => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' + s + '</svg>');
const OL = `stroke="${NAVY}" stroke-width="6" stroke-linejoin="round"`;
const OLs = `stroke="${NAVY}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`;
function keySVG(main, dark, sym) {
  const S = { dot: `<circle cx="50" cy="43" r="10" fill="#fff" ${OL}/>`, star: `<path d="M50 26l6.5 12.5 13.5 2-10 9.5 2.5 13.5L50 57l-12.5 6.5 2.5-13.5-10-9.5 13.5-2z" fill="#fff" ${OL}/>`,
    heart: `<path d="M50 61C31 49 31 29 42 29c5 0 8 4 8 7 0-3 3-7 8-7 11 0 11 20-8 32z" fill="#fff" ${OL}/>` }[sym] || '';
  return uri(`<rect x="9" y="18" width="82" height="74" rx="20" fill="${dark}" ${OL}/><rect x="9" y="8" width="82" height="70" rx="20" fill="${main}" ${OL}/><rect x="20" y="15" width="34" height="9" rx="4.5" fill="#fff" opacity=".7"/>${S}`);
}
const SH = { cap: [['#f4f5fa', '#cfd2e0'], ['#e1e3ec', '#b3b7c9'], ['#c9ccd9', '#979cb2'], ['#aeb2c4', '#7a8099']],
  base: [['#fff1d6', '#e3cfa0'], ['#f6dcae', '#d9b877'], ['#eccb92', '#c79a52'], ['#e0b774', '#b07c34']],
  sw: [['#d8f0d0', '#7fc66a'], ['#b8e6a8', '#5eb04a'], ['#98d985', '#3d9a2c'], ['#7acb64', '#2a8a1c']],
  charm: [['#ffd6e4', '#e88fb2'], ['#ffc2d8', '#e86a9a'], ['#ffa8c8', '#e04a80'], ['#ff8ab4', '#c92f66']],
  led: [['#e8f6ff', '#9ad0f2'], ['#cfeaff', '#6fb8ea'], ['#b0dcff', '#4aa0e0'], ['#8ccbff', '#2a86d4']] };
function pieceSVG(cat, t) {
  const [m, d] = SH[cat][t - 1];
  if (cat === 'cap') return keySVG(m, d, ['', 'dot', 'star', 'heart'][t - 1]);
  if (cat === 'base') return uri(`<rect x="10" y="22" width="80" height="68" rx="20" fill="${d}" ${OL}/><rect x="10" y="14" width="80" height="68" rx="20" fill="${m}" ${OL}/><rect x="26" y="28" width="48" height="38" rx="9" fill="${d}" opacity=".55" ${OLs}/>${t > 2 ? `<circle cx="82" cy="20" r="9" fill="none" ${OL}/>` : ''}${t > 3 ? `<circle cx="50" cy="47" r="5" fill="#fff" ${OLs}/>` : ''}`);
  if (cat === 'sw') return uri(`<rect x="18" y="38" width="64" height="48" rx="12" fill="${d}" ${OL}/><rect x="18" y="30" width="64" height="48" rx="12" fill="${m}" ${OL}/><path d="M42 14h16v22H42zM36 22h28v8H36z" fill="#fff" ${OL}/>${t > 1 ? `<circle cx="32" cy="64" r="4" fill="${d}"/>` : ''}${t > 2 ? `<circle cx="68" cy="64" r="4" fill="${d}"/>` : ''}${t > 3 ? `<rect x="42" y="52" width="16" height="8" rx="3" fill="#fff" opacity=".8"/>` : ''}`);
  if (cat === 'charm') { let b = ''; for (let i = 0; i < t; i++) b += `<circle cx="${50 + (i - (t - 1) / 2) * 17}" cy="${62 + (i % 2) * 8}" r="9" fill="${d}" ${OLs}/>`; return uri(`<circle cx="50" cy="18" r="10" fill="none" ${OL}/><path d="M50 28v22" ${OL} fill="none"/>${b}`); }
  let r = ''; for (let i = 0; i < 4 + t * 2; i++) { const a = i / (4 + t * 2) * 6.283; r += `<path d="M${50 + Math.cos(a) * 26} ${50 + Math.sin(a) * 26}L${50 + Math.cos(a) * 40} ${50 + Math.sin(a) * 40}" ${OLs} fill="none"/>`; }
  return uri(`${r}<circle cx="50" cy="50" r="18" fill="${m}" ${OL}/><circle cx="43" cy="43" r="5" fill="#fff" opacity=".8"/>`);
}
const swSVG = (m, d) => uri(`<rect x="14" y="40" width="72" height="48" rx="12" fill="${d}" ${OL}/><rect x="14" y="30" width="72" height="50" rx="12" fill="${m}" ${OL}/><path d="M42 10h16v24H42zM34 18h32v9H34z" fill="#fff" ${OL}/><rect x="24" y="40" width="22" height="8" rx="4" fill="#fff" opacity=".7"/>`);
const core2SVG = uri(`<rect x="6" y="66" width="88" height="22" rx="10" fill="#cfd2e0" ${OL}/><rect x="6" y="30" width="88" height="50" rx="14" fill="#f6f6fb" ${OL}/><rect x="13" y="38" width="34" height="34" rx="8" fill="#e3e6f4" ${OLs}/><rect x="53" y="38" width="34" height="34" rx="8" fill="#e3e6f4" ${OLs}/><circle cx="30" cy="55" r="3" fill="#b3b7c9"/><circle cx="70" cy="55" r="3" fill="#b3b7c9"/>`);
const meloSVG = uri(`<circle cx="50" cy="52" r="38" fill="#3aa525" ${OL}/><path d="M50 14c-14 10-14 66 0 76M50 14c14 10 14 66 0 76M18 36c20 8 44 8 64 0M18 68c20-8 44-8 64 0" stroke="#7fd35a" stroke-width="5" fill="none"/><ellipse cx="36" cy="40" rx="8" ry="11" fill="#fff" opacity=".35"/><circle cx="38" cy="50" r="5" fill="#fff"/><circle cx="62" cy="50" r="5" fill="#fff"/><circle cx="39" cy="51" r="2.5" fill="${NAVY}"/><circle cx="61" cy="51" r="2.5" fill="${NAVY}"/><path d="M40 68q10 8 20 0" ${OLs} fill="none"/><path d="M32 42l10 4M68 42l-10 4" ${OLs}/>`);
const QSVG = uri(`<rect x="12" y="12" width="76" height="76" rx="18" fill="#e6e0fb" ${OL}/><text x="50" y="66" text-anchor="middle" font-family="Arial Black,Arial" font-weight="900" font-size="48" fill="${NAVY}">?</text>`);
const F = (src, f) => ({ src: 'assets/' + src + '.png', f: f || '' });
const G = s => ({ src: s, f: '' });
const SK = { mint: 'sepia(.85) saturate(2.2) hue-rotate(80deg) brightness(1.05)', pink: 'sepia(.7) saturate(2.6) hue-rotate(290deg) brightness(1.05)', wood: 'sepia(1) saturate(1.7) brightness(.78)' };
const TINT = { frog: 'sepia(1) saturate(3) hue-rotate(75deg)', flame: 'sepia(1) saturate(4) hue-rotate(-35deg)', ghost: 'grayscale(1) brightness(1.15)', cloud: 'sepia(1) saturate(2.5) hue-rotate(135deg) brightness(1.1)', melon: 'sepia(1) saturate(3) hue-rotate(75deg)' };
const ORANGE = 'sepia(1) saturate(6) hue-rotate(-40deg) brightness(.98)';
const FB = {
  cap_orange: [F('kcap_blank', ORANGE)], kbase_nohook: [F('kbase')], icon_keys: [F('kcap_blank')], icon_pile: [F('home')], icon_book: [F('kk_blank')], sparkle: [F('sparkle')], cap_blank: [F('kcap_blank')],
  cap_kitty: [F('kcap_kitty')], cap_puppy: [F('kcap_puppy')],
  cap_frog: [F('kcap_blank', TINT.frog)], cap_flame: [F('kcap_blank', TINT.flame)], cap_ghost: [F('kcap_blank', TINT.ghost)], cap_cloud: [F('kcap_blank', TINT.cloud)],
  base1_mint: [F('kbase', SK.mint)], base1_pink: [F('kbase', SK.pink)], base1_wood: [F('kbase', SK.wood)],
  core2_white: [G(core2SVG)], base2_mint: [{ src: core2SVG, f: SK.mint }], base2_pink: [{ src: core2SVG, f: SK.pink }],
  sw_red: [G(swSVG('#ff8f8f', '#d63a3a'))], sw_blue: [G(swSVG('#9bd0ff', '#2f86dc'))], sw_brown: [G(swSVG('#d9a56e', '#8a5a2b'))],
  cap_banana: [F('kcap_banana')], cap_melon: [F('kcap_blank', TINT.melon)], led_aura: [F('sparkle')], boss_banana: [F('kk_banana')], boss_melon: [G(meloSVG)],
  kk_blank: [F('kk_blank')], home: [F('home')], kd_cherry: [F('kd_cherry')], kd_star: [F('kd_star')], kd_bow: [F('kd_bow')], kd_crown: [F('kd_crown')],
  coin: [F('coin')], cs1: [F('cs1')], cs2: [F('cs2')], cg1: [F('cg1')], cg2: [F('cg2')], cd: [F('cd')], gem: [F('gem')], gear: [F('gear')], gain: [F('gain')], luck: [F('luck')], auto: [F('auto')], ad: [F('ad')], gift: [F('gift')], bag: [F('bag')], lock: [F('lock')]
};
for (const cat of ['cap', 'base', 'sw', 'charm', 'led']) for (let t = 1; t <= 4; t++) FB[cat + '_t' + t] = [G(pieceSVG(cat, t))];
const CAPT = ['grayscale(1) brightness(.8) opacity(.5)', 'grayscale(.7) brightness(.9) opacity(.68)', 'grayscale(.35) opacity(.85)', 'none']; /* old flat blank keycap, more complete each tier */
for (let t = 1; t <= 4; t++) FB['cap_t' + t] = [F('kcap_blank', CAPT[t - 1])];
/* owner: every cap uses the OLD flat art (new cap_* PNGs are isometric and never loaded) */
const BLOCKED = id => /^cap_t[1-4]$|^base_t|^sw_t|^boss_/.test(id); /* stale 3/4-view art never loads (shared tiers, sw finals, old bosses) */ /* isometric new art: never loaded */
const hasNew = id => NEWART.has(id) && !BLOCKED(id);
const cands = id => { const c = []; if (hasNew(id)) c.push({ src: 'assets/new/' + id + '.png', f: '' }); (FB[id] || []).forEach(x => c.push(x));
  const m = id.match(/^(.*)_t([1-4])$/); if (m && ITEMS[m[1]]) return c.concat(cands(ITEMS[m[1]].art)); /* per-item tier art, then that item's OWN final art (never a shared/tinted category image) */
  c.push(G(QSVG)); return c; };
const applyC = (i, c) => { i.src = c.src; i.style.filter = c.f; };
const A = (id, cls = '') => { const c = cands(id)[0]; return `<img class="art ${cls}" data-a="${id}" data-i="0" src="${c.src}"${c.f ? ` style="filter:${c.f}"` : ''} alt="">`; };
document.addEventListener('error', e => { const i = e.target; if (!i || i.tagName !== 'IMG' || !i.dataset.a) return; const n = +i.dataset.i + 1, c = cands(i.dataset.a); if (n < c.length) { i.dataset.i = n; applyC(i, c[n]); } }, true);
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const fillIcons = () => $$('.ico[data-art]').forEach(e => { if (!e.firstChild) e.innerHTML = A(e.dataset.art); });

/* ===== data ===== */
const KEY = 'keycap.v1', COLS = D.COLS, CELLS = D.CELLS, MAXLV = E.MAXLV;
const CATN = { cap: 'Caps', base: 'Bases', sw: 'Switches', charm: 'Charms', led: 'LED' };
const SWSND = { sw_red: 'quiet', sw_blue: 'clicky', sw_brown: 'normal' };
/* loops: stage 1 <-> stage 2 forever; each loop +5 bar (cap 50), boss HP x1.25 (damage per tap +15% so ~5-6 taps/s stays winnable). Formulas: economy.ts */
const BOSS = { 1: { time: 30, name: 'Banana', art: 'cap_banana', cap: 'cap_banana' }, 2: { time: 30, name: 'Melon', art: 'cap_melon', cap: 'cap_melon' } };
const DROP_P = E.DROP_P;

/* ===== state ===== */
const defState = () => ({ coins: 0, gems: 0, stage: 1, income: 0, items: 0, auto: 0, bar: 0, fills: 0, board: Array(CELLS).fill(null), queue: [],
  coll: { cap: [], base: [], sw: [], charm: [], led: [] }, stars: {}, done: [], reached: {}, eq: { cap: [null, null], base: 'white', sw: null, charm: null, led: null },
  loot: [], phase: 0, slots: 1, active: ['led_aura'], slot3At: null, unl: { items: false, auto: false }, seenItem: false, firstAt: 0, firstDrop: false, firstGift: false, giftOpened: false, giftMiss: 0, rows: 0, jars: {}, paint: {}, paints: {}, rage: 0, trial: null, tryNext: 0, piggy: 0, starterSeen: false, ftueDone: false, stageStart: 0, loop: 0, gateNeed: 2, prepOn: false, prepTaps: 0, newItems: 0, taps: 0, bossWins: 0,
  devil: false, reveal: 0, asm: 0, rv1f: 0, x2: false, fdN: 0, fdDay: '', fdNext: 0, seenAt: Date.now(), snd: true, ad3: false, hold: true });
let S = defState();
let dirty = false, dlgQ = [], dlgOpen = false, adOpen = false, B = null, megaEnd = 0, nextAd = Infinity, sel = null, drag = null, popCell = -1, spawnCells = new Set();
let bossbSig = '', tapTimes = [], lastT = performance.now(), lastUi = 0, autoAcc = 0, holdAcc = 0, holdT0 = 0, holdOn = false, spaceTimer = 0, kidx = 0, coreSig = '';
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
function save() { S.seenAt = Date.now(); LS.set(KEY, JSON.stringify(S)); dirty = false; }
function load() { try { const r = LS.get(KEY); if (!r) return null; const o = JSON.parse(r); return o && typeof o.coins === 'number' ? o : null; } catch (e) { return null; } }

/* ===== tracking (track.ts): totals per visit and per stage, choices in popups ===== */
const track = new Tracker((n, p) => { if (window.TMLog) window.TMLog(n, p); if (window.__ev) window.__ev.push([n, p]); }, Date.now, LS_ok() ? localStorage : null);
function LS_ok() { try { return !!localStorage; } catch (e) { return false; } }
track.bind(() => (S.loop || 0) * 2 + S.stage, () => ({ coin: S.coins, gem: S.gems }));
function addCoins(v, src) { S.coins = Math.max(0, S.coins + v); track.flow('coin', v, src); dirty = true; }
function addGems(v, src) { S.gems = Math.max(0, S.gems + v); track.flow('gem', v, src); dirty = true; }

/* ===== derived numbers ===== */
const barMax = () => E.barMax(S), barReward = () => E.barReward(S), tapMul = () => E.tapMul(S);
const collected = () => S.done.length;
const eqCount = () => S.eq.cap.slice(0, coreOf(S.stage)).filter(Boolean).length + (S.eq.base !== 'white' ? 1 : 0) + ['sw', 'charm', 'led'].filter(k => S.eq[k]).length;
const bossDmg = () => E.bossDmg(S, CFG, eqCount()), autoRate = () => E.autoRate(S), luckyP = () => E.luckyP(S), cost = k => E.cost(S, k);
function fmt(n) { if (n < 100) return String(+n.toFixed(2)); if (n < 10000) return String(Math.floor(n)); if (n < 1e6) return (n / 1000).toFixed(1) + 'k'; return (n / 1e6).toFixed(2) + 'M'; }
const itemsOf = cat => Object.values(ITEMS).filter(x => x.cat === cat);
const ownedAll = () => Object.values(S.coll).flat();
const owned = id => S.done.includes(id);
const counts = () => ({ cap: S.coll.cap.length, base: S.coll.base.length, charm: S.coll.charm.length });
const prepMax = () => E.prepMax(S); /* boss-prepare bar = 30 normal bars of taps */
const gateMet = () => S.done.length - S.stageStart >= (S.gateNeed === undefined ? 2 : S.gateNeed); /* 2 NEW Collection items this stage (fewer if the pool is nearly exhausted, 0 = no gate) */
function checkGateBoot() { if (!S.prepOn && gateMet()) { S.prepOn = true; S.prepTaps = 0; } }
function checkGate() { if (!S.prepOn && gateMet() && !B) { S.prepOn = true; S.prepTaps = 0; renderGoal(); const g = $('#goal'); g.classList.remove('bump'); void g.offsetWidth; g.classList.add('bump'); } }
const prepFull = () => S.prepOn && S.prepTaps >= prepMax();

/* ===== sound ===== */
let actx = null; const sndBuf = {}; let sndLoading = false, voices = 0;
const sndProfile = () => SWSND[S.eq.sw] || 'matcha';
function sndCtx() { if (actx) return actx; const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { actx = new C(); } catch (e) { return null; } return actx; }
function sndLoad(x) { if (sndLoading) return; sndLoading = true; ['matcha', 'quiet', 'clicky', 'normal'].forEach(k => ['down', 'up'].forEach(d => { fetch('assets/sfx/' + k + '_' + d + '.mp3').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => new Promise((ok, no) => x.decodeAudioData(b, ok, no))).then(a => { sndBuf[k + '_' + d] = a; }).catch(() => {}); })); }
function click(up) {
  try {
    if (!S.snd) return; const x = sndCtx(); if (!x) return; sndLoad(x); if (x.state === 'suspended') x.resume(); if (voices >= 6) return;
    const buf = sndBuf[sndProfile() + (up ? '_up' : '_down')], g = x.createGain(); g.gain.value = (up ? .8 : 1) * (.85 + Math.random() * .3); g.connect(x.destination); voices++;
    if (buf) { const s = x.createBufferSource(); s.buffer = buf; s.playbackRate.value = .96 + Math.random() * .08; s.connect(g); s.onended = () => { voices = Math.max(0, voices - 1); }; s.start(); }
    else { const o = x.createOscillator(); o.type = 'square'; o.frequency.value = up ? 900 : 520 + Math.random() * 60; g.gain.setValueAtTime(.05, x.currentTime); g.gain.exponentialRampToValueAtTime(.0001, x.currentTime + .04); o.connect(g); o.start(); o.stop(x.currentTime + .05); setTimeout(() => { voices = Math.max(0, voices - 1); }, 80); }
  } catch (e) { voices = 0; }
}

/* ===== helpers: ui ===== */
const bump = el => { if (!el) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); };
const center = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
function fly(html, from, to, dur, arc, done) {
  if (document.querySelectorAll('.fly').length > 30) { done && done(); return; }
  const el = document.createElement('div'); el.className = 'fly'; el.innerHTML = html; document.body.appendChild(el); const s = 22;
  const kf = [{ transform: `translate(${from.x - s}px,${from.y - s}px) scale(.4)`, opacity: 1 }];
  if (arc) kf.push({ transform: `translate(${from.x - s + (Math.random() - .5) * 60}px,${from.y - s - arc}px) scale(1.3)`, offset: .35, opacity: 1 });
  kf.push({ transform: `translate(${to.x - s}px,${to.y - s}px) scale(.5)`, opacity: .9 });
  const a = el.animate(kf, { duration: dur, easing: 'ease-in', fill: 'forwards' }); a.onfinish = () => { el.remove(); done && done(); };
}
function floatAt(p, txt, cls) { const e = document.createElement('div'); e.className = cls || 'float'; e.textContent = txt; e.style.left = p.x + 'px'; e.style.top = p.y + 'px'; e.style.transform = 'translateX(-50%)'; $('#app').appendChild(e); setTimeout(() => e.remove(), 950); }
function showTip(el, text) { $$('.tip').forEach(t => t.remove()); const r = el.getBoundingClientRect(), t = document.createElement('div'); t.className = 'tip'; t.textContent = text; t.style.left = Math.max(80, Math.min(innerWidth - 80, r.left + r.width / 2)) + 'px'; t.style.top = Math.max(8, r.top - 40) + 'px'; document.body.appendChild(t); setTimeout(() => t.remove(), 1600); }
function dlg(html, btns, opt) {
  dlgQ.push({ html, btns: btns || [{ t: 'OK' }], opt: opt || {} }); if (!dlgOpen) nextDlg();
}
function nextDlg() {
  const d = dlgQ.shift(); if (!d) { dlgOpen = false; $('#dlg').classList.remove('show'); return; }
  dlgOpen = true; const c = $('#dcard'); c.style.animation = 'none'; void c.offsetWidth; if (!d.opt.still) c.style.animation = '';
  c.innerHTML = (d.opt.close ? '<button class="dclose" aria-label="Close">&#10005;</button>' : '') + d.html + `<div class="dbtns${d.btns.some(b => /wide/.test(b.cls)) ? ' wrap' : ''}">${d.btns.map((b, i) => `<button class="buy ${b.cls || ''}" data-b="${i}">${b.t}</button>`).join('')}</div>`;
  $('#dlg').classList.add('show');
  const end = cb => { $('#dlg').classList.remove('show'); dlgOpen = false; if (cb) cb(); if (!dlgOpen) nextDlg(); };
  $$('#dcard [data-b]').forEach(b => { b.onclick = () => end(d.btns[+b.dataset.b].cb); }); if (d.opt.close) $('#dcard .dclose').onclick = () => end(d.opt.close);
  if (d.opt.after) d.opt.after();
}
/* Android app: a real rewarded ad (AppLovin MAX) instead of the browser's fake ad. No ad or no reward: a lost
   boss fight gets its "You lose" dialog back, so the player is never left without a way on. */
function nativeAd(place, done) {
  const again = () => { if (B && B.phase === 'lost') loseDlg(); };
  if (!window.TMAds.ready()) { dlg(`<h2>No ad right now</h2><div class="bigart">${A('ad')}</div><p>Try again in a moment.</p>`, [{ t: 'OK', cls: 'gray', cb: again }]); return; }
  adOpen = true;
  window.TMAds.show(place).then(ok => { adOpen = false; if (ok) { track.sra(); feedPiggy(CFG.iap.piggyPerSra); if (done) done(); } else again(); });
}
function fakeAd(place, msg, done) { /* place: the ad placement in reports */
  if (window.TMAds) { if (!adOpen) nativeAd(place, done); return; }
  if (adOpen) return; adOpen = true; const o = $('#adov'); let n = S.ad3 ? 3 : 5;
  $('#admsg').textContent = msg; o.classList.remove('done'); o.classList.add('show'); $('#adcount').textContent = n + 's';
  const iv = setInterval(() => { n--; if (n <= 0) { clearInterval(iv); $('#adcount').textContent = 'Reward ready'; o.classList.add('done'); } else $('#adcount').textContent = n + 's'; }, 1000);
  $('#adx').onclick = () => { o.classList.remove('show'); adOpen = false; track.sra(); feedPiggy(CFG.iap.piggyPerSra); done && done(); };
}
/* One popup for everything an ad or diamonds can pay: o.html, o.ad (ad placement; none = no ad button), o.adT (its text),
   o.gems (price; 0 = no diamond button), o.gemT; now and then a third button sells a pack that fits (CFG.offer.moreAfter); o.info (for the report), o.get(how) = hand it over, o.back = after closing without a choice. */
function offer(place, o) {
  const info = o.info || {}, btns = [];
  const choose = (how, more) => track.offerChoose(place, how, Object.assign({}, info, more));
  if (o.ad) btns.push({ t: A('ad') + ' ' + (o.adT || 'Free'), cb: () => { choose('sra'); fakeAd(o.ad, 'Reward in', () => { o.get('sra'); renderAll(); save(); }); } });
  if (o.gems) btns.push({ t: A('gem') + ' ' + o.gems + (o.gemT ? ' · ' + o.gemT : ''), cls: S.gems >= o.gems ? 'blue' : 'gray', cb: () => {
    if (S.gems < o.gems) { choose('short'); needGems(o.gems); return; }
    choose('gem'); addGems(-o.gems, place); o.get('gem'); renderAll(); save(); } });
  const paid = track.duePaid(CFG.offer.moreAfter) ? packFor(place) : null;
  if (paid) { track.paidShown(); btns.push({ t: packLabel(paid) + ' · ' + iap.price.get(paid), cls: 'gold wide', cb: () => { choose('iap', { id: PACKS[paid].id }); buyPack(paid, place).then(() => { if (o.back) o.back(); }); } }); }
  track.offerShow(place, Object.assign({ gems: o.gems || 0, by_sra: o.ad ? 1 : 0, paid: paid ? PACKS[paid].id : '' }, info));
  dlg(o.html, btns, { close: () => { choose('close'); if (o.back) o.back(); } });
}
function needGems(n) { dlg(`<h2>Not enough diamonds</h2><div class="bigart">${A('gem')}</div><p>You need <b>${n - S.gems}</b> more. Beat a boss for <b>+${CFG.gems.bossWin}</b>, or look in the shop.</p>`, [{ t: 'Shop', cls: 'blue', cb: openShop }], { close: () => {} }); }
function openShop() { renderShop(); $('#shop').classList.add('open'); track.event('iap_show', { place: 'shop' }); if (!iap.price.size) iap.load(); }
/* Short of coins for an upgrade: an ad (its coins cover what is missing) or diamonds, then the upgrade is bought. */
function topUp(k) {
  const price = cost(k), t = E.topUp(S, CFG, price, S.coins), [, ic, nm] = UP.find(u => u[0] === k);
  const get = v => () => { addCoins(v, 'topup'); buyUp(k); };
  offer('coins', { html: `<h2>Not enough coins</h2><div class="offic">${A(ic)}<b>${nm} Lv ${S[k] + 1}</b></div><p>Price ${A('coin', 'inl')}<b>${fmt(price)}</b> · you need ${A('coin', 'inl')}<b>${fmt(Math.max(0.01, t.short))}</b> more</p><p class="devnote">${t.bySra ? `An ad gives ${CFG.sra.minutes} minutes of coins` : `Too much for one ad: diamonds give ${A('coin', 'inl')}${fmt(t.gemCoins)}`}</p>`,
    ad: t.bySra ? 'coins' : '', adT: '+' + fmt(t.sraCoins) + ' ' + A('coin'), gems: t.gems, info: { up: k, lv: S[k] + 1, price, short: +t.short.toFixed(2) }, get: how => get(how === 'sra' ? t.sraCoins : t.gemCoins)() });
}
/* The demo store: in the browser, and in a debug build while Play Console does not know the packs. It keeps purchases like Google Play. */
function iapSheet(name, price, artId, done) {
  $('#iapsheet').innerHTML = `<div style="font-weight:600;font-size:15px">Confirm purchase (DEMO)</div><div class="iaprow"><div class="iapicon">${A(artId)}</div><div><b>${name}</b><br><small style="color:#666">Keycap Merge Test · no real payment</small></div></div><div style="font-size:22px;font-weight:600;margin:14px 0 0">${price}</div><button class="iapbuy" id="iapbuy">Buy (demo)</button><button class="iapcancel" id="iapcancel">Close</button>`;
  $('#iap').classList.add('show'); $('#iapcancel').onclick = () => { $('#iap').classList.remove('show'); done(false); };
  $('#iapbuy').onclick = () => { $('#iap').classList.remove('show'); done(true); };
}
function demoStore() {
  let tell = null; const rd = () => { try { return JSON.parse(LS.get('mtk.demo')) || []; } catch (e) { return []; } }, wr = l => LS.set('mtk.demo', JSON.stringify(l));
  return {
    products: async ids => ({ ok: true, products: ids.map(id => ({ id, price: '$' + PACKS[keyOf(id)].usd })) }),
    buy: id => new Promise(done => { const k = keyOf(id); iapSheet(PACKS[k].name, '$' + PACKS[k].usd, PACK_ART[k], ok => {
      if (!ok) { done({ status: 'cancel' }); return; } if (rd().some(p => p.ids[0] === id)) { done({ status: 'owned' }); return; }
      const p = { token: 'demo' + Date.now() + Math.random(), ids: [id], qty: 1, state: 'bought', acked: false }; wr(rd().concat(p)); tell(p); done({ status: 'ok' }); }); }),
    owned: async () => ({ ok: true, purchases: rd() }),
    finish: async (token, consume) => { wr(consume ? rd().filter(p => p.token !== token) : rd().map(p => p.token === token ? Object.assign(p, { acked: true }) : p)); return { ok: true }; },
    onPurchase: f => { tell = f; }
  };
}

/* ===== core rendering ===== */
/* painted (alpha bbox) width of each cap art in its 384px canvas; every cap is scaled so its PAINTED width equals the orange cap's (228px) */
const CAPPW = { cap_orange: 228, cap_kitty: 228, cap_puppy: 226, cap_frog: 226, cap_flame: 226, cap_ghost: 226, cap_cloud: 226, cap_banana: 228, cap_melon: 228 };
const capScale = id => 228 / (CAPPW[id.replace(/_l\d$/, '')] || 228);
function capImg(id) { const h = A(id), f = capScale(id); if (f === 1) return h; const t = `transform:scale(${f.toFixed(4)});transform-origin:50% 75%;`; return h.includes(' style="') ? h.replace(' style="', ' style="' + t) : h.replace(' alt=""', ` style="${t}" alt=""`); }
/* an owned item as it looks now: its level's picture (items.ts) in its paint (paint.ts). While the painted picture is being made the plain one shows. */
const lvOf = id => S.stars[id] || 5;
function skin(id, lv, color) {
  const art = artAt(id, lv || lvOf(id)), c = color === undefined ? S.paint[id] : color; let h = capImg(art);
  if (c) { const src = h.match(/ src="([^"]+)"/)[1], u = painted(src, c, repainted); if (u) h = h.replace(` src="${src}"`, ` src="${u}"`); }
  return h;
}
/* what sits on key k: the cap being tried (key 1), else the equipped one, else nothing (the plain cap) */
const trialOn = () => !!S.trial && S.trial.until > Date.now();
const capOn = k => k === 0 && trialOn() ? { id: S.trial.id, lv: S.trial.lv, color: '' } : S.eq.cap[k] ? { id: S.eq.cap[k], lv: lvOf(S.eq.cap[k]), color: S.paint[S.eq.cap[k]] || '' } : null;
function repainted() { renderCore(true); if ($('#coll').classList.contains('open')) renderColl(); $$('#dcard [data-skin]').forEach(a => { a.innerHTML = skin(a.dataset.skin, +a.dataset.lv, a.dataset.color); }); }
function coreHTML() {
  const two = S.stage >= 2, base = S.eq.base;
  const cap = k => { const o = capOn(k); return o ? skin(o.id, o.lv, o.color) : capImg('cap_orange'); };
  if (!two) {
    const sk = { base1_mint: SK.mint, base1_pink: SK.pink, base1_wood: SK.wood }[base], b = base !== 'white' && hasNew(base) ? A(base, 'cb') : A('kbase_nohook', 'cb').replace('<img ', sk ? `<img style="filter:${sk}" ` : '<img ');
    return `<div class="core c1"><div class="cb">${b}</div>${S.asm < 2 ? '' : `<div class="ck k0">${cap(0)}</div>`}</div>`;
  }
  const bid = base === 'white' ? 'core2_white' : base;
  return `<div class="core c2"><div class="cb">${A(bid, 'cb' + (base === 'white' ? ' neutral' : ''))}</div><div class="ck k0">${cap(0)}</div><div class="ck k1">${cap(1)}</div></div>`;
}
function renderCore(force) {
  const sig = [S.stage >= 2, S.asm < 2, S.eq.base, [0, 1].map(k => { const o = capOn(k); return o && o.id + o.lv + o.color; }).join(), S.eq.charm, S.eq.led].join('|');
  if (sig === coreSig && !force) return; coreSig = sig;
  const h = coreHTML(), ch = S.eq.charm ? `<div class="chm${S.stage >= 2 ? ' c2' : ''}">${A(ITEMS[S.eq.charm].art)}</div>` : '';
  ['#stage', '#bstage'].forEach(s => { const st = $(s); st.querySelector('.obj').innerHTML = h; st.querySelector('.decor').innerHTML = ch; st.classList.toggle('aura', !!S.eq.led); });
  if (asmAnim) { const el = $('#stage .core ' + (asmAnim === 'base' ? '.cb' : '.ck')); if (el) el.classList.add('adrop'); asmAnim = null; }
  asmSync();
}
/* one-time key assembly at the start of reveal phase 0: base drops, tap -> cap drops, then the first real tap fades the bar in. S.asm: 0 base dropping, 1 wait tap, 2 key built (bar hidden), 3 done */
let asmAnim = null, asmTok = 0;
function asmSync() { const a = $('#app'); if (!a) return; a.classList.toggle('asm', S.asm < 3); const st = $('#stage'); let h = st.querySelector('.asmh'); if (S.asm === 1 && !h) { h = document.createElement('div'); h.className = 'asmh'; h.textContent = 'tap!'; st.appendChild(h); } else if (S.asm !== 1 && h) h.remove(); }
function asmDust(st) { const d = document.createElement('img'); d.className = 'asmdust'; d.src = 'assets/fx/fx_dust.png'; d.alt = ''; st.appendChild(d); setTimeout(() => d.remove(), 800); st.classList.remove('shk'); void st.offsetWidth; st.classList.add('shk'); setTimeout(() => st.classList.remove('shk'), 300); }
function asmStart() {
  if (S.asm >= 2) return; const t = ++asmTok; S.asm = 0; asmAnim = 'base'; coreSig = ''; renderCore(true);
  setTimeout(() => { if (t === asmTok && S.asm === 0) { asmDust($('#stage')); click(false); } }, 560);
  setTimeout(() => { if (t === asmTok && S.asm === 0) { S.asm = 1; dirty = true; asmSync(); } }, 900);
}
function asmTap() {
  if (S.asm !== 1) return; S.asm = 2; dirty = true; asmAnim = 'cap'; coreSig = ''; renderCore(true);
  setTimeout(() => { if (S.asm >= 2) { click(false); asmDust($('#stage')); setTimeout(() => click(true), 70); } }, 560);
}
function pressFx(st, key) { /* one tap = one key: the one named by key (nearest to the pointer); no key = alternate (spacebar / hold cheat / auto) */
  const k = key !== undefined ? key : S.stage >= 2 ? kidx : 0; if (key === undefined) kidx = 1 - kidx; const c = 'dn' + k; st.classList.add('dn', c); clearTimeout(st['_t' + k]);
  st['_t' + k] = setTimeout(() => { st.classList.remove(c); if (!st.classList.contains('dn0') && !st.classList.contains('dn1')) st.classList.remove('dn'); }, 50);
  tapFx(st, k); const ch = st.querySelector('.chm img'); if (ch) { ch.classList.remove('swing'); void ch.offsetWidth; ch.classList.add('swing'); } }
/* ===== tap effects (fx.ts): the cap's own, and the big one when the tap meter is full ===== */
let fx = null;
const panelOpen = () => ['#merge', '#coll', '#shop'].some(q => $(q).classList.contains('open'));
function keySpot(st, k) { const el = st.querySelector('.ck.k' + k) || st, a = $('#app').getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left - a.left + r.width / 2, y: r.top - a.top + r.height * .45, r: r.width * .297 }; } /* a cap's painted width is 228 of its 384 px */
/* The effect pack: every key plays its effect at the top level, a key without a cap gets one too. */
const fxOf = k => { const o = capOn(k), all = iap.has('fx'); return o ? { id: o.id, lv: all ? 7 : o.lv } : all ? { id: 'plain', lv: 7 } : null; };
function tapFx(st, k) { const o = fxOf(k); if (!o || !fx || panelOpen()) return; const p = keySpot(st, k); fx.add(tapParts(o.id, o.lv, p.x, p.y, p.r, Math.min(1, Math.max(0, (tapTimes.length - 3) / 7)), Math.random)); }
function renderRage() { $('#ragefill').style.width = Math.min(100, S.rage / CFG.rage.taps * 100) + '%'; }
function rageTap() { if (S.reveal < 2) return; S.rage = (S.rage || 0) + 1; if (S.rage >= CFG.rage.taps) boom(); renderRage(); }
function boom() {
  const st = $('#stage'), o = capOn(0), p = keySpot(st, 0), at = center(st), v = Math.max(1, Math.round(E.playCoins(S, CFG, CFG.rage.minutes) * 10) / 10); S.rage = 0;
  addCoins(v, 'rage'); renderCoins(); renderCards(); fx.add(boomParts(o ? o.id : '', p.x, p.y, p.r, Math.random));
  st.classList.remove('shk'); void st.offsetWidth; st.classList.add('shk'); setTimeout(() => st.classList.remove('shk'), 300); introWarm(); introBoom(true);
  for (let i = 0; i < 6; i++) setTimeout(() => fly(A('coin'), at, center($('.pill.gold')), 600, 60, () => bump($('.pill.gold'))), i * 50); floatAt({ x: at.x, y: at.y - 120 }, 'BOOM! +' + fmt(v), 'float big');
}
/* ===== try a cap with a strong effect: 2 minutes for an ad (or a diamond) ===== */
let tryPick = null;
function pickTrial() { const c = itemsOf('cap').map(x => ({ id: x.id, lv: owned(x.id) || LEVELS[x.id] ? 7 : 5 })).filter(o => !(owned(o.id) && lvOf(o.id) >= o.lv)); return c.length ? c[Math.floor(Math.random() * c.length)] : null; }
function trialTick() { /* every 250 ms */
  const b = $('#trybtn'), now = Date.now();
  if (S.trial && !trialOn()) { const t = S.trial; S.trial = null; S.tryNext = now + CFG.trial.everyMin * 60000; renderCore(true); dirty = true;
    if (!B && !dlgOpen && !panelOpen()) dlg(`<h2>Time's up!</h2><div class="bigart">${skin(t.id, t.lv, '')}</div><p>Merge ${ITEMS[t.id].drop ? 'caps to keep <b>' + nameAt(t.id, t.lv) + '</b> and its effect' : 'on: a boss holds <b>' + nameAt(t.id, t.lv) + '</b>'}.</p>`, [{ t: 'Open Merge', cb: openMerge }], { close: () => {} }); }
  const on = trialOn(); if (on) { tryPick = null; if (!$('#tryart').firstChild) $('#tryart').innerHTML = skin(S.trial.id, S.trial.lv, ''); /* the game was restarted during a trial */ } else if (!tryPick && S.seenItem && S.taps >= CFG.trial.fromTaps && now >= (S.tryNext || 0)) { tryPick = pickTrial(); if (tryPick) $('#tryart').innerHTML = skin(tryPick.id, tryPick.lv, ''); else S.tryNext = now + 3600000; }
  const show = on || (!!tryPick && !B); if (b.classList.contains('show') !== show) b.classList.toggle('show', show); b.classList.toggle('on', on);
  const tag = on ? fmtCd(S.trial.until - now).slice(3) : 'TRY'; if ($('#trytag').textContent !== tag) $('#trytag').textContent = tag;
}
function openTrial() {
  if (trialOn() || !tryPick) return; const t = tryPick, later = () => { tryPick = null; S.tryNext = Date.now() + CFG.trial.everyMin * 60000; trialTick(); };
  offer('trial', { html: `<h2>Try ${nameAt(t.id, t.lv)}</h2><div class="bigart">${skin(t.id, t.lv, '')}</div><p><b>${FX[t.id]}</b></p><p>On your key for ${CFG.trial.minutes} minutes.</p>`, ad: 'trial', gems: CFG.sra.gemPerSra, info: { item: t.id, tier: t.lv }, back: later,
    get: () => { S.trial = { id: t.id, lv: t.lv, until: Date.now() + CFG.trial.minutes * 60000 }; $('#tryart').innerHTML = skin(t.id, t.lv, ''); renderCore(true); trialTick(); } });
}
function nearestKey(e, st) { const ks = [...st.querySelectorAll('.core.c2 .ck')]; if (ks.length < 2) return 0; let best = 0, bd = 1e9; ks.forEach((el, i) => { const r = el.getBoundingClientRect(), d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)); if (d < bd) { bd = d; best = i; } }); return best; }

function renderCoins() { $('#total').textContent = S.taps; $('#btotal').textContent = S.taps; $$('.cv').forEach(e => { e.textContent = fmt(S.coins); }); $$('.gv').forEach(e => { e.textContent = S.gems; }); }
function renderGoal() {
  const M = barMax(), b = Math.min(M, S.bar);
  const prep = S.prepOn, PM = prepMax(), pv = Math.min(PM, S.prepTaps || 0), full = prep && pv >= PM, g = $('#goal');
  $('#goalfill').style.width = ((prep ? pv / PM : b / M) * 100) + '%';
  $('#goaltxt').textContent = megaEnd > performance.now() ? 'MEGA · ' + Math.ceil((megaEnd - performance.now()) / 1000) + 's' : full ? 'BOSS – Tap to fight' : prep ? 'BOSS ' + Math.floor(pv) + ' / ' + PM : Math.floor(b) + ' / ' + M;
  g.classList.toggle('prep', prep); g.classList.toggle('ready', full);
  const sig = prep ? String(S.stage) : ''; if (sig !== bossbSig) { bossbSig = sig; $('#bico').innerHTML = prep ? A(BOSS[S.stage].art) : ''; }
}
const UP = [['income', 'gain', 'Income', () => `${A('coin')} ${fmt(barReward())}/bar`], ['items', 'icon_keys', 'Keys', () => S.items ? `${Math.round(DROP_P * 100)}% item · ${Math.round(luckyP() * 100)}% lucky` : 'Unlocks item drops'], ['auto', 'auto', 'Auto', () => S.auto ? `${autoRate().toFixed(2)} taps/s` : 'Taps for you']];
const HINT = { items: 'Unlocks at Income Lv 2', auto: 'Finish the aura' };
const unlocked = k => k === 'income' || !!S.unl[k];
function syncUnl() { if (S.income >= 2 || S.seenItem || S.stage > 1 || S.loop > 0 || S.done.length) S.unl.items = true; if (S.stage > 1 || S.loop > 0 || S.done.includes('led_aura') || S.auto > 0) S.unl.auto = true; }
function markSeen() { if (S.seenItem) return; S.seenItem = true; S.firstDrop = true; syncUnl(); scheduleAd(); dirty = true; }
let revT = -1e9;
const rvAnim = i => { const e = performance.now() - revT; return e < 4500 && i > 0 ? ` style="animation:rvin 2s ease-out ${(0.5 + 0.6 * i - e / 1000).toFixed(2)}s both"` : ''; };
function syncReveal() { if (S.reveal >= 2) return; if (S.reveal === 0 && (S.income > 0 || S.coins >= cost('income'))) { S.reveal = 1; S.rv1f = S.fills; } applyReveal(); }
function applyReveal() { const a = $('#app'), r = S.reveal; a.classList.toggle('cp', r >= 2 || S.fills >= 1); a.classList.toggle('rv0', r === 0); a.classList.toggle('rv1', r === 1);
  if (r === 0) a.style.setProperty('--rvl', (22 * (1 - Math.pow(0.75, S.fills))).toFixed(1) + '%'); else if (r === 1) a.style.setProperty('--rvl', (42 + 38 * (1 - Math.pow(0.8, Math.max(0, S.fills - S.rv1f)))).toFixed(1) + '%'); else a.style.setProperty('--rvl', '90%'); }
function renderCards() {
  syncUnl(); syncReveal(); if (S.stageStart === undefined) S.stageStart = 0; if (S.barsLeft !== undefined) delete S.barsLeft; if (S.base0) delete S.base0; checkGateBoot();
  $('#cards').innerHTML = UP.map(([k, ic, nm, ef], ci) => { const un = unlocked(k), lv = S[k], c = cost(k), max = lv >= MAXLV, can = un && !max && S.coins >= c, ftue = S.seenItem && k === 'auto' && un && lv === 0 && can;
    return `<div class="card${un ? '' : ' locked'}${S.reveal < 2 && k !== 'income' ? ' rvh' : ''}"${rvAnim(ci)}><div class="lv">${un ? 'Lv ' + lv : 'Locked'}</div><div class="ic">${A(un ? ic : 'lock')}</div><div class="nm">${nm}</div><div class="ef">${un ? ef() : ''}</div>${ftue ? '<div class="ftuehand">👆</div>' : ''}<button class="buy${can ? '' : ' off'}${ftue ? ' pulse' : ''}" data-up="${k}">${!un ? 'Locked' : max ? 'MAX' : A('coin') + fmt(c)}</button></div>`; }).join('');
}
function renderBag() {
  const b = $('#badge'), pairs = hasPair(); b.textContent = S.queue.length ? '+' + S.queue.length : S.newItems ? S.newItems : '!'; b.classList.toggle('show', !!(S.seenItem && (S.queue.length || S.newItems || pairs))); $('#bag').classList.toggle('locked', !S.seenItem);
  $('#collbtn').classList.toggle('on', owned('cap_kitty'));
}
function renderAll() { renderCoins(); renderGoal(); renderCards(); renderCore(); renderBag(); }

/* ===== tapping ===== */
function tap(manual) {
  if (S.asm < 2) return;
  if (B) { if (manual) bossTap(); return; }
  if (S.asm === 2) { S.asm = 3; asmSync(); }
  S.taps++; track.tap(manual); dirty = true; $('#total').textContent = S.taps; tapTimes.push(performance.now()); if (manual) { const tt = $('#total'); tt.classList.remove('tpop'); void tt.offsetWidth; tt.classList.add('tpop'); }
  if (manual && prepFull()) { startBoss(); return; }
  if (manual) rageTap();
  S.bar += tapMul(); if (S.prepOn) S.prepTaps = Math.min(prepMax(), S.prepTaps + tapMul());
  while (S.bar >= barMax()) { S.bar -= barMax(); fill(); }
  renderGoal();
}
function fill() {
  S.fills++; track.bar(); feedPiggy(1 / CFG.iap.piggyPerBars); if (S.reveal < 2) { if (S.income >= 1) { S.reveal = 2; revT = performance.now(); } applyReveal(); } const r = barReward(); payout(r, center($('#stage'))); renderCoins(); 
  const g = $('#goal'); g.classList.remove('flash'); void g.offsetWidth; g.classList.add('flash');
  if (S.items >= 1 && !S.firstAt) S.firstAt = S.fills + 2 + Math.floor(Math.random() * 3); /* rigged first drop 3-5 bars after Keys Lv1 */
  if (!S.firstDrop && S.firstAt && S.fills >= S.firstAt) { S.firstDrop = true; dropItem('led_aura', 1); }
  else if (S.seenItem && S.items > 0) dropRoll();
  renderCards();
}
function dropItem(c, t) { if (c) spawnLoot('i', { c, t }, center($('#stage'))); }
function dropRoll() {
  const { cells, lucky } = D.rollDrop(S, Math.random), at = center($('#stage'));
  cells.forEach(v => { if (v) spawnLoot('i', v, at); }); if (lucky) floatAt(at, 'LUCKY!');
}
const openCells = () => D.openCells(S, CFG);
function placeItem(v) { const e = [], n = openCells(); S.board.forEach((x, i) => { if (!x && i < n) e.push(i); }); if (!e.length) return false; const i = e[Math.floor(Math.random() * e.length)]; S.board[i] = v; spawnCells.add(i); markSeen(); if (v.c) reach(v.c, v.t); return true; }
function reach(c, t) { if (t <= (S.reached[c] || 0)) return; S.reached[c] = t; if (t > 1) track.event('merge_new_tier', { item: c, tier: t }); }
function drain() { while (S.queue.length) { if (!placeItem(S.queue[0])) break; S.queue.shift(); } }
const hasPair = () => { const m = {}; for (const v of S.board) { if (!v || v.g || v.t >= 7) continue; const k = v.c + v.t; if (m[k]) return true; m[k] = 1; } return false; };

/* ===== floor loot (copied from the old game): coins + items spill around the core; tap one or swipe across to collect ===== */
const COINS = [{ id: 'cs1', v: 1 }, { id: 'cs2', v: 5 }, { id: 'cg1', v: 20 }, { id: 'cg2', v: 100 }, { id: 'cd', v: 500 }];
function coinSplit(v) {
  const out = []; let left = v;
  for (let i = COINS.length - 1; i >= 0 && out.length < 7; i--) while (left >= COINS[i].v - 1e-9 && out.length < 7) { out.push(i); left -= COINS[i].v; }
  for (let k = 0; k < out.length; k++) { const i = out[k]; if (i === 0) continue; if (Math.random() < 0.3) continue; const n = Math.round(COINS[i].v / COINS[i - 1].v); if (out.length + n - 1 <= 7) { out.splice(k, 1, ...Array(n).fill(i - 1)); k += n - 1; } }
  if (!out.length) out.push(0);
  const sum = out.reduce((a, i) => a + COINS[i].v, 0), f = v / sum; return out.map(i => ({ id: COINS[i].id, v: COINS[i].v * f }));
}
let lootId = 0, sweeping = false; const LOOT_MAX = 30;
function payout(v, from) { coinSplit(v).forEach((c, i) => setTimeout(() => spawnLoot('c', c.v, from, c.id), i * 60)); }
function lootSpot() {
  const w = $('#stagewrap').getBoundingClientRect(), st = $('#stage').getBoundingClientRect();
  const cx = st.left + st.width / 2 - w.left, cy = st.top + st.height / 2 - w.top, R = st.width / 2;
  for (let k = 0; k < 12; k++) { const a = Math.random() * Math.PI * 2, r = R * (0.95 + Math.random() * 0.45), x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.85; if (x > 20 && x < w.width - 20 && y > 20 && y < w.height - 20) return { x, y }; }
  return { x: 20 + Math.random() * (w.width - 40), y: w.height - 24 - Math.random() * 30 };
}
function makePick(o, from) {
  const el = document.createElement('div'); el.className = 'pick' + (o.k === 'i' ? ' item' : ''); el.dataset.id = o.id;
  el.innerHTML = o.k === 'c' ? A(o.cid || 'cs1') : A(o.v.g ? 'gift' : tileArt(o.v)); el.style.left = o.x + 'px'; el.style.top = o.y + 'px'; $('#loot').appendChild(el);
  if (from) { const w = $('#loot').getBoundingClientRect(), dx = from.x - w.left - o.x, dy = from.y - w.top - o.y;
    el.animate([{ transform: `translate(${dx}px,${dy}px) scale(.4)` }, { transform: `translate(${dx * .4}px,${dy * .4 - 60}px) scale(1.15)`, offset: .5 }, { transform: 'none' }], { duration: 650 + Math.random() * 250, easing: 'cubic-bezier(.3,.6,.4,1)' }); }
}
function spawnLoot(k, v, from, cid) {
  const p = lootSpot(), o = { id: ++lootId, k, v, x: Math.round(p.x), y: Math.round(p.y) };
  if (k === 'c') { o.cid = cid || 'cs1'; o.exp = Date.now() + 10000 + Math.random() * 10000; }
  S.loot.push(o); makePick(o, from); dirty = true; while (S.loot.length > LOOT_MAX) collectLoot((S.loot.find(o => o.k === 'c') || S.loot[0]).id); /* never silently evict the unpicked first item */
}
function collectLoot(id) {
  const i = S.loot.findIndex(o => o.id === id); if (i < 0) return; const o = S.loot.splice(i, 1)[0], el = document.querySelector(`.pick[data-id="${id}"]`), p = el ? center(el) : center($('#stage')); if (el) el.remove();
  if (o.k === 'c') { addCoins(o.v, 'bar'); renderCoins(); renderCards(); fly(A(o.cid || 'cs1'), p, center($('.pill.gold')), 450, 30, () => bump($('.pill.gold'))); floatAt(p, '+' + fmt(o.v)); }
  else { const first = !S.seenItem; if (!placeItem(o.v)) S.queue.push(o.v); S.newItems++; if ($('#merge').classList.contains('open')) renderMerge(); fly(A(o.v.g ? 'gift' : tileArt(o.v)), p, center($('#bag')), 600, 40, renderBag); renderBag(); renderCards();
    if (first) dlg(`<h2>First item!</h2><div class="bigart">${A(o.v.g ? 'gift' : tileArt(o.v))}</div><p>Merge matching items to build parts for your key.</p>`, [{ t: 'Close', cls: 'gray' }, { t: 'Open Merge', cb: openMerge }]); }
  dirty = true;
}
const collectAll = () => S.loot.slice().forEach(o => collectLoot(o.id));
function renderLoot() { $('#loot').innerHTML = ''; S.loot.forEach(o => { if (o.id > lootId) lootId = o.id; makePick(o); }); }
function sweepAt(x, y) { const el = document.elementFromPoint(x, y), pk = el && el.closest && el.closest('.pick'); if (pk) collectLoot(+pk.dataset.id); }

/* ===== upgrades ===== */
function buyUp(k) { const c = cost(k); if (S[k] >= MAXLV || S.coins < c) return; addCoins(-c, k); S[k]++; track.event('upgrade_buy', { up: k, lv: S[k], price: c }); renderCoins(); renderCards(); renderGoal(); }

/* ===== chains / collection ===== */
const refill = () => D.refill(S, Math.random);
function collect(id) {
  const it = ITEMS[id]; if (!it || owned(id)) return; markSeen(); S.coll[it.cat].push(id); S.done.push(id); S.stars[id] = 5; reach(id, 5);
  if (id === 'led_aura' && S.phase === 0) { S.phase = 1; S.slots = 1; S.active = ['cap_kitty']; }
  else if (id === 'cap_kitty' && S.phase <= 1) { S.phase = 2; S.slots = 2; S.slot3At = collected() + 2; refill(); }
  else { S.active = S.active.filter(c => c !== id); if (S.phase === 2) { if (S.slots < 3 && S.slot3At !== null && collected() >= S.slot3At) S.slots = 3; refill(); } }
  checkGate(); dirty = true; renderAll();
}
const perkTxt = id => `+${Math.round(E.PERK.item * 100)}% tap bonus` + ((S.stars[id] || 5) > 5 ? ` (+${Math.round(E.PERK.star * 100 * ((S.stars[id] || 5) - 5))}% for the upgrade)` : '');
const starTxt = n => n >= 6 ? '★'.repeat(n - 5) : '';
function equip(id, key) {
  if (id === 'white') { S.eq.base = 'white'; dirty = true; renderCore(); renderColl(); renderAll(); return; }
  const it = ITEMS[id]; if (!owned(id)) return;
  if (it.cat === 'cap') S.eq.cap[key || 0] = id; else if (it.cat === 'base') S.eq.base = id; else S.eq[it.cat] = id;
  dirty = true; renderCore(); renderColl(); renderAll();
}
let swapLock = false;
function popOff(el) { /* the old part pops off the key with a small puff */
  const r = el.getBoundingClientRect(), im = el.querySelector('img') || el, c = document.createElement('img'); c.src = im.src; c.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;object-fit:contain;z-index:57;pointer-events:none;filter:${im.style.filter || 'none'}`; document.body.appendChild(c); el.style.visibility = 'hidden';
  c.animate([{ transform: 'translate(0,0) rotate(0) scale(1)', opacity: 1 }, { transform: `translate(${(Math.random() - .5) * 80}px,-150px) rotate(${(Math.random() < .5 ? -1 : 1) * 40}deg) scale(.7)`, opacity: 0 }], { duration: 340, easing: 'ease-out' }).onfinish = () => c.remove();
  const p = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  for (let k = 0; k < 6; k++) { const d = document.createElement('div'); d.className = 'puff'; document.body.appendChild(d); const a = k / 6 * 6.283; d.animate([{ transform: `translate(${p.x}px,${p.y}px) scale(.3)`, opacity: .85 }, { transform: `translate(${p.x + Math.cos(a) * 46}px,${p.y + Math.sin(a) * 30}px) scale(1.5)`, opacity: 0 }], { duration: 400, easing: 'ease-out' }).onfinish = () => d.remove(); }
}
function swapEquip(id, key) { /* Use: back to Home, then the old part pops off and the new one drops in (~0.95 s, key input blocked meanwhile) */
  const cat = id === 'white' ? 'base' : ITEMS[id] && ITEMS[id].cat; if (!cat || (id !== 'white' && !owned(id))) return;
  closeMerge(); closeColl(); $('#shop').classList.remove('open'); if (B || swapLock) { equip(id, key); return; }
  const st = $('#stage'), k = key || 0; swapLock = true; st.classList.add('swap'); st.dataset.swap = cat;
  const oldSel = cat === 'cap' ? '.ck.k' + k : cat === 'base' ? '.cb' : cat === 'charm' ? '.chm' : null, oldEl = oldSel && st.querySelector(oldSel); if (oldEl) popOff(oldEl);
  setTimeout(() => {
    equip(id, key); renderCore(true);
    const nn = cat === 'cap' ? st.querySelector('.ck.k' + k) : cat === 'base' ? st.querySelector('.cb') : cat === 'charm' ? st.querySelector('.chm') : null;
    if (nn) nn.classList.add(cat === 'charm' ? 'charmin' : 'swapin');
    if (cat === 'sw') { st.classList.add('swflash'); st.querySelectorAll('.ck').forEach(e => e.classList.add('swapin')); }
    if (cat === 'led') st.classList.add('ledin');
    const ring = document.createElement('div'); ring.className = 'ringfx'; st.appendChild(ring); setTimeout(() => ring.remove(), 700); burst(center(st), 10);
  }, 340);
  setTimeout(() => { swapLock = false; st.classList.remove('swap', 'swflash', 'ledin'); delete st.dataset.swap; st.querySelectorAll('.swapin,.charmin').forEach(e => e.classList.remove('swapin', 'charmin')); }, 960);
}
function useDlgButtons(id) {
  const it = ITEMS[id];
  if (it.cat === 'cap' && S.stage >= 2) return [{ t: 'Close', cls: 'gray' }, { t: 'Key 1', cb: () => swapEquip(id, 0) }, { t: 'Key 2', cb: () => swapEquip(id, 1) }];
  if (it.cat === 'base' && it.core !== coreOf(S.stage)) return [{ t: 'OK', cls: 'gray' }];
  return [{ t: 'Close', cls: 'gray' }, { t: 'Use', cb: () => swapEquip(id) }];
}
function completePopup(id, title, sub) {
  dlg(`<h2>${title}</h2><div class="bigart">${A(ITEMS[id].art)}</div><p><b>${ITEMS[id].name}</b></p><p class="devnote" style="opacity:.8">${sub}</p>`, useDlgButtons(id));
}
const SING = { cap: 'cap', base: 'base', sw: 'switch', charm: 'charm', led: 'LED' };
function completeChain(c) { collect(c); completePopup(c, 'New ' + SING[ITEMS[c].cat] + '!', 'Added to your Collection · ' + perkTxt(c)); }
function upgradePopup(c, n) {
  S.stars[c] = n; dirty = true; renderAll();
  dlg(`<h2>Upgraded ${'★'.repeat(n - 5)}${n}</h2><div class="bigart">${A(artAt(c, n))}</div><p><b>${nameAt(c, n)}</b> · level ${n}</p><div class="stars">${'★'.repeat(n - 4)}</div><p class="devnote" style="opacity:.8">${perkTxt(c)}</p>`, ITEMS[c].cat === 'cap' ? useDlgButtons(c) : [{ t: 'Nice' }]);
}

/* ===== merge board ===== */
const tileArt = v => v.g ? 'gift' : v.t <= 4 ? v.c + '_t' + v.t : artAt(v.c, v.t);
/* merged from the live version: items that still use shared category art get a per-item colour tint so every item looks different */
const ITINT = {};
['cap', 'base', 'sw', 'charm', 'led'].forEach(cat => { const H = [0, 150, 245, 300, 95, 195]; Object.values(ITEMS).filter(x => x.cat === cat && x.drop).forEach((x, i) => { ITINT[x.id] = `sepia(.55) saturate(2.4) hue-rotate(${H[i % H.length]}deg) brightness(1.03)`; }); });
const fitArt = v => { const n = tileArt(v), f = v.g ? null : fitTier(n, v.t); return f ? `<span class="fit" style="${Object.entries(f).map(([k, x]) => `${k}:${x.toFixed(1)}%`).join(';')}">${A(n)}</span>` : A(n); }; /* higher tier = drawn bigger */
const tint = v => ''; /* no shared tint fallbacks for board tiles */
const tileHTML = (v, extra = '') => `<div class="tile ${v.g ? 'gift' : 't' + v.t}${v.t > 5 && LEVELS[v.c] ? ' own' : ''} ${extra}${tint(v)}">${fitArt(v)}</div>`;
function renderMerge() {
  drain(); const b = $('#board'); let h = '';
  const open = openCells(), price = D.nextRow(S, CFG);
  for (let i = 0; i < open; i++) { const v = S.board[i], r = Math.floor(i / COLS), cl = (i % COLS + r) % 2;
    h += `<div class="cell c${cl}${sel === i ? ' sel' : ''}" data-i="${i}">${v ? tileHTML(v, (i === popCell ? 'pop ' : '') + (spawnCells.has(i) ? 'spawn' : '')) : ''}</div>`; }
  for (let i = open; i < CELLS; i += COLS) h += i === open ? `<button class="lrow next" aria-label="Open ${COLS} more cells for ${price} diamonds">${A('lock')}<span class="buy blue">${A('gem')} ${price}</span></button>` : `<div class="lrow">${A('lock')}</div>`;
  b.innerHTML = h; popCell = -1; spawnCells.clear();
  renderFoot();
}
let footChain = null;
function tipHTML() { const ac = S.active.filter(c => !owned(c)), first = ac[0] || S.active[0];
  return '<div id="mgoal">' + (first ? `<div class="gi">${A(ITEMS[first].art)}</div><div><b>Make</b><small>Merge pieces to build: ${S.active.map(c => ITEMS[c].name).join(', ')}</small></div>` : `<div class="gi">${A('gift')}</div><div><b>All done here</b><small>Keep merging to upgrade items to ★6 and ★7</small></div>`) + '</div>'; }
function renderFoot() { /* one slot: the Make tooltip when the screen opens; the first touched item swaps it for that item's chain strip */
  const c = footChain; if (!c) { $('#mslot').innerHTML = tipHTML(); return; }
  const rc = S.reached[c] || 0; let s = `<div class="strip"><div class="row">`;
  for (let t = 1; t <= 7; t++) s += (t > 1 ? '<span class="ar">›</span>' : '') + `<span class="st${t <= rc ? ' ok' : ''}">${t <= rc ? fitArt({ c, t }) : '<span class="qm">?</span>'}</span>`;
  $('#mslot').innerHTML = s + '</div></div>';
}
function canMerge(i, j) { const a = S.board[i], b = S.board[j]; return i !== j && a && b && !a.g && !b.g && a.c === b.c && a.t === b.t && a.t < 7; }
function mergeInto(i, j) {
  const a = S.board[i], c = a.c, nt = a.t + 1;
  if (nt === 5 && !owned(c) && c === 'cap_kitty' && !owned('led_aura')) { showTip($(`.cell[data-i="${j}"]`), 'Finish the Aura first'); const t = $(`.cell[data-i="${j}"] .tile`); if (t) { t.classList.add('wiggle'); setTimeout(() => t.classList.remove('wiggle'), 400); } return false; }
  S.board[i] = null;
  const bcell = $(`.cell[data-i="${j}"]`), bp = bcell ? center(bcell) : null;
  if (nt === 5 && !owned(c)) { S.board[j] = null; renderMerge(); if (bp) burst(bp, 10); completeChain(c); }
  else if ((nt === 6 || nt === 7) && (S.stars[c] || 5) < nt) { S.board[j] = null; reach(c, nt); renderMerge(); if (bp) burst(bp, 10); upgradePopup(c, nt); } /* first ★6 / ★7 of a chain: popup + Collection, leaves the board like t5 */
  else { S.board[j] = { c, t: nt }; reach(c, nt); popCell = j; renderMerge(); if (bp) burst(bp, 10); }
  dirty = true; renderBag(); return true;
}
function burst(p, n) { for (let k = 0; k < n; k++) { const el = document.createElement('div'); el.className = 'fly'; el.style.width = el.style.height = '22px'; el.innerHTML = A('sparkle'); document.body.appendChild(el); const a = k / n * 6.283 + Math.random() * .5, d = 40 + Math.random() * 30;
  el.animate([{ transform: `translate(${p.x - 11}px,${p.y - 11}px) scale(.5)`, opacity: 1 }, { transform: `translate(${p.x - 11 + Math.cos(a) * d}px,${p.y - 11 + Math.sin(a) * d}px) scale(1.1)`, opacity: 0 }], { duration: 500, easing: 'ease-out' }).onfinish = () => el.remove(); } }
function openGift(i) { /* what is inside: drops.ts (the first gift holds a pair; after some random ones, the piece the board needs) */
  S.board[i] = null; const g = D.openGift(S, CFG, Math.random); track.event('gift_open', { first: +g.first, needed: +g.hit });
  const at = center($(`.cell[data-i="${i}"]`));
  g.cells.forEach(v => { if (v.j) { addJar(v.j, 'gift'); flyJar(v.j, at); } else if (!placeItem(v)) S.queue.push(v); }); renderMerge(); renderBag(); }
/* locked rows: diamonds open the next one, top to bottom */
function openRow() {
  const price = D.nextRow(S, CFG); if (price === null) return;
  offer('board', { html: `<h2>More room</h2><div class="offic">${A('lock')}<b>+${COLS} cells</b></div><p>${openCells()} of ${CELLS} cells are open.</p>`, gems: price, info: { row: S.rows + 1, price },
    get: () => { const from = openCells(); S.rows++; track.event('board_unlock', { row: S.rows, price, cells: openCells() }); renderMerge(); for (let i = from; i < openCells(); i++) { const c = $(`.cell[data-i="${i}"]`); if (c) c.classList.add('fresh'); } burst(center($(`.cell[data-i="${from + 2}"]`)), 12); } });
}
function boardDown(e) {
  const cell = e.target.closest('.cell'); if (!cell) return; const i = +cell.dataset.i, v = S.board[i]; if (!v) return;
  drag = { i, x0: e.clientX, y0: e.clientY, moved: false, ghost: null }; if (v.c) { footChain = v.c; renderFoot(); }
}
function boardMove(e) {
  if (!drag) return; const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) > 8 && !S.board[drag.i].g) {
    drag.moved = true; const src = $(`.cell[data-i="${drag.i}"]`), r = src.getBoundingClientRect(), g = document.createElement('div'); g.className = 'ghost'; g.style.width = r.width + 'px'; g.style.height = r.height + 'px'; g.innerHTML = tileHTML(S.board[drag.i]); document.body.appendChild(g); drag.ghost = g; drag.w = r.width; drag.h = r.height;
    src.querySelector('.tile').classList.add('lifted');
  }
  if (drag.moved) { drag.ghost.style.transform = `translate(${e.clientX - drag.w / 2}px,${e.clientY - drag.h / 2 - 14}px) scale(1.12)`; $$('.cell.hover').forEach(c => c.classList.remove('hover')); const t = document.elementFromPoint(e.clientX, e.clientY), c = t && t.closest ? t.closest('.cell') : null; if (c) c.classList.add('hover'); }
}
function boardUp(e) {
  if (!drag) return; const d = drag; drag = null; if (d.ghost) d.ghost.remove(); $$('.cell.hover').forEach(c => c.classList.remove('hover'));
  if (!d.moved) { tapCell(d.i); return; }
  const t = document.elementFromPoint(e.clientX, e.clientY), c = t && t.closest ? t.closest('.cell') : null; if (!c) { renderMerge(); return; }
  dropOn(d.i, +c.dataset.i);
}
function dropOn(i, j) {
  sel = null; if (i === j) { renderMerge(); return; }
  if (canMerge(i, j)) { if (!mergeInto(i, j)) renderMerge(); return; }
  if (!S.board[j]) { S.board[j] = S.board[i]; S.board[i] = null; } else { const t = S.board[j]; S.board[j] = S.board[i]; S.board[i] = t; }
  renderMerge();
}
function tapCell(i) {
  const v = S.board[i]; if (!v) { if (sel !== null) { dropOn(sel, i); return; } renderMerge(); return; }
  if (v.g) { openGift(i); return; }
  if (sel === null || sel === i) { sel = sel === i ? null : i; renderMerge(); return; }
  if (canMerge(sel, i)) { const s = sel; sel = null; if (!mergeInto(s, i)) renderMerge(); return; }
  sel = i; renderMerge();
}
function openMerge() { closeColl(); S.newItems = 0; sel = null; footChain = null;
  if (S.seenItem && !S.firstGift) { S.firstGift = true; const i = !S.board[20] ? 20 : S.board.findIndex(v => !v); if (i >= 0) { S.board[i] = { g: 1 }; spawnCells.add(i); } }
  renderMerge(); $('#merge').classList.add('open'); renderBag(); }
function closeMerge() { $('#merge').classList.remove('open'); renderBag(); save(); }

/* ===== collection ===== */
function ceHTML(id, o) {
  const it = ITEMS[id], own = owned(id), eq = o.eq;
  return `<button class="ce${own ? '' : ' lock'}${eq ? ' eq' : ''}" data-id="${id}"><span class="ca">${own && it.cat === 'cap' ? skin(id) : A(it.art)}</span>${own ? nameAt(id, lvOf(id)) : it.name}${own && S.stars[id] > 5 ? `<span class="star">${'★'.repeat(S.stars[id] - 5)}</span>` : ''}${eq ? '<span class="tag">Equipped</span>' : ''}${own ? '' : '<small>Not found yet</small>'}</button>`;
}
function renderColl() {
  const cc = coreOf(S.stage); let h = '';
  const sec = (title, sub, list) => { h += `<h3>${title}</h3><div class="cgrid">${list.join('')}</div>`; };
  h += `<div class="jars"><b>Paint</b>${D.COLORS.map(c => `<span class="jarn${S.jars[c] ? '' : ' no'}">${A('jar_' + c)}<i>${S.jars[c] || 0}</i></span>`).join('')}</div>`;
  sec('Caps', ownedCnt('cap') + '/' + itemsOf('cap').length, itemsOf('cap').map(i => ceHTML(i.id, { eq: S.eq.cap.slice(0, cc).includes(i.id) })));
  const whiteTile = `<button class="ce${S.eq.base === 'white' ? ' eq' : ''}" data-base="white"><span class="ca">${A(cc === 1 ? 'kbase_nohook' : 'core2_white')}</span>White base${S.eq.base === 'white' ? '<span class="tag">Equipped</span>' : ''}</button>`;
  const skins = itemsOf('base').filter(x => x.core === cc);
  sec('Bases', cc + '-key core · ' + skins.filter(x => owned(x.id)).length + '/' + skins.length, [whiteTile].concat(skins.map(i => ceHTML(i.id, { eq: S.eq.base === i.id }))));
  sec('Switches', ownedCnt('sw') + '/' + itemsOf('sw').length, itemsOf('sw').map(i => ceHTML(i.id, { eq: S.eq.sw === i.id })));
  sec('Charms', ownedCnt('charm') + '/' + itemsOf('charm').length, itemsOf('charm').map(i => ceHTML(i.id, { eq: S.eq.charm === i.id })));
  sec('LED', 'v1: aura only', itemsOf('led').map(i => ceHTML(i.id, { eq: S.eq.led === i.id })));
  $('#collin').innerHTML = h;
}
const ownedCnt = cat => S.coll[cat].length;
function collClick(e) {
  const b = e.target.closest('.ce'); if (!b) return; const id = b.dataset.id; if (!id) return;
  if (!owned(id)) { showTip(b, 'Not found yet'); return; }
  const it = ITEMS[id]; if (it.cat === 'cap') { capDlg(id); return; }
  dlg(`<h2>${it.name}</h2><div class="bigart">${A(it.art)}</div>${S.stars[id] > 5 ? `<div class="stars">${'★'.repeat(S.stars[id] - 4)}</div>` : ''}<p class="devnote" style="opacity:.8">${perkTxt(id)}<br>Perks (crit, combo...) come later</p>`, useDlgButtons(id));
}
/* ===== paint jars: one jar opens one colour for one cap, for good ===== */
const randColor = () => D.COLORS[Math.floor(Math.random() * D.COLORS.length)];
function addJar(c, src) { S.jars[c] = (S.jars[c] || 0) + 1; dirty = true; track.event('jar_get', { color: c, source: src }); }
function flyJar(c, from) { const to = { x: from.x, y: Math.max(60, from.y - 130) }; fly(A('jar_' + c, 'jarfly'), from, to, 700, 40, () => floatAt({ x: Math.max(90, Math.min(innerWidth - 90, to.x)), y: to.y }, `+1 ${PAINT[c].name} paint`)); }
const hasPaint = (id, c) => !c || (S.paints[id] || []).includes(c);
/* A cap: its levels, its colours (pick = the colour being looked at), and Use. */
function capDlg(id, pick) {
  const cur = S.paint[id] || '', c = pick === undefined ? cur : pick, lv = lvOf(id), own = hasPaint(id, c), again = p => () => capDlg(id, p);
  const set = () => { if (c) S.paint[id] = c; else delete S.paint[id]; dirty = true; renderAll(); renderColl(); };
  if (own && c !== cur) set();
  const lvs = [5, 6, 7].map(n => `<span class="lvc${n <= lv ? '' : ' no'}"><span data-skin="${id}" data-lv="${n}" data-color="${c}">${skin(id, n, c)}</span><i>${n <= lv ? nameAt(id, n) : 'Level ' + n}</i></span>`).join('');
  const sw = [''].concat(D.COLORS).map(k => `<button class="sw${k === c ? ' on' : ''}${hasPaint(id, k) ? ' got' : ''}" data-c="${k}" aria-label="${k ? PAINT[k].name : 'Original'}">${k ? A('jar_' + k) + (hasPaint(id, k) ? '<i>✓</i>' : `<i>${S.jars[k] || 0}</i>`) : A(ITEMS[id].art)}</button>`).join('');
  const n = S.jars[c] || 0, use = () => { S.jars[c]--; (S.paints[id] = S.paints[id] || []).push(c); track.event('paint_use', { item: id, color: c }); set(); burst(center($('#dcard')), 12); capDlg(id); };
  dlg(`<h2>${nameAt(id, lv)}</h2><div class="bigart" data-skin="${id}" data-lv="${lv}" data-color="${c}">${skin(id, lv, c)}</div><div class="lvs">${lvs}</div><div class="sws">${sw}</div><p class="devnote" style="opacity:.8">${own ? `Tap effect: <b>${FX[id]}</b>${lv < 7 ? ', stronger at level ' + (lv + 1) : ''}<br>${perkTxt(id)}` : n ? `Use 1 ${PAINT[c].name} paint? This cap keeps the colour.` : `No ${PAINT[c].name} paint left`}</p>`,
    own ? useDlgButtons(id) : [{ t: 'Back', cls: 'gray', cb: again() }, n ? { t: 'Paint', cb: use } : { t: 'Get paint', cb: () => offer('jar', { html: `<h2>${PAINT[c].name} paint</h2><div class="bigart">${A('jar_' + c)}</div><p>One jar paints one cap. Gifts and bosses drop them too.</p>`, ad: 'jar', gems: CFG.jar.gems, info: { color: c }, get: how => { addJar(c, how); capDlg(id, c); }, back: again(c) }) }],
    { still: pick !== undefined, after() { $$('#dcard .sw').forEach(b => { b.onclick = () => { $('#dlg').classList.remove('show'); dlgOpen = false; capDlg(id, b.dataset.c); }; }); } });
}
function openColl() { if (!owned('cap_kitty')) return; closeMerge(); renderColl(); $('#coll').classList.add('open'); }
function closeColl() { $('#coll').classList.remove('open'); }

/* ===== shop ===== */
const FD_CD = CFG.gems.freeEveryHours * 3600 * 1000; /* free diamond: timestamp of the next one saved in S.fdNext */
const fmtCd = ms => { const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), x = t % 60; return h + ':' + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); };
/* ----- packs: what each one gives; ids and one-time handling are in iap.ts, numbers in config.ts (iap) ----- */
const PACK_ART = { starter: 'cap_flame', noads: 'shop_noads', x2: 'coin', fx: 'shop_fx', gems1: 'shop_gems1', gems2: 'shop_gems2', gems3: 'shop_gems3', chest1: 'shop_chest1', chest2: 'shop_chest2', slots: 'shop_slots', piggy: 'shop_piggy' };
const PACK_TXT = { noads: 'No more ads between stages. Ads you choose to watch stay.', x2: 'All coins x2, forever', fx: 'Every key plays its strongest tap effect, even a plain one' };
const starterCap = () => ['cap_flame', 'cap_ghost', 'cap_cloud', 'cap_frog', 'cap_puppy'].find(c => !owned(c));
const piggyGems = () => Math.floor(S.piggy || 0);
function feedPiggy(n) { S.piggy = Math.min(CFG.iap.piggyMax, (S.piggy || 0) + n); dirty = true; }
const canBuy = k => iap.can(k) && (k !== 'slots' || openCells() < CELLS) && (k !== 'piggy' || piggyGems() >= CFG.iap.piggyMin) && (k !== 'starter' || S.bossWins >= CFG.iap.starterWins);
const packLabel = k => k === 'slots' ? `+${Math.min(CELLS - openCells(), CFG.iap.slotRows * COLS)} cells` : k === 'gems1' ? CFG.iap.gems[0] + ' diamonds' : PACKS[k].name;
/* The pack a popup sells next to its ad and diamond buttons. */
const packFor = place => ({ coins: ['x2'], board: ['slots'], jar: ['fx'], trial: ['starter', 'fx'] }[place] || []).concat('gems1').find(canBuy) || null;
/* A paid pack goes into the game (called by iap.ts, once per purchase). */
function grant(k, qty, restored) {
  const c = CFG.iap, got = [], gems = n => { addGems(n, 'iap'); got.push(`${A('gem')} +${n} diamonds`); };
  for (let i = 0; i < qty; i++) {
    if (k.startsWith('gems')) gems(c.gems[+k[4] - 1]);
    else if (k === 'piggy') { gems(Math.max(c.piggyMin, piggyGems())); S.piggy = 0; }
    else if (k === 'slots') { const from = openCells(); S.rows = Math.min((CELLS - CFG.board.open) / COLS, S.rows + c.slotRows); const n = openCells() - from; if (n) { got.push(`${A('shop_slots')} +${n} cells on the merge board`); track.event('board_unlock', { row: S.rows, price: 0, cells: openCells() }); } else gems(c.gems[0] * 2); }
    else if (k.startsWith('chest')) { const p = D.chest(S, CFG, k === 'chest1' ? c.chestSmall : c.chestBig, Math.random); if (p.length) { S.queue.push(...p); got.push(`${A(PACK_ART[k])} ${p.length} pieces for the merge board`); } else gems(c.gems[0]); }
    else if (k === 'starter') { gems(c.starterGems); const cap = starterCap(); if (cap) { collect(cap); got.push(`${A(ITEMS[cap].art)} ${ITEMS[cap].name}`); } else gems(c.gems[0]); }
    else got.push(PACK_TXT[k]);
    if (k === 'starter' || k === 'chest2') { const j = randColor(); addJar(j, 'iap'); got.push(`${A('jar_' + j)} ${PAINT[j].name} paint`); }
  }
  if (k === 'x2') S.x2 = true; if (!restored) track.iapDone(PACKS[k].id, PACKS[k].usd);
  drain(); renderAll(); if ($('#merge').classList.contains('open')) renderMerge(); save();
  if (!(restored && PACK_TXT[k])) dlg(`<h2>${restored ? 'Welcome back!' : 'Thank you!'}</h2><div class="bigart">${A(PACK_ART[k])}</div>${got.map(t => `<p class="jarline">${t}</p>`).join('')}`, [{ t: 'Great' }], { after: () => burst(center($('#dcard')), 14) });
}
const iapHooks = { grant, pending: k => dlg(`<h2>Payment on its way</h2><div class="bigart">${A(PACK_ART[k])}</div><p>You get <b>${PACKS[k].name}</b> as soon as the payment is through.</p>`),
  changed: () => { S.x2 = iap.has('x2'); if ($('#shop').classList.contains('open')) renderShop(); } };
const iapBox = { getItem: LS.get, setItem: LS.set };
let iap = new Iap(window.TMStore || demoStore(), iapHooks, iapBox);
async function iapStart() {
  if (!await iap.load() && window.TMStore && window.TMStore.debug) { iap = new Iap(demoStore(), iapHooks, iapBox); await iap.load(); }
  iapCheck();
}
function iapCheck() { if (introOn || !S.ftueDone) setTimeout(iapCheck, 2000); else iap.check(); } /* not during the story: it may open a popup */
async function buyPack(k, place) {
  if (!canBuy(k)) return; const id = PACKS[k].id; track.event('iap_start', { id, place });
  const r = await iap.buy(k); if (r.status !== 'ok') track.event('iap_fail', { id, place, status: r.status, code: r.code || 0 });
  if (r.status === 'error') { dlg('<h2>Purchase failed</h2><p>It did not go through. Try again in a moment.</p>', [{ t: 'OK', cls: 'gray' }]); iap.check(); }
}
const starterHTML = () => { const cap = starterCap(); return `<div class="kit"><span>${A('shop_gems1')}<b>+${CFG.iap.starterGems}</b></span>${cap ? `<span>${A(ITEMS[cap].art)}<b>${ITEMS[cap].name}</b></span>` : ''}<span>${A('jar_blue')}<b>1 paint</b></span></div>`; };
function starterDlg(place) {
  track.event('iap_show', { place, id: PACKS.starter.id });
  dlg(`<h2>Starter pack</h2>${starterHTML()}<p>${starterCap() ? '<b>' + FX[starterCap()] + '</b><br>' : ''}One-time offer</p>`, [{ t: iap.price.get('starter'), cb: () => buyPack('starter', place) }], { close: () => {} });
}
const priceBtn = k => PACKS[k].once && iap.has(k) ? '<span class="got">&#10003; Yours</span>' : `<button class="buy${canBuy(k) ? '' : ' off'}" data-buy="${k}">${iap.price.get(k)}</button>`;
function packsHTML() {
  const c = CFG.iap; if (!iap.price.size) return '<div class="snone">Packs are not available right now.</div>';
  const has = k => iap.price.has(k) || iap.has(k), row = (k, badge, extra = '') => has(k) ? `<div class="sbox srow"><span class="big">${A(PACK_ART[k])}${badge ? `<b>${badge}</b>` : ''}</span><div class="sdesc">${PACKS[k].name}<small>${extra || PACK_TXT[k]}</small></div>${priceBtn(k)}</div>` : '';
  const tile = (k, t, s = '') => has(k) ? `<div class="spack"><div class="gems">${A(PACK_ART[k])}</div><b>${t}</b>${s ? `<small>${s}</small>` : ''}${priceBtn(k)}</div>` : '';
  const grid = (title, tiles) => tiles ? `<div class="shead">${title}</div><div class="sgrid">${tiles}</div>` : '', n = piggyGems();
  return (canBuy('starter') ? `<div class="sbox starter"><div class="stag">Starter pack</div>${starterHTML()}${priceBtn('starter')}</div>` : '')
    + grid('Diamonds', ['gems1', 'gems2', 'gems3'].map((k, i) => tile(k, c.gems[i])).join(''))
    + row('piggy', '', `<span class="pbar"><i style="width:${n / c.piggyMax * 100}%"></i><em>${A('gem')} ${n} / ${c.piggyMax}</em></span>${n < c.piggyMin ? `Open it from ${c.piggyMin}. Ads and bosses fill it.` : 'Play on and it holds more.'}`)
    + grid('Merge', tile('chest1', PACKS.chest1.name, c.chestSmall[0] + c.chestSmall[1] + ' pieces') + tile('chest2', PACKS.chest2.name, c.chestBig[0] + c.chestBig[1] + ' pieces + paint') + (openCells() < CELLS ? tile('slots', PACKS.slots.name, `+${Math.min(CELLS - openCells(), c.slotRows * COLS)} cells`) : ''))
    + '<div class="shead">Forever</div>' + row('x2', 'x2') + row('fx') + row('noads') + '<button class="srestore" data-restore>Restore purchases</button>';
}
/* The countdown runs four times a second: only its text changes, a new list would swallow a tap on a button. */
function shopTick() { const e = $('#shopin [data-cd]'), left = S.fdNext - Date.now(); if (e && left > 0) e.textContent = fmtCd(left); else if (e) renderShop(); }
function renderShop() {
  const left = S.fdNext - Date.now();
  $('#shopin').innerHTML = !S.seenItem ? '<div class="sbox"><div class="stag">Free +1 ' + A('gem') + '</div><div class="srow"><div class="sdesc">Unlocks with your first item</div></div></div>'
    : '<div class="sbox"><div class="stag">Free +' + CFG.gems.freeAd + ' ' + A('gem') + '</div><div class="srow"><span class="big">' + A('gem') + '<b>+' + CFG.gems.freeAd + '</b></span><div class="sdesc">Watch an ad<small>Once every ' + CFG.gems.freeEveryHours + ' hours</small>' + (left > 0 ? '<button class="buy off" data-cd>' + fmtCd(left) + '</button>' : '<button class="buy" data-fd>' + A('ad') + ' Free</button>') + '</div></div></div>' + packsHTML();
}
function shopClick(e) {
  const b = e.target.closest('[data-buy]'); if (b) { if (b.classList.contains('off')) showTip(b, `From ${CFG.iap.piggyMin} diamonds`); else buyPack(b.dataset.buy, 'shop'); return; }
  const r = e.target.closest('[data-restore]'); if (r) { iap.check().then(ok => showTip(r, ok ? 'Your purchases are up to date' : 'No answer from the store')); return; }
  if (e.target.closest('[data-fd]') && S.fdNext - Date.now() <= 0) { $('#shop').classList.remove('open'); fakeAd('free_gem', 'Free diamond in', () => { addGems(CFG.gems.freeAd, 'free_ad'); S.fdNext = Date.now() + FD_CD; renderCoins(); save(); renderShop(); $('#shop').classList.add('open'); bump($('#gempill')); }); }
}

/* ===== mega ad ===== */
let adAnim = null;
function scheduleAd() { nextAd = performance.now() + 45000 + Math.random() * 15000; }
function spawnAd() { /* old game: the Mega button flies across in 8 s */
  if (!S.seenItem) { nextAd = Infinity; return; } const ad = $('#ad'), W = $('#app').clientWidth; nextAd = Infinity; ad.style.display = 'block';
  adAnim = ad.animate([{ transform: 'translate(-90px,0)' }, { transform: `translate(${W * .5}px,-50px)`, offset: .5 }, { transform: `translate(${W + 30}px,0)` }], { duration: 8000, easing: 'linear' });
  adAnim.onfinish = () => { ad.style.display = 'none'; adAnim = null; scheduleAd(); };
}
function startMega() { megaEnd = performance.now() + 10000; ['#stage', '#goal', '#app'].forEach(q => $(q).classList.add('mega')); renderGoal(); }
function watchMega() { if (!adAnim) return; adAnim.onfinish = null; adAnim.cancel(); adAnim = null; $('#ad').style.display = 'none'; fakeAd('mega', 'MEGA tap in', () => { startMega(); scheduleAd(); }); }
let showerT = 0;
function shower() { if (document.querySelectorAll('.fly').length > 30) return; const W = $('#app').getBoundingClientRect(), x = W.left + 20 + Math.random() * (W.width - 40), el = document.createElement('div');
  el.className = 'fly'; el.style.fontSize = (18 + Math.random() * 14) + 'px'; el.innerHTML = '<span class="em">' + ['⭐', '💖', '✨', '🌟', '💛'][Math.floor(Math.random() * 5)] + '</span>'; document.body.appendChild(el);
  el.animate([{ transform: `translate(${x}px,-40px) rotate(0)` }, { transform: `translate(${x + (Math.random() - .5) * 80}px,${innerHeight + 40}px) rotate(360deg)` }], { duration: 1400 + Math.random() * 600, easing: 'ease-in' }).onfinish = () => el.remove(); }

/* ===== boss ===== */
function startBoss() {
  collectAll(); closeMerge(); closeColl(); $('#shop').classList.remove('open'); const cfg = BOSS[S.stage], hp = E.bossHp(S);
  B = { st: S.stage, hp, max: hp, time: cfg.time, phase: 'ready', taps: 0, t: [] }; track.bossTry();
  $('#bimg').innerHTML = `<div class="core c1"><div class="cb">${A('kbase_nohook', 'cb')}</div><div class="ck">${A(cfg.cap)}</div></div>`; $('#bname').textContent = cfg.name; $('#bsay').textContent = 'TAP FAST!'; $('#boss').classList.add('show'); renderCore(true); renderBoss();
}
function renderBoss() {
  if (!B) return; const pct = (B.hp / B.max * 100) + '%'; $('#bhpfill').style.width = pct; $('#bhptxt').textContent = 'HP ' + Math.ceil(B.hp) + ' / ' + B.max;
  const t = $('#btimer'); t.textContent = Math.ceil(B.time) + 's'; t.classList.toggle('low', B.phase === 'fight' && B.time <= 5);
}
const orbPool = []; let orbsFlying = 0;
function hitFx(d, nonum) { const im = $('#bimg'); im.classList.remove('hit'); void im.offsetWidth; im.classList.add('hit'); const r = im.getBoundingClientRect(); if (!nonum) floatAt({ x: r.left + r.width * (.3 + Math.random() * .4), y: r.top + r.height * .35 }, '-' + (+d.toFixed(2)), 'bdmg'); }
function shoot(d, nonum) { /* one orb per tap from our key up to the boss; blink + damage number on hit; max 12 in flight */
  if (orbsFlying >= 12) { hitFx(d, nonum); return; }
  const a = center($('#bstage')), b = center($('#bimg')); let o = orbPool.pop(); if (!o) { o = document.createElement('div'); o.className = 'orb'; document.body.appendChild(o); }
  o.style.display = 'block'; orbsFlying++; const jx = (Math.random() - .5) * 50;
  o.animate([{ transform: `translate(${a.x}px,${a.y - 20}px) scale(.8)` }, { transform: `translate(${b.x + jx}px,${b.y}px) scale(1.15)` }], { duration: 240, easing: 'ease-in' }).onfinish = () => { o.style.display = 'none'; orbPool.push(o); orbsFlying--; if (B) hitFx(d, nonum); };
}
function leaveBoss() { if (!B) return; B = null; $('#boss').classList.remove('show'); renderCore(true); renderGoal(); }
function bossTap() {
  if (!B) return; if (B.phase === 'ready') { B.phase = 'fight'; $('#bsay').textContent = ''; }
  if (B.phase !== 'fight') return; B.taps++; track.tap(true); B.t.push(performance.now()); tapTimes.push(performance.now()); const d = bossDmg(); B.hp = Math.max(0, B.hp - d);
  S.taps++; dirty = true; $('#total').textContent = S.taps; $('#btotal').textContent = S.taps; shoot(d);
  renderBoss(); if (B.hp <= 0) bossWin();
}
function bossWin() {
  B.phase = 'won'; const cfg = BOSS[B.st], capId = cfg.cap, st = B.st, was = owned(capId), GEMS_WIN = CFG.gems.bossWin; addGems(GEMS_WIN, 'boss'); S.bossWins++; feedPiggy(CFG.iap.piggyPerBoss);
  track.stageEnd({ stage: st, loop: S.loop || 0, income: S.income, keys: S.items, auto: S.auto, items: S.done.length, win: S.bossWins });
  let line;
  if (!was) { collect(capId); line = `<p><b>${ITEMS[capId].name}</b> added to your Collection</p>`; }
  else if ((S.stars[capId] || 5) < 7) { const n = (S.stars[capId] || 5) + 1; S.stars[capId] = n; reach(capId, n); line = `<div class="stars">${'★'.repeat(n - 4)}</div><p><b>${ITEMS[capId].name}</b> upgraded to ★${n}</p>`; }
  else { addGems(20, 'boss'); line = '<p>Fully upgraded: +20 diamonds</p>'; }
  for (let k = 0; k < CFG.jar.perBoss; k++) { const c = randColor(); addJar(c, 'boss'); line += `<p class="jarline">${A('jar_' + c)} +1 ${PAINT[c].name} paint</p>`; }
  renderCoins(); renderAll(); save();
  dlg(`<h2>Boss defeated!</h2><div class="bigart">${skin(capId)}</div>${line}<p>+${GEMS_WIN} diamonds · ${st >= 2 ? 'Back to the 1-key core' : '2-key core unlocked'}</p><p class="devnote">Coins and upgrades reset. Diamonds, Collection and board items stay.</p>`, [{ t: 'Next stage', cb: () => { nextStage(); } }]);
}
function askQuit(back) { /* confirm first; the fight timer is paused while any dialog is open */
  dlg("<h2>Are you sure?</h2><p>You'll have to tap a while to reach the boss again.</p>", [{ t: 'Quit', cls: 'gray', cb: () => { S.prepTaps = 0; leaveBoss(); renderGoal(); save(); } }, { t: back ? 'Back' : 'Keep fighting', cb: back || (() => {}) }]);
}
function loseDlg() { dlg(`<h2>You lose</h2><p>Watch an ad to retry for free.</p>`, [{ t: 'Quit', cls: 'gray', cb: () => askQuit(loseDlg) }, { t: 'Watch ad', cb: () => fakeAd('boss_retry', 'Free retry in', () => { bossRetry(); }) }]); }
function bossLose() { B.phase = 'lost'; $('#bsay').textContent = 'TIME UP!'; loseDlg(); }
function bossRetry() { if (!B) return; const cfg = BOSS[B.st]; B.hp = B.max; B.time = cfg.time; B.phase = 'ready'; track.bossTry(); B.taps = 0; B.t = []; $('#bsay').textContent = 'TAP FAST!'; renderBoss(); }
function nextStage() {
  B = null; $('#boss').classList.remove('show'); if (S.stage >= 2) { S.stage = 1; S.loop = (S.loop || 0) + 1; } else S.stage = 2;
  addCoins(-S.coins, 'stage_reset'); S.income = S.items = S.auto = 0; S.bar = 0; S.fills = 0; S.stageStart = S.done.length; S.prepOn = false; S.prepTaps = 0;
  S.gateNeed = Math.min(2, poolOf(S.stage).filter(id => !owned(id)).length); S.slots = 4; if (S.eq.base !== 'white' && ITEMS[S.eq.base].core !== coreOf(S.stage)) S.eq.base = 'white';
  refill(); coreSig = ''; renderAll(); renderCore(true); checkGate(); save();
  dlg(S.stage >= 2 ? `<h2>Stage 2</h2><div class="bigart">${A('core2_white')}</div><p>New core: <b>2 keys</b></p><p class="devnote">Tap a key to press it. Use a cap on Key 1 or Key 2 from the Collection.</p>` : `<h2>Loop ${S.loop + 1}</h2><div class="bigart">${A('kbase_nohook')}</div><p>Back to the <b>1-key</b> core</p><p class="devnote">Bars and bosses get a little tougher each loop.</p>`, [{ t: 'Go!' }]);
  if (!S.starterSeen && canBuy('starter')) { S.starterSeen = true; save(); starterDlg('boss_win'); }
}

/* ===== story intro (code-only; DOM + one canvas). Plays once on a fresh start, or from Settings > Internal tests. Never touches S except ftueDone at the end. ===== */
let introOn = false, introVoices = 0, introNb = null;
function introWarm() { try { if (!S.snd) return; const x = sndCtx(); if (x && !introNb) { const n = x.sampleRate | 0; introNb = x.createBuffer(1, n, x.sampleRate); const d = introNb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } } catch (e) {} }
function introBoom(big) { /* synthesized noise + sub thump, max 3 voices */
  try {
    if (!S.snd || introVoices >= 3) return; const x = sndCtx(); if (!x) return; if (x.state === 'suspended') x.resume();
    if (!introNb) { const n = x.sampleRate | 0; introNb = x.createBuffer(1, n, x.sampleRate); const d = introNb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const t = x.currentTime, d = big ? .9 : .5, m = x.createGain(), s = x.createBufferSource(), f = x.createBiquadFilter(), g = x.createGain(), o = x.createOscillator(), og = x.createGain();
    m.gain.value = big ? .8 : .5; m.connect(x.destination);
    s.buffer = introNb; f.type = 'lowpass'; f.frequency.setValueAtTime(2200, t); f.frequency.exponentialRampToValueAtTime(90, t + d);
    g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(.0001, t + d); s.connect(f); f.connect(g); g.connect(m); s.start(t); s.stop(t + d + .02);
    o.type = 'sine'; o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(34, t + d * .8); og.gain.setValueAtTime(.9, t); og.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(og); og.connect(m); o.start(t); o.stop(t + d + .02);
    introVoices++; setTimeout(() => { introVoices = Math.max(0, introVoices - 1); }, d * 1000);
  } catch (e) {}
}
function startIntro() {
  if (introOn) return; introOn = true;
  closeMerge(); closeColl(); $('#shop').classList.remove('open');
  const A_ = n => 'assets/' + n + '.png', tms = [], after = (ms, f) => { const id = setTimeout(f, ms); tms.push(id); return id; }, rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0];
  const NEW = !S.devil; const ov = document.createElement('div'); ov.id = 'intro'; if (NEW) ov.className = 'wh';
  ov.innerHTML = '<div class="iw"><div class="ish"><div class="ibg"></div><div class="ibg2"></div><div class="isc"></div><canvas></canvas><div class="iflash"></div></div><div class="ifade"></div><div class="ihint"></div><button class="iskip" type="button"></button></div>';
  document.body.appendChild(ov);
  const iw = ov.querySelector('.iw'), sh = ov.querySelector('.ish'), ibg2 = ov.querySelector('.ibg2'), isc = ov.querySelector('.isc'), cv = ov.querySelector('canvas'), fl = ov.querySelector('.iflash'), fade = ov.querySelector('.ifade'), hintEl = ov.querySelector('.ihint');
  let cx = null; try { cx = cv.getContext('2d'); } catch (e) {}
  const K = Math.min(window.devicePixelRatio || 1, 1.5); let W = 400, H = 800;
  const resize = () => { const r = iw.getBoundingClientRect(); W = Math.round(r.width) || 400; H = Math.round(r.height) || 800; cv.width = W * K; cv.height = H * K; };
  resize(); addEventListener('resize', resize);
  const kd = e => { if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); } }; addEventListener('keydown', kd, true);
  const hint = (t, lt) => { hintEl.textContent = t || ''; hintEl.classList.toggle('on', !!t); hintEl.classList.toggle('lt', !!lt); };
  const pop = el => { if (!el) return; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); };
  const clk = up => { try { click(up); } catch (e) {} };
  /* ---- particles (one canvas, hard cap 400; soft cap 330 for trails/sparks) ---- */
  const IM = {}; ['fx_rocket', 'fx_burst', 'fx_fireball', 'fx_smoke', 'fx_puff', 'fx_dust', 'fx_kaboom', 'fx_pow', 'fx_bomb'].forEach(n => { const i = new Image(); i.src = 'assets/fx/' + n + '.png'; IM[n] = i; });
  const dec = i => { try { i.decode && i.decode().catch(() => {}); } catch (e) {} }; Object.keys(IM).forEach(k => dec(IM[k])); const KS = new Image(); KS.src = A_('kk_kitty_sad'); dec(KS); const KB = new Image(); KB.src = A_('kk_kitty'); dec(KB); /* pre-decode so the first big sprite draw never stalls the main thread */
  const SM_ = {}, BIGW = { fx_kaboom: 1, fx_pow: 1 };
  const fxi = n => { if (SM_[n]) return SM_[n]; const i = IM[n]; if (!i || !i.complete || !i.naturalWidth) return null; const m = BIGW[n] ? 320 : 128, k = Math.min(1, m / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k)); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); c.naturalWidth = c.width; c.naturalHeight = c.height; return (SM_[n] = c); }; /* each fx PNG is drawn once into a small offscreen canvas (<=128px, words 320px) */
  Object.keys(IM).forEach(k => { const f = () => { try { fxi(k); } catch (e) {} }; if (IM[k].decode) IM[k].decode().then(f, f); else IM[k].onload = f; }); introWarm(); /* null until loaded -> procedural fallback */
  const spr = (g, x, y, w, rot) => { const h = w * g.naturalHeight / g.naturalWidth; cx.save(); cx.translate(x, y); if (rot) cx.rotate(rot); cx.drawImage(g, -w / 2, -h / 2, w, h); cx.restore(); };
  const P = []; let nI = 0; let hudB = 0, maxP = 0, nk = 0, fin = false, ts = 1, shake = 0, buzz = 0, flash = 0, fhold = 0, fdec = 3, raf = 0, last = 0, tick = null, down = null, up = null, btn = null, nw = 0;
  const COLS = ['#ffd24a', '#ff7a3d', '#ff3b4d', '#fff3b0', '#ffb0c8'], DCOL = ['#1d2a5b', '#ff3b4d', '#ffd24a', '#8cec54', '#ffb0c8', '#6fd0ff'], FC = ['#fffbe0', '#ffe27a', '#ff9a2e', '#ff4a1f'], SM = NEW ? ['#aab0c8', '#9aa1bc', '#8e96b4', '#b8bdd2'] : ['#fbfbff', '#eeeef8', '#dcdce8', '#c8c8da'], DU = ['#e3d3b8', '#cdbb9f'], WORDS = ['POW!', 'BOOM!', 'BAM!', 'WHAM!'];
  const add = (p, soft) => { if (P.length >= (soft ? 100 : 120) || (p.n && nI >= 40)) return; if (P.length > maxP) maxP = P.length; if (p.n) nI++; P.push(Object.assign({ l: 0 }, p)); };
  const spark = (x, y, sp, n) => { for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), v = rnd(.3, 1) * sp; add({ k: 's', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 500, m: rnd(.35, .7), c: pick(COLS), z: rnd(2, 4.5) }, true); } };
  const debris = (x, y, n, sp) => { for (let i = 0; i < n; i++) { const a = rnd(-3.1, 0), v = rnd(.4, 1) * sp; add({ k: 'd', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 900, m: rnd(.8, 1.4), c: pick(DCOL), w: rnd(7, 15), h: rnd(5, 10), r: rnd(0, 6), vr: rnd(-9, 9) }, true); } };
  const ring = (x, y, R) => add({ k: 'r', x, y, R, m: .5 });
  const puff = (x, y, vx, vy, z, m, gr, soft, c) => { const n = c && DU.includes(c) ? 'fx_dust' : z >= 18 ? 'fx_smoke' : 'fx_puff'; add({ k: 'o', x, y, vx, vy, z, m, gr, c: c || pick(SM), n: fxi(n) ? n : 0, r: rnd(0, 6.28), vr: rnd(-.8, .8) }, soft); };
  const fire = (x, y, s, z, m) => add({ k: 'f', x, y, vx: rnd(-90, 90) * s, vy: rnd(-90, 90) * s, z: z || rnd(14, 26) * s, m: m || rnd(.35, .6), n: fxi('fx_fireball') ? 'fx_fireball' : 0, r: rnd(0, 6.28), vr: rnd(-1.5, 1.5) });
  const word = (x, y, t, sz, m) => { const img = t === 'POW!' ? 'fx_pow' : t === 'KA-BOOM!' ? 'fx_kaboom' : ''; P.length < 120 && (nw++, P.push({ l: 0, k: 'w', x, y, t, sz, img: img && fxi(img) ? img : '', m: m || .9, r: rnd(-.25, .25), c: Math.random() < .5 ? '#ffe040' : '#ff5a4a' })); };
  const rocket = (x, y, a) => nk < (fin ? 3 : 4) && (nk++, add({ k: 'k', x, y, a: a === undefined ? -1.57 + rnd(-.9, .9) : a, v: rnd(300, 480), ty: pick(['loop', 'zig', 'spi']), d: Math.random() < .5 ? -1 : 1, m: rnd(.9, 1.7), ph: rnd(0, 6.28), e: 0 }));
  const bomb = () => P.length < 110 && P.push({ l: 0, k: 'b', x: rnd(.1, .9) * W, y: -30, vx: rnd(-30, 30), vy: rnd(120, 220), g: 700, ty: rnd(.3, .8) * H, r: rnd(0, 6.28), vr: rnd(-7, 7), z: rnd(34, 46) });
  const boom = (x, y, s) => { /* finale only; light: few sprites per boom */
    const n = Math.min(3, Math.round(2 + s)); for (let i = 0; i < n; i++) fire(x + rnd(-12, 12) * s, y + rnd(-12, 12) * s, s);
    if (fxi('fx_burst')) add({ k: 'f', n: 'fx_burst', pop: 1, x, y, vx: 0, vy: 0, z: 52 * s, m: .45, r: rnd(-.4, .4) }); else fire(x, y, 0, 30 * s, .3); spark(x, y, 320 * s, 6); debris(x, y, 3, 420 * s); ring(x, y, 70 * s);
    puff(x + rnd(-20, 20) * s, y + rnd(-20, 20) * s, rnd(-40, 40), rnd(-70, -15), rnd(22, 36) * s, rnd(1.4, 2.4), 1.1); puff(x, y + 8 * s, rnd(-25, 25), rnd(-25, -8), rnd(26, 38) * s, rnd(1.8, 2.6), .9, false, pick(DU));
    if (fin && s >= 1.2 && nw < 2 && Math.random() < .3) word(Math.max(60, Math.min(W - 60, x)), y - 20 * s, Math.random() < .7 ? 'POW!' : pick(WORDS), 26 + 10 * s);
    flash = Math.max(flash, Math.min(.7, .12 * s)); shake = Math.max(shake, 5 * s); if (fin && s >= 1.2) introBoom(s > 1.6);
  };
  const upd = dt => {
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.l += dt; let dead = p.l >= (p.m || 99);
      if (p.k === 's' || p.k === 'd') { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.k === 'd') p.r += p.vr * dt; }
      else if (p.k === 'b') { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; if (p.y >= p.ty) { dead = true; fin && boom(Math.max(10, Math.min(W - 10, p.x)), p.y, .9); } }
      else if (p.k === 'o' || p.k === 'f') { p.x += p.vx * dt; p.y += p.vy * dt; if (p.vr) p.r += p.vr * dt; if (p.k === 'f') { p.vx *= .93; p.vy *= .93; } }
      else if (p.k === 'k') {
        const t = p.l, tr = p.ty === 'loop' ? (t > .12 ? p.d * 5.5 : 0) : p.ty === 'zig' ? 9 * Math.sin(t * 10 + p.ph) : p.d * (3 + 2.5 * Math.sin(t * 4 + p.ph));
        p.a += (tr + rnd(-1, 1)) * dt; const ca = Math.cos(p.a), sa = Math.sin(p.a); p.x += ca * p.v * dt; p.y += sa * p.v * dt;
        p.e += dt; while (p.e > .05) { p.e -= .05; fin && puff(p.x - ca * 9, p.y - sa * 9, rnd(-14, 14), rnd(-14, 14), rnd(6, 9), rnd(.6, .9), 2.4, true); add({ k: 's', x: p.x - ca * 11, y: p.y - sa * 11, vx: -ca * 120 + rnd(-70, 70), vy: -sa * 120 + rnd(-70, 70), g: 200, m: .3, c: pick(COLS), z: rnd(2, 3.5) }, true); }
        if (p.x < -40 || p.x > W + 40 || p.y < -60 || p.y > H + 40) dead = true; if (!fin && p.y < hudB) dead = true;
        if (dead) { nk--; fin && boom(Math.max(10, Math.min(W - 10, p.x)), Math.max(10, Math.min(H - 10, p.y)), rnd(1, 1.4)); }
      }
      if (dead) { if (p.k === 'w') nw--; if (p.n) nI--; P.splice(i, 1); }
    }
  };
  const draw = () => {
    if (!cx) return; cx.setTransform(K, 0, 0, K, 0, 0); cx.clearRect(0, 0, W, H); cx.lineCap = 'round'; cx.lineJoin = 'round';
    for (let pass = 0; pass < 3; pass++) for (const p of P) {
      if ((p.k === 'o' ? 0 : p.k === 'w' ? 2 : 1) !== pass) continue;
      const q = p.m ? p.l / p.m : 0, a = Math.max(0, 1 - q); cx.globalAlpha = a; const g = p.n ? fxi(p.n) : null;
      if (p.k === 's') { cx.strokeStyle = p.c; cx.lineWidth = p.z; cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(p.x - p.vx * .03, p.y - p.vy * .03); cx.stroke(); }
      else if (p.k === 'd') { cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.fillStyle = p.c; cx.strokeStyle = '#1d2a5b'; cx.lineWidth = 2; cx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); cx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h); cx.restore(); }
      else if (p.k === 'b') { cx.globalAlpha = 1; const bg = fxi('fx_bomb'); if (bg) spr(bg, p.x, p.y, p.z, p.r); else { cx.fillStyle = '#222'; cx.strokeStyle = '#1d2a5b'; cx.lineWidth = 2; cx.beginPath(); cx.arc(p.x, p.y, p.z * .4, 0, 6.283); cx.fill(); cx.stroke(); } }
      else if (p.k === 'o' && g) { cx.globalAlpha = Math.min(1, a * 1.4) * .92; spr(g, p.x, p.y, p.z * 2.3 * (1 + p.l * p.gr), p.r); }
      else if (p.k === 'f' && g) { if (p.pop) { cx.globalAlpha = q < .55 ? 1 : (1 - q) / .45; spr(g, p.x, p.y, p.z * 2 * (q < .2 ? q / .2 * 1.2 : q < .4 ? 1.2 - (q - .2) * 1 : 1), p.r); } else { cx.globalAlpha = Math.min(1, a * 1.6); spr(g, p.x, p.y, p.z * 2.2 * (1 + p.l * 1.6), p.r); } }
      else if (p.k === 'o') { cx.globalAlpha = Math.min(1, a * 1.4) * .92; cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, p.z * (1 + p.l * p.gr), 0, 6.283); cx.fill(); if (p.z > 10) { cx.strokeStyle = 'rgba(29,42,91,.5)'; cx.lineWidth = 2.5; cx.stroke(); } }
      else if (p.k === 'f') { cx.fillStyle = FC[Math.min(3, (q * 4) | 0)]; cx.beginPath(); cx.arc(p.x, p.y, p.z * (1 + p.l * 1.6), 0, 6.283); cx.fill(); if (p.z > 14) { cx.strokeStyle = '#1d2a5b'; cx.lineWidth = 2.5; cx.stroke(); } }
      else if (p.k === 'r') { const R = p.R * (p.l / p.m); cx.strokeStyle = '#fff'; cx.lineWidth = 9 * a; cx.beginPath(); cx.arc(p.x, p.y, R, 0, 6.283); cx.stroke(); cx.strokeStyle = '#ffb040'; cx.lineWidth = 4 * a; cx.beginPath(); cx.arc(p.x, p.y, R * .9, 0, 6.283); cx.stroke(); }
      else if (p.k === 'k' && fxi('fx_rocket')) { cx.globalAlpha = 1; spr(fxi('fx_rocket'), p.x, p.y, fin ? 48 : 30, p.a + Math.PI / 4); }
      else if (p.k === 'k') { cx.globalAlpha = 1; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.a); cx.lineWidth = 2; cx.strokeStyle = '#1d2a5b'; cx.fillStyle = '#ffa300'; cx.beginPath(); cx.moveTo(-8, 0); cx.lineTo(-18 - rnd(0, 6), 0); cx.lineTo(-8, -4); cx.closePath(); cx.moveTo(-8, 0); cx.lineTo(-8, 4); cx.fill(); cx.fillStyle = '#ff3b4d'; cx.beginPath(); cx.ellipse(0, 0, 10, 5, 0, 0, 6.283); cx.fill(); cx.stroke(); cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(6, 0, 3, 0, 6.283); cx.fill(); cx.restore(); }
      else if (p.k === 'w') {
        const u = Math.min(1, q / .2), sc = q < .2 ? Math.max(.01, 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2)) : 1 + (q - .2) * .15; /* overshoot pop */
        cx.globalAlpha = q > .75 ? (1 - q) / .25 : 1; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.scale(sc, sc);
        if (p.img) { const wg = fxi(p.img); if (wg) { const d = Math.min(W * .92, p.sz * (p.img === 'fx_kaboom' ? 4 : 3.4)); cx.drawImage(wg, -d / 2, -d * wg.naturalHeight / wg.naturalWidth / 2, d, d * wg.naturalHeight / wg.naturalWidth); cx.restore(); continue; } }
        cx.font = `700 ${p.sz}px Fredoka,'Baloo 2',system-ui,sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.lineWidth = p.sz * .28; cx.strokeStyle = '#1d2a5b'; cx.strokeText(p.t, 0, 0); cx.fillStyle = p.c; cx.fillText(p.t, 0, 0); cx.restore();
      }
    }
    cx.globalAlpha = 1;
  };
  const loop = t => {
    raf = requestAnimationFrame(loop); const rdt = Math.min(.05, (t - last) / 1000) || 0; last = t;
    if (tick) tick(rdt); upd(rdt * ts); draw();
    const s = shake + buzz; sh.style.transform = s > .2 ? `translate(${rnd(-s, s).toFixed(1)}px,${rnd(-s, s).toFixed(1)}px)` : ''; shake = Math.max(0, shake - rdt * 40 * Math.max(1, shake / 10));
    if (fhold > 0) fhold -= rdt; else flash = Math.max(0, flash - rdt * fdec); fl.style.opacity = flash.toFixed(2);
  };
  raf = requestAnimationFrame(t => { last = t; loop(t); });
  /* ---- end ---- */
  let ended = false;
  const finish = soft => {
    if (ended) return; ended = true; tms.forEach(clearTimeout); cancelAnimationFrame(raf); removeEventListener('resize', resize); removeEventListener('keydown', kd, true);
    ov.remove(); introOn = false; if (!soft) { if (NEW) setDone(); else finishFtue(); }
  };
  const setDone = () => { S.ftueDone = true; S.introSeen = true; S.asm = 3; if (S.reveal < 2) S.reveal = 2; revT = performance.now(); coreSig = ''; renderAll(); renderCore(true); applyReveal(); asmSync(); save(); };
  const endIt = () => { down = up = tick = null; hint(''); fade.style.opacity = 1; after(1000, finish); };
  ov.addEventListener('pointerdown', e => { if (e.target.closest('.iskip')) return; e.preventDefault(); if (down && down() !== false) clk(false); });
  const upH = () => { if (up) up(); }; ov.addEventListener('pointerup', upH); ov.addEventListener('pointercancel', upH); ov.addEventListener('contextmenu', e => e.preventDefault());
  const snb = ov.querySelector('.iskip'), snp = () => { snb.textContent = S.snd ? '\uD83D\uDD0A' : '\uD83D\uDD07'; snb.setAttribute('aria-label', S.snd ? 'Sound off' : 'Sound on'); }; snp(); snb.addEventListener('pointerdown', e => e.stopPropagation()); snb.addEventListener('click', e => { e.stopPropagation(); S.snd = !S.snd; dirty = true; save(); snp(); }); window.__kcIntroFinish = finish; window.__kcP = () => maxP;

  /* ---- 1. once upon a time (background illustration, one line per tap) ---- */
  const L1 = ['Once upon a time...', '...in the Keycap World'];
  const s1 = () => {
    down = up = tick = null;
    isc.innerHTML = `<div class="iwld"><img src="assets/intro_world.jpg" alt="" onerror="this.remove()"></div><div class="itxt t1"></div>`;
    const t = isc.querySelector('.itxt'); let i = 0; const say = () => { t.innerHTML = `<span class="tl">${L1[i]}</span>`; }; say();
    after(900, () => { hint('tap to continue'); down = () => { i++; if (i < L1.length) say(); else { down = null; s1b(); } }; });
  };
  /* ---- 1b. Then one day... (world dims to near black, tap or 2.5s -> red button) ---- */
  const s1b = () => {
    down = up = null; hint(''); const tx = isc.querySelector('.itxt'), wl = isc.querySelector('.iwld'); if (tx) tx.remove(); if (wl) wl.classList.add('dim');
    /* world dims 3.5s -> hold black 2.5s -> text fades in 1.8s -> hold 1.5s -> fades out 1.8s -> hold black 2.5s -> red button; fully automatic, taps ignored */
    after(6000, () => { isc.insertAdjacentHTML('beforeend', '<div class="itxt t1b fd"><span>Then one day...</span></div>'); const e = isc.querySelector('.t1b'); void e.offsetWidth; e.classList.add('on'); after(1800 + 1500, () => e.classList.remove('on')); });
    after(6000 + 1800 + 1500 + 1800 + 2500, s2);
  };
  /* ---- 2. the Red Button arrives ---- */
  const s2 = () => {
    down = up = null; hint(''); const tx = isc.querySelector('.itxt'), wl = isc.querySelector('.iwld'); if (tx) tx.remove(); if (wl) { wl.style.opacity = 0; after(700, () => wl.remove()); }
    ibg2.style.transition = 'opacity .8s'; ibg2.style.background = 'linear-gradient(#5b2a6b,#2a1740)'; ibg2.style.opacity = 1;
    isc.insertAdjacentHTML('beforeend', `<div class="ibtn"><div class="ilyr"><img class="ib" src="${A_('bbase')}" alt=""><div class="icap"><img src="${A_('bcap')}" alt=""></div><img src="${A_('bfront')}" alt=""></div></div>`);
    btn = isc.querySelector('.ibtn');
    const land = () => { const c = ctr(); shake = Math.max(shake, 6); puff(c[0] - 30, c[1] + 70, -50, -10, 14, .7, 1.5, false, pick(DU)); puff(c[0] + 30, c[1] + 70, 50, -10, 14, .7, 1.5, false, pick(DU)); spark(c[0], c[1] + 60, 160, 5); clk(false); after(70, () => clk(true)); };
    after(560, land); after(1660, land);
    after(3200, () => { isc.insertAdjacentHTML('beforeend', '<div class="ibub" style="animation-duration:1.2s;animation-timing-function:cubic-bezier(.2,1.3,.4,1)">I bet you can\'t tap me <b>1000 times.</b></div>'); clk(false); });
    after(4500, () => { hint('tap to continue', true); down = s3; });
  };
  const ctr = () => { const r = btn && btn.getBoundingClientRect(), o = iw.getBoundingClientRect(); return r && r.width ? [r.left + r.width / 2 - o.left, r.top + r.height * .4 - o.top] : [W / 2, H * .55]; };
  /* ---- 3. tap game ---- */
  const MUL = [1, 2, 5, 10], BC = ['#8cec54', '#ffd24a', '#ff9a3d', '#ff3b4d', '#c86bff'];
  const s3 = () => {
    hint('tap the red button!', true); const b = isc.querySelector('.ibub'); if (b) b.remove(); const kg0 = isc.querySelector('.kgat'); if (kg0) kg0.remove();
    isc.insertAdjacentHTML('beforeend', '<div class="ihud"><div class="icnt"><b>0</b><span>/1000</span></div><div class="ibar"><div class="ibf"></div><div class="ibt">0 / 20</div></div></div>');
    if (!NEW) isc.insertAdjacentHTML('beforeend', '<div class="ikrow l0">' + ['kk_kitty', 'kk_puppy', 'kk_banana'].map(n => `<img src="${A_(n)}" alt="">`).join('') + '</div>'); const krow = isc.querySelector('.ikrow'), kl = n => { if (krow) krow.className = 'ikrow l' + n; };
    const hud = isc.querySelector('.ihud'), icn = hud.querySelector('b'), bar = hud.querySelector('.ibar'), bf = bar.querySelector('.ibf'), bt = bar.querySelector('.ibt');
    let cnt = 0, bi = 0, inb = 0, shown = 0, ph = 'tap', fled = false, rph = 0; const ired = document.createElement('div'); ired.style.cssText = 'position:absolute;inset:0;background:#ff1a2e;opacity:0;pointer-events:none'; sh.insertBefore(ired, cv); { const hb = hud.getBoundingClientRect(), o0 = iw.getBoundingClientRect(); hudB = hb.bottom - o0.top + 8; }
    const runAway = () => { /* the 3 keycaps panic, then dash off-screen one by one with dust behind them */
      fled = true; const imgs = [...krow.querySelectorAll('img')], o = iw.getBoundingClientRect(), pan = [];
      imgs.forEach((im, i) => {
        const dr = i === 0 ? -1 : i === 2 ? 1 : (Math.random() < .5 ? -1 : 1), r = im.getBoundingClientRect(), L = r.left - o.left, dist = dr < 0 ? -(L + r.width + 30) : W - L + 30;
        pan[i] = im.animate([{ transform: 'translateY(0) scale(1.1,.85)' }, { transform: 'translateY(-' + (r.height * .45).toFixed(0) + 'px) scale(.88,1.2) rotate(' + (i - 1) * 8 + 'deg)', offset: .45 }, { transform: 'translateY(0) scale(1.1,.85)' }], { duration: 380 + i * 40, iterations: Infinity });
        for (let k = 0; k < 2; k++) { const d = document.createElement('span'); d.textContent = '\uD83D\uDCA7'; d.style.cssText = 'position:absolute;font-size:6cqw;left:' + (im.offsetLeft + im.offsetWidth * (k ? .75 : .1)) + 'px;top:' + im.offsetTop + 'px'; krow.appendChild(d); d.animate([{ transform: 'translate(0,0) scale(.6)', opacity: 1 }, { transform: 'translate(' + (k ? 28 : -28) + 'px,-26px) scale(1)', opacity: 1, offset: .5 }, { transform: 'translate(' + (k ? 40 : -40) + 'px,30px) scale(.9)', opacity: 0 }], { duration: 650, iterations: 3, delay: k * 250 + i * 120 }).onfinish = () => d.remove(); }
        after(900 + i * 650, () => {
          pan[i].cancel(); let go = true; const dur = 1150;
          im.animate([{ transform: 'translateX(0) scale(.8,1.25)' }, { transform: 'translate(' + dist * .125 + 'px,-' + r.height * .35 + 'px) scale(1.2,.8)', offset: .12 }, { transform: 'translate(' + dist * .25 + 'px,0) scale(.8,1.25)', offset: .25 }, { transform: 'translate(' + dist * .375 + 'px,-' + r.height * .35 + 'px) scale(1.2,.8)', offset: .37 }, { transform: 'translate(' + dist * .5 + 'px,0) scale(.8,1.25)', offset: .5 }, { transform: 'translate(' + dist * .75 + 'px,-' + r.height * .3 + 'px) scale(1.15,.85)', offset: .75 }, { transform: 'translateX(' + dist + 'px) scale(.8,1.25)' }], { duration: dur, easing: 'ease-in', fill: 'forwards' });
          const step = () => { if (!go || ended) return; const b = im.getBoundingClientRect(); puff(b.left + b.width / 2 - o.left - dr * 14, b.bottom - o.top - 6, -dr * rnd(15, 40), rnd(-25, -5), rnd(6, 9), rnd(.4, .7), 1.6, true, pick(DU)); after(75, step); };
          step(); after(dur, () => { go = false; im.style.visibility = 'hidden'; });
        });
      });
    };
    const paint = () => { icn.textContent = cnt; bf.style.width = (shown / 20 * 100) + '%'; bt.textContent = shown + ' / 20'; };
    const fx = () => {
      const c = ctr(), x = c[0], y = c[1], rp = () => [rnd(.1, .9) * W, rnd(.12, .75) * H];
      if (bi === 0) { spark(x + rnd(-50, 50), y + rnd(-50, 20), 200, 5); }
      else if (bi === 1) { spark(x + rnd(-60, 60), y + rnd(-60, 20), 260, 8); debris(x + rnd(-40, 40), y - 10, 2, 240); }
      else if (bi === 2) { if (!fled && !NEW) runAway(); spark(x + rnd(-60, 60), y + rnd(-60, 20), 300, 6); if (Math.random() < .5) rocket(x, y); shake = Math.max(shake, 4); }
      else { spark(x + rnd(-70, 70), y + rnd(-70, 20), 340, 7); if (Math.random() < .5) rocket(x, y); shake = Math.max(shake, 6); }
    };
    const chaos = () => { const c = ctr(); if (Math.random() < .5) rocket(c[0], c[1]); else rocket(rnd(.05, .95) * W, H + 10, -1.57 + rnd(-.5, .5)); };
    const auto = from => {
      ph = 'auto'; rph = 0; kl(4); bar.style.setProperty('--bc', BC[4]); hint(''); let at = 0, acc = 0, ck = 0;
      tick = rdt => {
        at += rdt; const p = Math.min(1, at / 3), e = p * p * (3 - 2 * p); cnt = Math.floor(from + (1000 - from) * e); shown = Math.max(1, Math.ceil(e * 20)); paint();
        acc += rdt * (1.5 + 2 * p); while (acc >= 1) { acc--; chaos(); } ck += rdt; if (ck > .08) { ck = 0; clk(false); }
        if (Math.random() < rdt * 6) { const c = ctr(); spark(c[0] + rnd(-60, 60), c[1] + rnd(-60, 20), 260, 4); } shake = Math.max(shake, 2 + 5 * p);
        if (p > .75) { const u = (p - .75) / .25; rph += rdt * (1.5 + 16 * u * u) * 6.283; ired.style.opacity = (.5 * Math.max(0, Math.sin(rph))).toFixed(2); }
        if (p >= 1) { tick = null; ph = 'done'; cnt = 1000; shown = 20; paint(); ired.style.opacity = 0; ts = 1; buzz = 0; down = up = null; after(300, () => { clk(false); s4(); }); }
      };
    };
    down = () => {
      if (ph === 'tap') {
        btn.classList.add('dn'); hint(''); const m = MUL[bi]; cnt += m; inb = Math.min(20, inb + m); shown = inb; paint(); fx();
        if (inb >= 20) {
          ph = 'lock'; bar.classList.add('full'); pop(icn); if (bi >= 2) { shake = Math.max(shake, 6); flash = Math.max(flash, .25); }
          after(280, () => { bar.classList.remove('full'); inb = 0; shown = 0; if (bi < 3) { bi++; kl(bi); bar.style.setProperty('--bc', BC[bi]); ph = 'tap'; } else { ph = 'ready'; after(400, () => auto(cnt)); } paint(); });
        }
      } else return false;
    };
    up = () => { if (btn) btn.classList.remove('dn'); if (ph === 'tap' || ph === 'lock') clk(true); };
  };
  /* ---- 4. BOOOM ---- */
  const s4 = () => {
    tick = null; hint(''); ibg2.style.transition = 'none'; fdec = 3; fin = true; if (NEW) fl.style.background = '#ffb347';
    for (let i = 0; i < 12; i++) after(i * 100, () => { boom(rnd(.08, .92) * W, rnd(.12, .85) * H, rnd(1.7, 2.4)); if (i % 4 === 0) rocket(rnd(.1, .9) * W, H * .9); if (i === 5) word(W / 2, H * .38, 'KA-BOOM!', Math.min(W * .2, 84), 1.4); shake = Math.max(shake, 24); if (i % 3 === 0) flash = Math.max(flash, .5); });
    after(1300, () => { window.__kcMaxP = maxP; });
    after(400, () => { if (btn) btn.style.visibility = 'hidden'; });
    after(1300, () => { flash = 1; fhold = .7; fdec = 2; });
    after(1450, () => { isc.innerHTML = ''; isc.className = 'isc'; for (let i = P.length - 1; i >= 0; i--) if (P[i].k !== 'o') { if (P[i].k === 'w') nw--; if (P[i].n) nI--; P.splice(i, 1); } if (!NEW) { ibg2.style.background = '#000'; ibg2.style.opacity = 1; } });
    after(1500, () => { cv.style.transition = 'opacity 1.6s ease-in'; cv.style.opacity = 0; }); /* the smoke slowly fades out over black */
    after(3200, () => { P.length = 0; nI = 0; nw = 0; cv.style.transition = 'none'; cv.style.opacity = 1; if (NEW) n6(); else s5(); });
  };
  /* ---- 5. sad kitty on black, one line per tap, then the ask ---- */
  const LINES = ['Oh no!', 'The Devil Red Button fooled you!!', 'He tricked you into destroying keycap world!'], ASK = 'Please help us rebuild our happy keycap world!';
  const s5 = () => {
    fdec = 3; let i = 0;
    isc.innerHTML = `<img class="ikit" style="opacity:0;transition:opacity 1.8s ease-in-out" src="${A_('kk_kitty_sad')}" onerror="this.onerror=null;this.src='${A_('kk_kitty')}'" alt=""><div class="itxt t5"></div>`;
    const t = isc.querySelector('.itxt'), say = (x, cb) => { t.innerHTML = `<span style="display:block;opacity:0;transition:opacity 1.3s ease-in-out">${x}</span>`; const e = t.firstChild; void e.offsetWidth; e.style.opacity = 1; if (cb) after(1300, cb); };
    const gone = cb => { const e = t.firstChild; if (e) e.style.opacity = 0; after(1300, cb); };
    const kit = isc.querySelector('.ikit'); after(50, () => { kit.style.opacity = 1; });
    const next = () => { down = () => { down = null; gone(() => { i++; if (i < LINES.length) say(LINES[i], next); else s6(say, gone); }); return false; }; };
    after(1900, () => { say(LINES[0], next); clk(true); hint('tap to continue', true); });
  };
  /* ---- 6. the ask, then black ---- */
  const s6 = (say, gone) => {
    hint(''); say(ASK, () => { down = () => { down = null; gone(endIt); return false; }; }); after(6500, () => { if (!ended) { down = null; gone(endIt); } });
  };

  /* ---- NEW intro "The Button" (white screen). n1 keycaps, n2 the Button arrives, n3 laugh, n4 bubble -> s3 tap game -> s4 finale -> n6 orange key -> handoff ---- */
  const lineSeq = (el, lines, done) => { let i = 0; const show = () => { el.innerHTML = `<span style="display:block;opacity:0;transition:opacity 1.5s ease-in-out">${lines[i]}</span>`; const e = el.firstChild; void e.offsetWidth; e.style.opacity = 1; after(1500, () => { hint('tap to continue'); down = () => { down = null; hint(''); e.style.opacity = 0; after(1300, () => { i++; if (i < lines.length) show(); else done(); }); return false; }; }); }; show(); };
  const n1 = () => {
    down = up = tick = null;
    isc.innerHTML = `<div class="kgat">${['kk_kitty', 'kk_puppy', 'kk_banana'].map(n => `<img src="${A_(n)}" alt="">`).join('')}</div><div class="itxt tn"></div>`;
    lineSeq(isc.querySelector('.itxt'), ['In the world of keycaps...', '...there lived a legend.'], () => { const kg = isc.querySelector('.kgat'); kg.style.opacity = 0; after(1400, () => { kg.remove(); n2(); }); });
  };
  const n2 = () => { /* button art; its cap drops behind a mask: .bmask in platform.css */
    isc.insertAdjacentHTML('beforeend', `<div class="ibtn"><div class="ilyr"><img class="ib" src="art/btn_base.png" alt=""><div class="bmask"><img src="art/btn_cap.png" alt=""></div></div></div>`);
    btn = isc.querySelector('.ibtn');
    const land = () => { const c = ctr(); shake = Math.max(shake, 6); puff(c[0] - 30, c[1] + 70, -50, -10, 14, .7, 1.5, false, pick(DU)); puff(c[0] + 30, c[1] + 70, 50, -10, 14, .7, 1.5, false, pick(DU)); spark(c[0], c[1] + 60, 160, 5); clk(false); after(70, () => clk(true)); };
    after(560, land); after(1660, land);
    after(2400, () => lineSeq(isc.querySelector('.itxt'), ['All hail THE BUTTON!'], n3));
  };
  const n3 = () => {
    btn.classList.add('laugh'); const li = setInterval(() => { shake = Math.max(shake, 3); clk(false); }, 180); tms.push(li);
    lineSeq(isc.querySelector('.itxt'), ['Hahahahaha!'], () => { clearInterval(li); btn.classList.remove('laugh'); n4(); });
  };
  const n4 = () => {
    isc.insertAdjacentHTML('beforeend', '<div class="ibub" style="animation-duration:1.2s;animation-timing-function:cubic-bezier(.2,1.3,.4,1)">Bet you can\'t tap me <b>1,000 times!</b></div>'); clk(false);
    after(1500, () => { hint('tap to start'); down = () => { hint(''); down = null; s3(); return false; }; });
  };
  const keyHTML = cap => { const sv = [S.stage, S.asm]; S.stage = 1; S.asm = cap ? 2 : 0; try { return coreHTML(); } finally { S.stage = sv[0]; S.asm = sv[1]; } };
  const n6 = () => { /* the player's orange key assembles exactly where the game's #stage key sits */
    fdec = 3; const r = $('#stage').getBoundingClientRect(), o = iw.getBoundingClientRect();
    isc.innerHTML = `<div class="stage nst" style="position:absolute;left:${r.left - o.left}px;top:${r.top - o.top}px;width:${r.width}px;height:${r.height}px;pointer-events:none;cursor:default"><div class="obj">${keyHTML(false)}</div></div><div class="itxt tn" style="top:${Math.min(.7 * H, r.bottom - o.top + .05 * H)}px"></div>`;
    const nst = isc.querySelector('.nst'), obj = nst.querySelector('.obj'), cb = obj.querySelector('.cb'); if (cb) cb.classList.add('adrop');
    const kc = () => { const c = [r.left - o.left + r.width / 2, r.top - o.top + r.height * .6]; shake = Math.max(shake, 5); puff(c[0] - 30, c[1] + 40, -50, -10, 12, .7, 1.5, false, pick(DU)); puff(c[0] + 30, c[1] + 40, 50, -10, 12, .7, 1.5, false, pick(DU)); clk(false); after(70, () => clk(true)); };
    after(560, kc);
    after(1100, () => { nst.insertAdjacentHTML('beforeend', '<div class="asmh">tap!</div>'); down = () => { down = null; const h = nst.querySelector('.asmh'); if (h) h.remove(); obj.innerHTML = keyHTML(true); const ck = obj.querySelector('.ck'); if (ck) ck.classList.add('adrop'); after(560, kc);
      after(1700, () => lineSeq(isc.querySelector('.itxt'), ['Hey there, tiny keycap!', 'Your tap-tap journey starts now: collect every keycap...', '...and challenge THE BUTTON!', 'Good luuuuuck!!!'], endNew)); return false; }; });
  };
  const endNew = () => { down = up = null; hint(''); setDone(); ov.style.transition = 'opacity 2s ease-out'; ov.style.pointerEvents = 'none'; void ov.offsetWidth; ov.style.opacity = 0; after(2100, () => finish(true)); };
  NEW ? n1() : s1();
}
function finishFtue() { S.ftueDone = true; S.introSeen = true; coreSig = ''; renderAll(); renderCore(true); asmStart(); save(); }

/* ===== settings + cheats ===== */
function openSettings() {
  dlg(`<h2>Settings</h2><p>My Tiny Keycap</p><label class="devopt"><input type="checkbox" id="sndchk"${S.snd ? ' checked' : ''}> Sound</label>`,
    [{ t: 'Close', cls: 'gray' }, { t: 'Reset', cls: 'red', cb: () => dlg('<h2>Reset?</h2><p>All progress will be erased.</p>', [{ t: 'Close', cls: 'gray' }, { t: 'Yes, reset', cls: 'red', cb: resetAll }]) }],
    { after() { const c = $('#sndchk'); if (c) c.onchange = () => { S.snd = c.checked; dirty = true; }; const t = $('#testsbtn'); if (t) t.onclick = () => { $('#dlg').classList.remove('show'); dlgOpen = false; dlgQ = []; openTests(); }; } });
}
function resetAll() { LS.del(KEY); const keep = { x2: S.x2, snd: S.snd, ad3: S.ad3, hold: S.hold, devil: S.devil }; S = Object.assign(defState(), keep); renderLoot(); B = null; $('#boss').classList.remove('show'); closeMerge(); closeColl(); megaEnd = 0; ['#stage', '#goal', '#app'].forEach(q => $(q).classList.remove('mega')); if (adAnim) { adAnim.onfinish = null; adAnim.cancel(); adAnim = null; $('#ad').style.display = 'none'; } nextAd = Infinity; coreSig = ''; refill(); renderAll(); renderCore(true); save(); startIntro(); }
function finishChains() { S.active.filter(c => !owned(c)).forEach(c => completeChain(c)); }
function fillBoard() { const cs = S.active.length ? S.active : S.done; if (!cs.length) return; for (let n = 0; n < CELLS; n++) { const c = cs[n % cs.length], t = 1 + Math.floor(Math.random() * 4); if (!placeItem({ c, t })) break; } }
function skipToBoss() {
  if (!owned('led_aura')) collect('led_aura'); if (!owned('cap_kitty')) collect('cap_kitty');
  while (!gateMet()) { const p = Object.values(ITEMS).filter(x => x.drop && !owned(x.id) && (x.cat !== 'base' || x.core === coreOf(S.stage))); if (!p.length) break; collect(p[0].id); }
  checkGate(); S.prepTaps = prepMax(); startBoss();
}
const CHEATS = [['ch_coins', '+1M coins', () => { S.coins += 1e6; }], ['ch_gems', '+100 diamonds', () => { S.gems += 100; }],
  ['ch_ups', 'Max all upgrades', () => { S.income = S.items = S.auto = MAXLV; }], ['ch_fill', 'Fill merge board', fillBoard],
  ['ch_chains', 'Finish current chains', finishChains], ['ch_boss', 'Skip to boss', skipToBoss]];
function openTests() {
  dlg(`<h2>Internal tests</h2><div class="cheats">${CHEATS.map(([id, t]) => `<button class="buy gray" id="${id}">${t}</button>`).join('')}</div><button class="buy gray" id="ftuebtn" style="margin-top:8px;height:40px">Replay story intro</button><label class="devopt"><input type="checkbox" id="devilchk"${S.devil ? ' checked' : ''}> Intro: Red Devil</label><label class="devopt"><input type="checkbox" id="ad3chk"${S.ad3 ? ' checked' : ''}> Ads last 3s</label><label class="devopt"><input type="checkbox" id="holdchk"${S.hold ? ' checked' : ''}> Hold to auto click</label><p class="devnote">Hold the core: 10 taps/s, then 20, 50 and 100 after 5s. Hold Space for 12 taps/s anywhere. Both count as manual taps (also in boss fights).</p>`,
    [{ t: 'Back', cls: 'gray', cb: openSettings }],
    { after() { CHEATS.forEach(([id, , fn]) => { const b = $('#' + id); if (b) b.onclick = () => { $('#dlg').classList.remove('show'); dlgOpen = false; dlgQ = []; fn(); renderAll(); if ($('#merge').classList.contains('open')) renderMerge(); dirty = true; if (!dlgOpen) nextDlg(); }; });
      const fb = $('#ftuebtn'); if (fb) fb.onclick = () => { $('#dlg').classList.remove('show'); dlgOpen = false; dlgQ = []; startIntro(); }; const dv = $('#devilchk'); if (dv) dv.onchange = () => { S.devil = dv.checked; dirty = true; save(); }; const a = $('#ad3chk'); if (a) a.onchange = () => { S.ad3 = a.checked; dirty = true; }; const h = $('#holdchk'); if (h) h.onchange = () => { S.hold = h.checked; dirty = true; }; } });
}

/* ===== input ===== */
function stageDown(e, st) { if (e.button > 0 || swapLock) return; e.preventDefault(); if (S.asm < 2) { asmTap(); return; } pressed = true; holdSince = performance.now(); click(false); pressFx(st, nearestKey(e, st)); tap(true); if (S.hold && !window.TMAds) { /* no cheats in the app */ holdOn = true; holdT0 = performance.now(); holdAcc = 0; holdSt = st; } }
let holdSt = null;
let pressed = false;
const CHEAT_HINT_HOLD_MS = 3000; let holdSince = 0, spaceSince = 0, hintGone = false;
function hintCheck(t) { if (hintGone) return; const a = Math.min(holdSince || Infinity, spaceSince || Infinity); if (a !== Infinity && t - a >= CHEAT_HINT_HOLD_MS) { hintGone = true; const h = $('#hint'); if (h) h.classList.add('gone'); } }
function stageUp() { holdOn = false; holdSince = 0; if (pressed) { pressed = false; click(true); } }
function holdRate(ms) { return ms < 300 ? 0 : ms < 2000 ? 10 : ms < 3500 ? 20 : ms < 5000 ? 50 : 100; }

/* ===== loop ===== */
function frame(t) {
  hintCheck(t);
  const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t; if (fx.count) { if (panelOpen()) fx.clear(); else fx.frame(dt); }
  const mega = megaEnd > t; if (!mega && $('#app').classList.contains('mega')) { ['#stage', '#goal', '#app'].forEach(q => $(q).classList.remove('mega')); renderGoal(); }
  if (!dlgOpen && !adOpen) {
    if (B) {
      if (B.phase === 'fight') { B.time -= dt; if (B.time <= 0) { B.time = 0; renderBoss(); bossLose(); } else renderBoss(); }
    } else { const rate = mega ? 15 : autoRate(); if (rate > 0) { autoAcc += dt * rate; let n = 0; while (autoAcc >= 1 && n < 6) { autoAcc -= 1; tap(false); n++; } if (n) pressFx($('#stage')); if (autoAcc > 6) autoAcc = 0; } }
    if (holdOn && S.hold) { const r = holdRate(t - holdT0); if (r) { holdAcc += dt * r; let n = 0; while (holdAcc >= 1 && n < 30) { holdAcc -= 1; tap(true); n++; } if (n && holdSt) pressFx(holdSt); } }
    if (mega) { renderGoal(); showerT -= dt; if (showerT <= 0) { showerT = 0.12; shower(); } }
  }
  if (t - lastUi > 250) {
    lastUi = t; trialTick(); while (tapTimes.length && t - tapTimes[0] > 1000) tapTimes.shift(); /* rolling 1 s window of every tap that fills the bar (manual, auto, Mega) */
    const tp = tapTimes.length + ' taps/sec'; $('#tps').textContent = tp; $('#btps').textContent = tp;
    if ($('#shop').classList.contains('open')) shopTick();
    if (t >= nextAd && S.seenItem && !B && !mega && !dlgOpen && !adOpen && !$('#merge').classList.contains('open')) spawnAd();
    { const now = Date.now(); S.loot.filter(o => o.k === 'c' && o.exp && o.exp < now).forEach(o => collectLoot(o.id)); }
    if (dirty) save();
    if (!$('#merge').classList.contains('open') && (S.newItems || S.queue.length || hasPair())) renderBag();
  }
  requestAnimationFrame(frame);
}

/* ===== welcome back ===== */
function welcomeBack() {
  const away = (Date.now() - (S.seenAt || Date.now())) / 1000; if (away < 60) return;
  const taps = Math.min(away, 8 * 3600) * Math.max(0.1, autoRate()) * tapMul() * 0.5, bars = taps / barMax(), coins = bars * barReward(); if (coins < 0.01) return;
  dlg(`<h2>Welcome back!</h2><div class="bigart">${A('coin')}</div><p>Away ${Math.round(away / 60)} min · +<b>${fmt(coins)}</b> coins</p>`, [{ t: 'Claim', cls: 'gray', cb: () => { addCoins(coins, 'offline'); renderCoins(); renderCards(); save(); } }].concat(S.seenItem ? [{ t: 'x2 (ad)', cls: 'blue', cb: () => fakeAd('offline_x2', 'Double reward in', () => { addCoins(coins * 2, 'offline'); renderCoins(); renderCards(); save(); }) }] : [])); S.seenAt = Date.now();
}

/* ===== boot ===== */
function boot() {
  const o = load(); S = Object.assign(defState(), o || {}); if (o && o.asm === undefined) S.asm = 3; /* existing save: no assembly beat */ if (o && !S.ftueDone && (o.taps > 0 || o.coins > 0 || (o.done && o.done.length) || o.seenItem || o.stage > 1 || o.loop > 0 || (o.queue && o.queue.length))) S.ftueDone = true; /* existing progress: no FTUE */ if (o && o.reveal === undefined) S.reveal = (o.ftueDone || S.ftueDone || o.taps > 0 || o.coins > 0 || o.income > 0 || (o.unl && o.unl.items) || o.stage > 1 || o.loop > 0 || (o.done && o.done.length) || o.seenItem) ? 2 : 0; S.coll = Object.assign(defState().coll, S.coll); S.eq = Object.assign(defState().eq, S.eq); if (Array.isArray(S.board) && S.board.length === 54) S.board = S.board.concat(Array(6).fill(null)); if (!Array.isArray(S.board) || S.board.length !== CELLS) S.board = Array(CELLS).fill(null);
  if (S.stage >= 3) { S.loop = Math.floor((S.stage - 1) / 2); S.stage = (S.stage - 1) % 2 + 1; } S.loop = S.loop || 0;
  for (let i = openCells(); i < CELLS; i++) if (S.board[i]) { S.queue.push(S.board[i]); S.board[i] = null; } /* pieces under a locked row wait for a free cell */
  S.unl = Object.assign({ items: false, auto: false }, S.unl || {}); if (!S.fix26) { S.fix26 = true; for (const t of [6, 7]) Object.keys(ITEMS).forEach(c => { const idx = []; S.board.forEach((v, i) => { if (v && v.c === c && v.t === t) idx.push(i); }); if (idx.length === 1 && (S.stars[c] || 5) === t) S.board[idx[0]] = null; }); } /* old saves: a lone stuck first-unlock ★6/★7 leaves the board; duplicates are kept */ if (S.first || S.done.length || S.board.some(Boolean) || (S.queue && S.queue.length) || S.stage > 1 || S.loop > 0) { S.seenItem = S.firstDrop = S.firstGift = true; } syncUnl();
  fillIcons();
  $('#stage').addEventListener('pointerdown', e => stageDown(e, $('#stage'))); $('#bstage').addEventListener('pointerdown', e => stageDown(e, $('#bstage'))); $('#bstagewrap').addEventListener('pointerdown', e => { if (!e.target.closest('#bstage')) stageDown(e, $('#bstage')); });
  addEventListener('pointerup', stageUp); addEventListener('pointercancel', stageUp); ['#stage', '#bstage'].forEach(q => $(q).addEventListener('pointerleave', e => { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) stageUp(); })); /* overlays (coins) that cover the pointer do not count as leaving */
  $('#cards').addEventListener('click', e => { const b = e.target.closest('[data-up]'); if (!b) return; const k = b.dataset.up; if (!unlocked(k)) { showTip(b, HINT[k]); return; } if (S[k] >= MAXLV) return; if (S.coins >= cost(k)) buyUp(k); else if (S.seenItem) topUp(k); else showTip(b, `Need ${fmt(Math.max(0.01, cost(k) - S.coins))} more coins`); });
  $('#goal').onclick = () => { if (prepFull() && !B) startBoss(); };
  $('#bclose').onclick = () => { if (B && B.phase !== 'won' && !dlgOpen) askQuit(); };
  $('#bag').onclick = () => S.seenItem ? openMerge() : showTip($('#bag'), 'Unlocks with your first item'); $('#mclose').onclick = closeMerge; $('#collbtn').onclick = openColl; $('#cclose').onclick = closeColl;
  $('#gear').onclick = openSettings; $('#gempill').onclick = openShop; $('#sclose').onclick = () => $('#shop').classList.remove('open');
  $('#shopin').addEventListener('click', shopClick); $('#collin').addEventListener('click', e => { const w = e.target.closest('[data-base="white"]'); if (w) { swapEquip('white'); return; } collClick(e); });
  $('#board').addEventListener('click', e => { if (e.target.closest('.lrow.next')) openRow(); }); $('#board').addEventListener('pointerdown', boardDown); addEventListener('pointermove', boardMove); addEventListener('pointerup', boardUp); addEventListener('pointercancel', () => { if (drag) { if (drag.ghost) drag.ghost.remove(); drag = null; renderMerge(); } });
  $('#ad').onclick = watchMega; $('#trybtn').onclick = openTrial; fx = new TapFx($('#fx')); renderRage(); S.x2 = iap.has('x2'); iapStart();
  const free = () => !B && !dlgOpen && !adOpen && !$('#merge').classList.contains('open') && !$('#coll').classList.contains('open') && !$('#shop').classList.contains('open');
  $('#app').addEventListener('pointerdown', e => { if (!free()) return; sweeping = true; sweepAt(e.clientX, e.clientY); });
  addEventListener('pointermove', e => { if (sweeping) sweepAt(e.clientX, e.clientY); }); addEventListener('pointerup', () => { sweeping = false; }); addEventListener('pointercancel', () => { sweeping = false; });
  addEventListener('keydown', e => { if (e.code !== 'Space' || e.repeat) return; if (e.target && /INPUT|BUTTON/.test(e.target.tagName)) e.target.blur(); e.preventDefault(); if (dlgOpen || adOpen || $('#merge').classList.contains('open') || $('#coll').classList.contains('open') || $('#shop').classList.contains('open')) return; clearInterval(spaceTimer); const st = B ? $('#bstage') : $('#stage'); const go = () => { if (swapLock) return; click(false); pressFx(st); tap(true); }; go(); spaceSince = performance.now(); spaceTimer = setInterval(go, 83); });
  addEventListener('keyup', e => { if (e.code === 'Space') { clearInterval(spaceTimer); spaceSince = 0; } }); addEventListener('blur', () => { clearInterval(spaceTimer); spaceSince = 0; holdOn = false; holdSince = 0; });
  addEventListener('pagehide', () => { save(); track.hide(); }); addEventListener('pageshow', () => track.show());
  document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); track.hide(); } else { track.show(); welcomeBack(); iapCheck(); } }); /* not fired for a full-screen ad: main.ts */
  if (!Array.isArray(S.loot)) S.loot = []; refill(); renderAll(); renderCore(true); renderLoot(); if (S.seenItem) scheduleAd(); else nextAd = Infinity; if (S.ftueDone && S.asm < 2) asmStart();
  window.__kc = { startIntro, artSrc: id => { const d = document.createElement('div'); d.innerHTML = A(id); return d.firstChild.getAttribute('src'); }, capScale, coreStack2HTML: (b, c1, c2) => `<div class="core c2"><div class="cb">${A(b, 'cb')}</div><div class="ck k0">${capImg(c1)}</div><div class="ck k1">${capImg(c2)}</div></div>`, coreStackHTML: (b, c) => `<div class="core c1"><div class="cb">${A(b, 'cb')}</div><div class="ck">${capImg(c)}</div></div>`, tileImg: (c, t) => A(tileArt({ c, t })), chains: () => Object.keys(ITEMS).filter(k => ITEMS[k].drop), renderCore, renderAll, renderGoal, swapEquip, prepMax, prepFull, spawnAd, startMega, syncUnl, renderCards, collectAll, dropOn, tapCell, renderMerge, boom, openShop, buyPack, starterDlg, feedPiggy, iap: () => iap, openTrial, trialTick, fx: () => fx, get S() { return S; }, get B() { return B; }, tap, collect, completeChain, openMerge, startBoss, skipToBoss, finishChains, NEWART, fill };
  if (!S.ftueDone || !S.introSeen) startIntro(); else welcomeBack(); /* story intro plays once per device, existing saves too */
  save(); requestAnimationFrame(t => { lastT = t; frame(t); });
}
boot();
})();
