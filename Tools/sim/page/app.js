import { DEFAULTS, withOverrides } from "./config.js";
import { average } from "./sim.js";

const $ = (q) => document.querySelector(q), n1 = (v) => (v >= 1000 ? Math.round(v).toLocaleString("vi-VN") : v.toLocaleString("vi-VN", { maximumFractionDigits: v < 1 ? 2 : v < 10 ? 1 : 0 }));
const PRESETS = [["Chơi ít", { minutes: 10, tps: 3, visits: 2, sra: 1 }], ["Chơi vừa", { minutes: 20, tps: 4, visits: 3, sra: 3 }], ["Chơi nhiều", { minutes: 40, tps: 5, visits: 4, sra: 8 }]];
const PF = [["minutes", "Phút chơi mỗi ngày", 5, 90, 5], ["tps", "Tap mỗi giây", 1, 10, 0.5], ["visits", "Số lần mở game mỗi ngày", 1, 8, 1], ["sra", "SRA tối đa mỗi ngày", 0, 20, 1]];
// The numbers of the game that can be tried: [group, field, label, note, min, max, step]
const CF = [
  ["sra", "minutes", "Một SRA bằng mấy phút chơi", "Quyết định số coin của SRA và của 1 kim cương", 0.5, 10, 0.5],
  ["gems", "bossWin", "Kim cương khi thắng boss", "", 0, 40, 1],
  ["gems", "freeAd", "Kim cương mỗi SRA miễn phí", "", 0, 10, 1],
  ["board", "rowGems", "Giá từng hàng ô khoá (kim cương)", "Cách nhau bằng dấu phẩy, đủ 6 hàng"],
  ["gift", "pityAfter", "Sau mấy quà random thì ra món cần (X)", "", 0, 20, 1],
  ["gift", "pityChance", "Tỉ lệ ra món cần khi đủ X (Y)", "1 = 100%", 0, 1, 0.05],
  ["boss", "perkDmg", "Thưởng Collection cộng vào sát thương boss", "0 = như game hiện tại, 1 = cộng hết", 0, 1, 0.25],
  ["jar", "giftChance", "Tỉ lệ quà ra lọ màu", "", 0, 1, 0.05],
];
const CH = [
  ["items", "Món trong Collection", (r) => r.total], ["bosses", "Boss đã thắng"], ["cells", "Ô bàn đã mở", () => 60], ["gems", "Kim cương còn giữ"],
  ["coins", "Coin trong ngày"], ["income", "Cấp Income cao nhất", () => 30], ["wait", "Chờ lâu nhất (phút)"], ["bossFails", "Boss thua trong ngày"],
];

let st = { pl: { ...PRESETS[1][1] }, cfg: {}, day: 0 };
let cur, base, baseKey = "";
const KEY = "mtk-sim";
const cfgOf = (o) => withOverrides(JSON.stringify(o));

/** smooth: a normal day. slow: a lost fight or a wait over 2.5 minutes. stuck: fights lost and none won, or a wait over 5 minutes. */
const wins = (r, i) => r.days[i].bosses - (i ? r.days[i - 1].bosses : 0);
function state(r, i) {
  const d = r.days[i], w = wins(r, i);
  if ((d.bossFails >= 1 && w < 0.2) || d.wait > 5) return "stuck";
  return d.bossFails >= 0.5 || d.wait > 2.5 ? "slow" : "ok";
}
function finding(r) {
  const i = r.days.findIndex((_, k) => state(r, k) === "stuck");
  if (i < 0) return r.collDay ? `Không ngày nào kẹt, Collection đủ vào ngày ${r.collDay}` : "14 ngày không kẹt và vẫn còn món để sưu tập";
  const d = r.days[i], boss = d.bossFails >= 1 && wins(r, i) < 0.2;
  return boss ? `Từ ngày ${i + 1} người chơi kẹt ở boss thứ ${Math.floor(d.bosses + 0.5) + 1}` : `Ngày ${i + 1} phải chờ ${n1(d.wait)} phút mới mua được nâng cấp`;
}

function compute() {
  const pl = { days: 14, ...st.pl }, k = JSON.stringify(pl), runs = 14;
  if (k !== baseKey) { base = average(DEFAULTS, pl, runs); baseKey = k; }
  cur = Object.keys(st.cfg).length ? average(cfgOf(st.cfg), pl, runs) : base;
  const firstStuck = cur.days.findIndex((_, i) => state(cur, i) === "stuck");
  if (!st.picked) st.day = firstStuck < 0 ? 13 : firstStuck;
  draw();
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* not kept */ }
}

const WORD = { ok: "trơn", slow: "chậm", stuck: "kẹt" };
function draw() {
  $("#find").textContent = finding(cur);
  $("#keys").innerHTML = cur.days.map((d, i) => { const s = state(cur, i); return `<button type="button" class="key ${s}" data-d="${i}" aria-pressed="${i === st.day}" aria-label="Ngày ${i + 1}, ${WORD[s]}"><b>${i + 1}</b><span>${WORD[s]}</span></button>`; }).join("");
  const d = cur.days[st.day], avg = cur.days.reduce((a, x) => a + x.sra, 0) / cur.days.length;
  $("#figs").innerHTML = [[n1(d.bosses), `boss đã thắng tới ngày ${st.day + 1}`], [`${n1(Math.floor(d.items + 0.01))}/${cur.total}`, "món trong Collection"], [`${Math.round(d.cells)}/60`, "ô bàn đã mở"],
    [cur.boardDay ? `ngày ${cur.boardDay}` : "chưa", "mở hết bàn trong 14 ngày"], [cur.collDay ? `ngày ${cur.collDay}` : "chưa", "đủ Collection trong 14 ngày"], [n1(avg), "SRA dùng mỗi ngày, trung bình"]]
    .map(([v, t]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join("");
  CH.forEach(chart);
  const cols = [["Ngày", (_, i) => i + 1], ["Boss", (d) => n1(d.bosses)], ["Boss thua", (d) => n1(d.bossFails)], ["Món", (d) => n1(d.items)], ["Income", (d) => n1(d.income)], ["Coin", (d) => n1(d.coins)], ["Nâng cấp", (d) => n1(d.upgrades)],
    ["Kim cương kiếm", (d) => n1(d.gemsEarned)], ["Kim cương giữ", (d) => n1(d.gems)], ["Ô bàn", (d) => n1(d.cells)], ["Bàn đầy", (d) => n1(d.full)], ["SRA", (d) => n1(d.sra)], ["Lọ màu", (d) => n1(d.jars)], ["Chờ (phút)", (d) => n1(d.wait)]];
  $("#table").innerHTML = `<thead><tr>${cols.map((c) => `<th scope="col">${c[0]}</th>`).join("")}</tr></thead><tbody>${cur.days.map((d, i) => `<tr${i === st.day ? ' class="on"' : ""}>${cols.map((c) => `<td>${c[1](d, i)}</td>`).join("")}</tr>`).join("")}</tbody>`;
  $("#json").textContent = JSON.stringify(st.cfg);
  document.querySelectorAll("#presets button").forEach((b, i) => b.setAttribute("aria-pressed", String(PF.every(([k]) => PRESETS[i][1][k] === st.pl[k]))));
}

const L = 40, R = 14, T = 12, B = 24, H = 130;
function nice(m) { const p = 10 ** Math.floor(Math.log10(m || 1)), u = [1, 2, 3, 4, 5, 6, 8, 10].find((x) => x * p >= m); return u * p; }
function chart([k, name, cap], c) {
  const f = $("#charts").children[c], svg = f.querySelector("svg"), W = svg.clientWidth || 280;
  const v = cur.days.map((d) => d[k]), b = base.days.map((d) => d[k]), top = cap ? cap(cur) : nice(Math.max(1, ...v, ...b));
  const x = (i) => L + (W - L - R) * i / 13, y = (n) => T + (H - T - B) * (1 - n / top), path = (a) => a.map((n, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join("");
  f.querySelector("figcaption span").textContent = `ngày ${st.day + 1}: ${n1(v[st.day])}`;
  svg.innerHTML = [0, top / 2, top].map((n) => `<line x1="${L}" x2="${W - R}" y1="${y(n)}" y2="${y(n)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(n) + 4}" text-anchor="end">${n >= 1000 ? n / 1000 + "k" : n1(n)}</text>`).join("")
    + [0, 6, 13].map((i) => `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${i + 1}</text>`).join("")
    + `<line x1="${x(st.day)}" x2="${x(st.day)}" y1="${T}" y2="${H - B}" stroke="var(--soft)"/>`
    + (cur === base ? "" : `<path d="${path(b)}" fill="none" stroke="var(--soft)" stroke-width="2" stroke-dasharray="5 5"/>`)
    + `<path d="${path(v)}" fill="none" stroke="var(--s1)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(st.day)}" cy="${y(v[st.day])}" r="5" fill="var(--s1)" stroke="var(--bg)" stroke-width="2"/>`;
}

$("#charts").innerHTML = CH.map(([, n]) => `<figure><figcaption>${n}<span></span></figcaption><svg role="img" aria-label="${n} theo ngày"></svg></figure>`).join("");
$("#presets").innerHTML = PRESETS.map(([n], i) => `<button type="button" class="p" data-i="${i}">${n}</button>`).join("");
$("#pf").innerHTML = PF.map(([k, n, a, b, s]) => `<label for="p-${k}">${n}<output></output><input type="range" id="p-${k}" min="${a}" max="${b}" step="${s}"></label>`).join("");
$("#cf").innerHTML = CF.map(([g, k, n, note, a, b, s]) => `<label for="c-${g}-${k}">${n}<output></output>${a === undefined ? `<input type="text" inputmode="numeric" id="c-${g}-${k}">` : `<input type="range" id="c-${g}-${k}" min="${a}" max="${b}" step="${s}">`}${note ? `<small>${note}</small>` : ""}</label>`).join("");

const out = (el, v) => { el.closest("label").querySelector("output").textContent = v; };
function fill() {
  for (const [k] of PF) { const e = $(`#p-${k}`); e.value = st.pl[k]; out(e, n1(st.pl[k])); }
  const c = cfgOf(st.cfg);
  for (const [g, k] of CF) { const e = $(`#c-${g}-${k}`), v = c[g][k]; if (Array.isArray(v)) { if (document.activeElement !== e) e.value = v.join(", "); out(e, `tổng ${v.reduce((a, x) => a + x, 0)}`); } else { e.value = v; out(e, n1(v)); } }
}
let timer = 0;
const later = () => { fill(); clearTimeout(timer); timer = setTimeout(compute, 140); };
for (const [k] of PF) $(`#p-${k}`).addEventListener("input", (e) => { st.pl[k] = +e.target.value; later(); });
for (const [g, k] of CF) $(`#c-${g}-${k}`).addEventListener("input", (e) => {
  const d = DEFAULTS[g][k], v = Array.isArray(d) ? e.target.value.split(/[\s,;]+/).filter(Boolean).map(Number) : +e.target.value;
  if (Array.isArray(v) && (v.length !== d.length || !v.every((n) => Number.isFinite(n) && n >= 0))) { out(e.target, `cần ${d.length} số`); return; }
  const o = { ...st.cfg[g] }; if (JSON.stringify(v) === JSON.stringify(d)) delete o[k]; else o[k] = v;
  if (Object.keys(o).length) st.cfg[g] = o; else delete st.cfg[g];
  later();
});
$("#presets").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { st.pl = { ...PRESETS[+b.dataset.i][1] }; st.picked = false; later(); } });
const pick = (i) => { st.day = i; st.picked = true; draw(); };
$("#keys").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { pick(+b.dataset.d); $(`.key[data-d="${st.day}"]`).focus(); } });
$("#reset").addEventListener("click", () => { st.cfg = {}; document.activeElement?.blur(); later(); });
$("#copy").addEventListener("click", async (e) => { try { await navigator.clipboard.writeText($("#json").textContent); e.target.textContent = "Đã chép"; } catch { e.target.textContent = "Hãy chọn và chép tay"; } setTimeout(() => { e.target.textContent = "Chép JSON"; }, 1600); });

const tip = $("#tip");
const at = (svg, e) => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(13, Math.round((e.clientX - r.left - L) / (r.width - L - R) * 13))); };
$("#charts").addEventListener("pointermove", (e) => {
  const svg = e.target.closest("svg"); if (!svg) { tip.hidden = true; return; }
  const i = at(svg, e), k = CH[[...$("#charts").children].indexOf(svg.parentNode)][0];
  tip.textContent = `Ngày ${i + 1}: ${n1(cur.days[i][k])}` + (cur === base ? "" : `, hiện tại ${n1(base.days[i][k])}`); tip.hidden = false;
  tip.style.transform = `translate(${Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12)}px,${e.clientY - 42}px)`;
});
$("#charts").addEventListener("pointerleave", () => { tip.hidden = true; });
$("#charts").addEventListener("click", (e) => { const svg = e.target.closest("svg"); if (svg) pick(at(svg, e)); });

function start(data) {
  let old = data?.pl ? data : null;
  if (!old) { try { old = JSON.parse(localStorage.getItem(KEY)); } catch { /* first visit */ } }
  if (old?.pl) st = { ...st, ...old, pl: { ...st.pl, ...old.pl }, cfg: old.cfg || {} };
  fill(); compute();
  const ro = new ResizeObserver(() => cur && CH.forEach(chart)); ro.observe($("#charts"));
}
const hot = window.claude?.hot;
hot?.snapshot(() => st);
if (hot?.ready) hot.ready(start); else start(hot?.data);
