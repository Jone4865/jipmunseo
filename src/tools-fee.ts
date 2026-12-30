// 관리비 나누기 · 고지서(12-23): 고지서 총액을 세대별로 나누고, 게시용 표와 세대별 고지서를 PDF 로, 단톡방 글로 만들어요.
//  - 계산 · 저장 모양 · 배치는 fee-lib.ts, 그리기 · PDF 는 sheet.ts.
//  - 저장은 근무 기록(tools-wage.ts)과 같은 방식: 고칠 때마다 바로 localStorage 에, 고치기 전에 저장된 것을 다시 읽어요.
import { h, stickyActions, previewButton, icon, iconBtn, progress, alertBox, errMsg, resultItem, seg, focusIfLost, once, toast, say, download, type Seg } from "./ui.js";
import { holdTaps } from "./tap.js";
import { kstDateLabel, safeName } from "./lib.js";
import { measure, paint, ensureFont, sheetPdf } from "./sheet.js";
import { mayShare, shareFiles } from "./hwp-export-ui.js";
import { PREF, readPref, writePref } from "./prefs.js";
import { PAGE_W, commas, priceText, qtyText, tooLong, INT_MAX, won, type Op } from "./estimate-lib.js";
import { shiftMonth, monthLabel } from "./labor-lib.js";
import {
  feeOf, monthOf, ownMonth, seedReads, oldReads, usedOf, usedText, emptyRead, emptyBldg, newUnit, newItem, bldgFilled, unitLabel, itemLabel, splitNames, peopleText, billed, readFee, mergeFee, chatText, layoutTable, layoutBills,
  WAYS, ROUNDS, FEE_TITLE, MAX_BLDG, MAX_UNITS, MAX_FEE_ITEMS, MEMO_MAX, type Bldg, type FeeBook, type FeeItem, type FeeSum, type Month, type Read, type Round, type Unit, type Way,
} from "./fee-lib.js";
import type { Mounted } from "./app.js";

const today = (): string => kstDateLabel().replace(/\./g, "-");
const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const blankBook = (): FeeBook => { const b = emptyBldg(newId()); return { list: [b], cur: b.id }; };
const WAY_HINT: Record<Way, string> = {
  same: "총액을 내는 세대 수로 나눠요.",
  people: "총액을 사람 수에 맞춰 나눠요. 사람 수는 위의 세대 칸에 적어요.",
  meter: "총액을 세대별 사용량에 맞춰 나눠요. 세대 사용량을 더한 것과 건물 전체 사용량의 차이도 이 비율로 나뉘어요.",
  each: "한 세대가 내는 금액을 적어요. 다음 달에도 그대로 들어가요.",
  own: "세대마다 금액을 적어요. 다음 달에도 그대로 들어가요.",
};
const PRESETS: readonly [string, Way][] = [["수도요금", "meter"], ["공용 전기", "same"], ["청소비", "each"], ["승강기", "same"]];

export function mountFee(root: HTMLElement): Mounted {
  let book = readFee(readPref(PREF.feeBook)) ?? blankBook();
  let ym = today().slice(0, 7), gen = 0, busy = false, gone = false, noStore = false, added = "", sum: FeeSum;
  const bldg = (): Bldg => book.list.find((b) => b.id === book.cur) as Bldg;
  const month = (): Month => monthOf(bldg(), ym);
  const err = alertBox(), prog = progress(), out = h("div");

  /* ───── 저장 ───── */
  /** 저장된 것을 다시 읽어요. 아직 저장 전인 새 건물(keep 이면 다른 탭에서 지운 건물도)은 뒤에 붙여요 */
  function pull(keep = false): boolean {
    const saved = noStore ? null : readFee(readPref(PREF.feeBook));
    if (!saved) return false;
    const mine = bldg();
    if (!saved.list.some((b) => b.id === mine.id) && (keep || mine.id === added)) saved.list.push(mine);
    if (saved.list.some((b) => b.id === mine.id)) saved.cur = mine.id;
    book = saved;
    return true;
  }
  const NO_STORE = "이 브라우저에는 저장이 안 돼요. 창을 닫으면 적은 내용이 사라져요";
  function keep(): void { if (!writePref(PREF.feeBook, JSON.stringify(book)) && !noStore) { noStore = true; toast(NO_STORE); } }
  /** 이달을 고쳐요. 보기만 한 달은 저장하지 않고, 처음 고칠 때 그달 것으로 굳혀요 */
  function edit(fn: (m: Month, b: Bldg) => void): void { pull(true); const b = bldg(); fn(ownMonth(b, ym), b); keep(); changed(); }
  function editBldg(fn: (b: Bldg) => void): void { pull(true); fn(bldg()); keep(); changed(); }
  const itemIn = (m: Month, id: string) => m.items.find((x) => x.id === id);
  const editItem = (id: string, fn: (x: FeeItem, m: Month, b: Bldg) => void) => edit((m, b) => { const x = itemIn(m, id); if (x) fn(x, m, b); });
  const editUnit = (id: string, fn: (u: Unit) => void) => edit((m) => { const u = m.units.find((v) => v.id === id); if (u) fn(u); });

  /* ───── 칸 ───── */
  type Kind = "text" | "price" | "qty" | "people";
  /** still = 늘 있는 칸, rows = 세대 · 항목을 다시 그리면 같이 바뀌는 칸 */
  const still: (() => void)[] = []; let rows: (() => void)[] = [];
  function input(kind: Kind, get: () => string, set: (v: string) => void, o: { label?: string; ph?: string; max?: number; into?: (() => void)[] } = {}): HTMLInputElement {
    const num = kind !== "text";
    const inp = h("input", { class: `input${num ? " est-num" : ""}`, type: "text", inputmode: kind === "qty" ? "decimal" : num ? "numeric" : null, placeholder: o.ph, maxlength: String(o.max ?? 18), autocomplete: "off", enterkeyhint: "next", "aria-label": o.label });
    const show = () => (kind === "price" || kind === "qty" ? commas(get()) : get());
    inp.addEventListener("input", () => {
      if ((kind === "price" || kind === "qty") && tooLong(inp.value, kind)) { inp.value = get(); toast(`${INT_MAX[kind]}자리까지 적을 수 있어요`); return; }
      set(kind === "price" ? priceText(inp.value) : kind === "qty" ? qtyText(inp.value) : kind === "people" ? peopleText(inp.value) : inp.value);
    });
    // 쉼표는 칸을 떠날 때 넣어요 — 치는 동안 넣으면 커서가 튀어요
    if (num) inp.addEventListener("focus", () => { inp.value = get(); inp.select(); });
    inp.addEventListener("blur", () => { inp.value = show(); });
    inp.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      const all = [...form.querySelectorAll<HTMLInputElement>("input.input")].filter((x) => x.offsetParent && !x.disabled); all[all.indexOf(inp) + 1]?.focus();
    });
    (o.into ?? rows).push(() => { if (document.activeElement !== inp) inp.value = show(); });
    return inp;
  }
  const field = (label: string, el: HTMLElement, cls = "", after?: HTMLElement) => h("label", { class: `est-f ${cls}` }, h("span", {}, label), el, after);
  const panel = (title: string, ...kids: (Node | string)[]) => h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, title)), ...kids);
  const note = (cls = "") => h("p", { class: `lb-note ${cls}`, role: "status" });
  const setNote = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; el.hidden = !t; };
  /** 두 번 눌러야 하는 단추 */
  function sureBtn(text: string, ask: string, act: () => void, aria = ""): HTMLButtonElement {
    let t = 0;
    const name = (s: string) => { b.textContent = s; if (aria) b.setAttribute("aria-label", `${aria} ${s}`); };
    const rest = () => { clearTimeout(t); t = 0; name(text); b.classList.remove("est-sure"); };
    const b = h("button", { type: "button", class: "btn ghost sm", onclick: () => { if (t) { rest(); act(); return; } name(ask); b.classList.add("est-sure"); t = window.setTimeout(rest, 4000); } });
    name(text);
    return b;
  }

  /* ───── 건물 ───── */
  const bSel = h("select", { class: "input" }), bPick = field("보고 있는 건물", bSel, "wide"), bSum = h("span", { class: "est-sum" });
  function goBldg(id: string, msg = ""): void { book.cur = id; renderAll(); if (msg) toast(msg); }
  bSel.addEventListener("change", () => goBldg(bSel.value));
  const bName = input("text", () => bldg().name, (v) => editBldg((b) => { b.name = v; }), { ph: "예) 한빛빌라", max: 40, into: still });
  const bBank = input("text", () => bldg().bank, (v) => editBldg((b) => { b.bank = v; }), { ph: "은행 · 계좌번호 · 예금주", max: 60, into: still });
  const addB = h("button", { type: "button", class: "btn sm", onclick: () => {
    pull(true);
    if (!bldgFilled(bldg())) { toast("지금 비어 있는 건물부터 적어 주세요"); bName.focus(); return; }
    const b = emptyBldg(newId()); book.list.push(b); added = b.id; goBldg(b.id, "새 건물을 열었어요"); bPanel.open = true; bName.focus();
  } }, "건물 더하기");
  const delB = sureBtn("이 건물 기록 모두 지우기", "정말 모두 지울까요?", () => {
    const id = book.cur; added = ""; pull();
    book.list = book.list.filter((b) => b.id !== id);
    if (!book.list.length) book = blankBook(); else book.cur = book.list[0].id;
    if (!writePref(PREF.feeBook, book.list.some(bldgFilled) ? JSON.stringify(book) : "null")) noStore = true;
    goBldg(book.cur, "기록을 지웠어요"); holdTaps(); focusIfLost(bPanel.querySelector("summary"));
  });
  const bPanel = h("details", { class: "panel" }, h("summary", {}, h("h2", {}, "건물"), bSum), h("div", { class: "est-grid" }, bPick, field("이름", bName, "wide"), field("관리비 받는 계좌", bBank, "wide")), h("div", { class: "row wg-jobs" }, addB, delB));

  /* ───── 달 ───── */
  const monthB = h("b", { "aria-live": "polite" });
  const goMonth = (n: number) => { const next = shiftMonth(ym, n); if (!next.startsWith("20")) return; ym = next; renderAll(); };
  const due = h("input", { class: "input", type: "date" }), memo = input("text", () => month().memo, (v) => edit((m) => { m.memo = v; }), { ph: "예) 12월 5일 물탱크 청소", max: MEMO_MAX, into: still });
  due.addEventListener("change", () => edit((m) => { m.due = due.value; }));
  still.push(() => { if (document.activeElement !== due) due.value = month().due; });
  const roundSeg: Seg<Round> = seg<Round>(ROUNDS.map(([value, label]) => ({ value, label })), 1, (v) => edit((m) => { m.round = v; }));
  const carry = note();
  const monthPanel = h("div", { class: "panel" }, h("div", { class: "lb-month" }, h("button", { type: "button", class: "btn sm", "aria-label": "이전 달", onclick: () => goMonth(-1) }, "이전"), monthB, h("button", { type: "button", class: "btn sm", "aria-label": "다음 달", onclick: () => goMonth(1) }, "다음")), carry);

  /* ───── 세대 ───── */
  const unitBox = h("div", { class: "fe-units" }), unitSum = h("span", { class: "est-sum" });
  const bulk = h("input", { class: "input", type: "text", placeholder: "예) 101, 102, 201, 202", maxlength: "600", autocomplete: "off", enterkeyhint: "done" });
  function addUnits(): void {
    const names = splitNames(bulk.value, month().units), room = MAX_UNITS - month().units.length;
    if (!names.length) { toast(bulk.value.trim() ? "이미 있는 세대예요" : "호수를 적어 주세요"); bulk.focus(); return; }
    if (room <= 0) { toast(`세대는 ${MAX_UNITS}곳까지 적을 수 있어요`); return; }
    edit((m, b) => { m.units.push(...names.slice(0, room).map((n) => newUnit(newId(), n))); seedReads(b, ym, m); });
    bulk.value = "";
    toast(names.length > room ? `세대는 ${MAX_UNITS}곳까지라 ${room}세대만 더했어요` : `${names.length}세대를 더했어요`);
  }
  bulk.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); addUnits(); } });
  const unitPanel = h("details", { class: "panel" }, h("summary", {}, h("h2", {}, "세대"), unitSum), unitBox,
    h("div", { class: "fe-add" }, field("더할 호수", bulk), h("button", { type: "button", class: "btn", onclick: addUnits }, "더하기")),
    h("p", { class: "hint" }, "쉼표나 띄어쓰기로 여러 세대를 한 번에 적어요. 사람 수는 ‘사람 수대로’ 나눌 때만 써요."));
  function unitRow(u: Unit, i: number): HTMLElement {
    const now = () => month().units.find((v) => v.id === u.id) ?? u, name = () => unitLabel(now(), i);
    const skip = h("input", { type: "checkbox", "aria-label": `${name()} 이달은 빼기` });
    skip.addEventListener("change", () => { editUnit(u.id, (v) => { v.skip = skip.checked; }); unitBox.children[i]?.querySelector<HTMLElement>(".check-row input")?.focus(); });
    rows.push(() => { skip.checked = now().skip; });
    const del = sureBtn("지우기", "정말?", () => {
      edit((m) => { m.units = m.units.filter((v) => v.id !== u.id); m.paid = m.paid.filter((id) => id !== u.id); for (const x of m.items) { x.off = x.off.filter((id) => id !== u.id); delete x.meter[u.id]; delete x.own[u.id]; } });
      holdTaps(); toast(`${name()} 세대를 지웠어요`); focusIfLost(unitBox.querySelectorAll<HTMLElement>("button")[Math.min(i, month().units.length - 1)] ?? bulk);
    }, name());
    return h("div", { class: "fe-unit", role: "group", "aria-label": name() },
      input("text", () => now().name, (v) => editUnit(u.id, (x) => { x.name = v; }), { label: `${i + 1}번째 세대 호수`, ph: "호수", max: 12 }),
      h("span", { class: "fe-ppl" }, input("people", () => now().people, (v) => editUnit(u.id, (x) => { x.people = v; }), { label: `${name()} 사람 수`, ph: "0", max: 4 }), h("span", { "aria-hidden": "true" }, "명")),
      h("label", { class: "check-row" }, skip, h("span", { "aria-hidden": "true" }, "이달 빼기")), del);
  }

  /* ───── 항목 ───── */
  const itemBox = h("div", { class: "est-items" }), presetBox = h("div", { class: "row fe-presets", role: "group", "aria-label": "항목 더하기" });
  const presetBtns = [...PRESETS, ["", "same"] as [string, Way]].map(([name, way]) => {
    const b = h("button", { type: "button", class: "btn sm", onclick: () => {
      if (month().items.length >= MAX_FEE_ITEMS) return;
      const id = newId();
      edit((m, bd) => { m.items.push(newItem(id, name, way)); seedReads(bd, ym, m); });
      const card = itemBox.lastElementChild, first = card?.querySelector<HTMLElement>(name ? ".fe-amt input" : ".fe-name input");
      (first?.offsetParent ? first : card?.querySelector<HTMLElement>("input"))?.focus(); say(`${name || "새"} 항목을 더했어요`);
    } }, name || "다른 항목");
    presetBox.append(b);
    return { b, name };
  });
  const itemPanel = panel("이달 항목", h("p", { class: "hint", style: "margin:0 0 12px" }, "이달에 나온 고지서만 금액을 적어요. 비워 둔 항목은 이달 계산에서 빠져요."), itemBox, h("div", { class: "fe-more" }, h("span", { class: "lbl" }, "항목 더하기"), presetBox));

  function itemCard(it: FeeItem, i: number): HTMLElement {
    const m0 = month(), now = () => itemIn(month(), it.id) ?? it, way = it.way, title = () => itemLabel(now(), i);
    const waySel = h("select", { class: "input" }, WAYS.map(([k, t]) => h("option", { value: k }, t))); waySel.value = way;
    waySel.addEventListener("change", () => {
      const w = waySel.value as Way;
      // 총액 칸과 한 세대 금액 칸은 뜻이 달라서, 바꿀 때 숫자를 옮기지 않아요
      editItem(it.id, (x, m, b) => { if ((x.way === "each") !== (w === "each")) x.amt = ""; x.way = w; seedReads(b, ym, m); });
      itemBox.children[i]?.querySelector("select")?.focus();
    });
    const amt = way === "own" ? null : field(way === "each" ? "한 세대 금액(원)" : "고지서 총액(원)", input("price", () => now().amt, (v) => editItem(it.id, (x) => { x.amt = v; }), { ph: "0" }), "fe-amt");
    const bad = note("warn"), old = note(), total = h("b", { class: "est-amt" }), totalK = h("span");
    rows.push(() => {
      const x = now(), s = sum.items.find((q) => q.item.id === x.id);
      setNote(bad, sum.bad.filter((q) => q.item === x.id).map((q) => q.text.slice(q.text.indexOf(": ") + 2)).join("\n"));
      const o = oldReads(bldg(), ym, month(), x);
      setNote(old, o.length ? `앞서 적은 검침과 지난 검침이 달라요: ${o.map((q) => `${q.label} ${commas(q.last)}`).join(", ")}. 계량기를 바꾼 게 아니면 지난 검침을 고쳐 주세요.` : "");
      totalK.textContent = s ? "합계 " : billed(x) ? "" : "이달에는 빠져요"; total.textContent = s ? `${won(s.total)}원` : "";
    });
    // 세대별 칸
    const live = m0.units.filter((u) => !u.skip).map((u) => ({ u })), who = live.filter(({ u }) => !it.off.includes(u.id));
    let grid: HTMLElement | null = null;
    /** 호수를 고치면 줄을 다시 그리지 않고 이름만 바꿔요 */
    const named = (u: Unit, f: (label: string) => void) => rows.push(() => { const us = month().units, n = us.findIndex((v) => v.id === u.id); if (n >= 0) f(unitLabel(us[n], n)); });
    const nameEl = (u: Unit, cls = "") => { const el = h("span", { class: cls }); named(u, (t) => { el.textContent = t; }); return el; };
    if (way === "meter") {
      const readIn = (u: Unit, k: keyof Read, t: string) => { const el = input("qty", () => now().meter[u.id]?.[k] ?? "", (v) => editItem(it.id, (x) => { x.meter[u.id] = { ...(x.meter[u.id] ?? emptyRead()), [k]: v }; }), { max: 14 }); named(u, (s) => el.setAttribute("aria-label", `${s} ${t}`)); return el; };
      grid = h("div", { class: "fe-meter" }, ...["세대", "지난 검침", "이번 검침", "사용량"].map((t) => h("span", { class: "fe-h", "aria-hidden": "true" }, t)),
        ...who.flatMap(({ u }) => {
          const a = readIn(u, "a", "지난 검침"), b = readIn(u, "b", "이번 검침"), used = readIn(u, "u", "사용량, 직접 적으면 이 값으로 나눠요");
          rows.push(() => { const r = now().meter[u.id], n = usedOf(r && { ...r, u: "" }); used.placeholder = typeof n === "bigint" ? commas(usedText(r && { ...r, u: "" })) : ""; b.classList.toggle("fe-bad", n === "back" && !r?.u); });
          return [nameEl(u, "fe-l"), a, b, used];
        }));
    } else if (way === "own") {
      grid = h("div", { class: "fe-own" }, ...who.map(({ u }) => h("label", { class: "est-f" }, nameEl(u), input("price", () => now().own[u.id] ?? "", (v) => editItem(it.id, (x) => { x.own[u.id] = v; }), { ph: "0" }))));
    }
    const offN = live.filter(({ u }) => it.off.includes(u.id)).length;
    const offBox = h("details", { class: "est-more", "data-off": it.id }, h("summary", {}, offN ? `내지 않는 세대 ${offN}곳` : "내지 않는 세대 고르기"), h("div", { class: "lb-checks" }, ...live.map(({ u }) => {
      const c = h("input", { type: "checkbox" }); c.checked = it.off.includes(u.id);
      c.addEventListener("change", () => { editItem(it.id, (x) => { x.off = c.checked ? [...x.off.filter((id) => id !== u.id), u.id] : x.off.filter((id) => id !== u.id); }); itemBox.querySelector<HTMLElement>(`[data-off="${it.id}"] [data-u="${u.id}"]`)?.focus(); });
      c.dataset.u = u.id;
      return h("label", { class: "check-row" }, c, nameEl(u));
    })));
    offBox.open = openOff.has(it.id); offBox.addEventListener("toggle", () => { if (!offBox.isConnected) return; if (offBox.open) openOff.add(it.id); else openOff.delete(it.id); });
    return h("div", { class: "est-item fe-item", role: "group", "aria-label": title() },
      field("항목", input("text", () => now().name, (v) => editItem(it.id, (x) => { x.name = v; }), { ph: "예) 정화조", max: 20 }), "fe-name"), field("나누는 방법", waySel, "fe-way"), amt,
      h("p", { class: "hint fe-full" }, WAY_HINT[way]), grid && who.length ? h("div", { class: "fe-full" }, grid) : null, bad, old, live.length > 1 && way !== "own" ? h("div", { class: "fe-full" }, offBox) : null,
      h("div", { class: "est-foot" }, h("span", {}, totalK, total), iconBtn("x", `${title()} 항목 빼기`, () => {
        const was = structuredClone(month());
        edit((m) => { m.items = m.items.filter((x) => x.id !== it.id); }); holdTaps(); say(`${itemLabel(it, i)} 항목을 뺐어요`);
        undo = { at: `${book.cur} ${ym}`, item: was.items[i] ?? it, i }; undoBtn.hidden = false; undoBtn.textContent = `뺀 항목 되돌리기: ${itemLabel(it, i)}`; focusIfLost(undoBtn);
      }, "danger")));
  }
  const openOff = new Set<string>();
  let undo: { at: string; item: FeeItem; i: number } | null = null;
  const undoBtn = h("button", { type: "button", class: "btn ghost sm", hidden: true, onclick: () => {
    if (undo && undo.at === `${book.cur} ${ym}`) { const u = undo; edit((m) => { if (m.items.length < MAX_FEE_ITEMS && !itemIn(m, u.item.id)) m.items.splice(u.i, 0, u.item); }); }
    undo = null; undoBtn.hidden = true; focusIfLost(presetBtns[0].b);
  } });
  itemPanel.append(undoBtn);

  /* ───── 세대별 금액 ───── */
  const payBox = h("div", { class: "fe-pays" }), payNote = note(), paidNote = note();
  const chatBtn = h("button", { type: "button", class: "btn", onclick: once(async () => {
    const t = chatText(bldg(), ym, month(), sum);
    toast((await copy(t)) ? "단톡방에 붙여 넣을 글을 복사했어요" : "복사하지 못했어요. PDF로 받아 주세요");
  }) }, "단톡방 글 복사");
  const payPanel = panel("세대별 금액", h("div", { class: "opt est-vat" }, h("span", { class: "lbl" }, "낼 금액 맞추기"), roundSeg, h("div", { class: "hint" }, "10원 · 100원 단위는 세대마다 올려요.")), payBox, payNote, paidNote,
    h("div", { class: "est-grid" }, field("납부 기한", due), field("알릴 말", memo, "wide")), h("div", { class: "row wg-jobs" }, chatBtn));
  let payKey = "";
  function renderPays(): void {
    const m = month(), ok = sum.items.length > 0 && !sum.bad.length, key = JSON.stringify([book.cur, ym, ok, sum.bad.length, sum.rows.map((r) => [r.unit.id, r.label, r.pay, r.parts.map((q) => [q.label, q.amount])])]);
    if (key !== payKey) {
      payKey = key;
      payBox.replaceChildren(...(ok ? sum.rows.map((r) => {
        const c = h("input", { type: "checkbox", "aria-label": `${r.label} 입금 확인` }); c.dataset.u = r.unit.id;
        c.addEventListener("change", () => edit((x) => { x.paid = c.checked ? [...x.paid.filter((id) => id !== r.unit.id), r.unit.id] : x.paid.filter((id) => id !== r.unit.id); }));
        return h("div", { class: "fe-pay" }, h("div", {}, h("b", {}, r.label), h("small", {}, r.parts.map((q) => `${q.label} ${won(q.amount)}`).join(" · "))), h("strong", {}, `${won(r.pay)}원`), h("label", { class: "check-row" }, c, h("span", { "aria-hidden": "true" }, "입금")));
      }) : [h("p", { class: "hint" }, sum.bad.length ? "항목에 빨간 글씨로 적힌 것을 고치면 금액이 나와요." : "세대와 항목을 적으면 금액이 나와요.")]));
    }
    payBox.querySelectorAll<HTMLInputElement>("input").forEach((c) => { c.checked = m.paid.includes(c.dataset.u ?? ""); });
    const wait = sum.rows.filter((r) => r.pay > 0 && !m.paid.includes(r.unit.id)), some = sum.rows.some((r) => m.paid.includes(r.unit.id));
    setNote(payNote, !ok ? "" : sum.over ? `고지서 합계 ${won(sum.total)}원보다 ${won(sum.over)}원 더 걷혀요.` : `세대 금액을 더하면 고지서 합계 ${won(sum.total)}원과 같아요.`);
    setNote(paidNote, !ok || !some ? "" : wait.length ? `아직 ${wait.length}세대 ${won(wait.reduce((a, r) => a + r.pay, 0))}원이 남았어요: ${wait.map((r) => r.label).join(", ")}` : "모든 세대의 입금을 확인했어요.");
    chatBtn.disabled = !ok;
  }

  /* ───── 백업 ───── */
  const fileIn = h("input", { type: "file", accept: ".json,application/json", class: "sr", tabindex: "-1", "aria-hidden": "true" });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files?.[0]; fileIn.value = "";
    if (!f) return;
    const add = f.size < 5_000_000 ? readFee(await f.text().catch(() => "")) : null;
    if (!add) { toast("관리비 백업 파일이 아니에요"); return; }
    pull(); const r = mergeFee(book, add); keep(); renderAll();
    toast(r.left ? `${r.months}달치를 더했어요. 건물은 ${MAX_BLDG}곳까지라 ${r.left}곳은 넣지 못했어요` : r.months ? `${r.months}달치를 더했어요` : "새로 더할 달이 없어요");
  });
  const keepPanel = h("details", { class: "panel" }, h("summary", {}, h("h2", {}, "기록 보관")),
    h("p", { class: "hint", style: "margin:0 0 12px" }, "적은 내용은 이 브라우저에 저장돼요. 사이트 데이터를 지우면 같이 지워지고, 아이폰 Safari는 7일 넘게 열지 않은 사이트의 저장 내용을 지울 수 있어요. 지난 검침 값을 이어 쓰려면 달마다 백업 파일을 받아 두세요. 총무가 바뀔 때도 이 파일을 넘기면 돼요."),
    h("div", { class: "row" }, h("button", { type: "button", class: "btn sm", onclick: () => download(new Blob([JSON.stringify(book)], { type: "application/json" }), `관리비_백업_${today()}.json`) }, "백업 파일 받기"), h("button", { type: "button", class: "btn sm", onclick: () => fileIn.click() }, "백업 파일 불러오기")), fileIn);

  /* ───── 미리보기 · 아래 줄 ───── */
  const sheets = h("div", { class: "est-sheets", role: "img" }), sheetNote = note();
  let view: "table" | "bills" = "table";
  const viewSeg = seg<"table" | "bills">([{ value: "table", label: "전체 표" }, { value: "bills", label: "세대별 고지서" }], view, (v) => { view = v; schedule(); });
  const preview = h("div", { class: "est-side" }, h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "미리보기")), h("div", { class: "row fe-view" }, viewSeg), sheets, sheetNote));
  const layout = (v: typeof view): Op[][] => (v === "table" ? layoutTable : layoutBills)(bldg(), ym, month(), measure);
  let drawT = 0;
  const schedule = () => { clearTimeout(drawT); drawT = window.setTimeout(draw, 160); };
  function draw(): void {
    if (gone) return;
    const ready = sum.items.length > 0 && !sum.bad.length, all = ready ? layout(view) : [], pages = all.slice(0, 3);
    setNote(sheetNote, !ready ? "금액이 나오면 여기에 보여요." : all.length > pages.length ? `모두 ${all.length}쪽이에요. 앞 ${pages.length}쪽만 보여 줘요.` : "");
    while (sheets.children.length > pages.length) sheets.lastElementChild?.remove();
    while (sheets.children.length < pages.length) sheets.append(h("canvas"));
    const scale = ((sheets.clientWidth || 320) * Math.min(2.5, Math.max(1.5, devicePixelRatio || 1))) / PAGE_W;
    pages.forEach((p, i) => paint(sheets.children[i] as HTMLCanvasElement, p, scale));
    sheets.setAttribute("aria-label", `${view === "table" ? "전체 표" : "세대별 고지서"} 미리보기 ${all.length}쪽`);
    if (pages.length) void ensureFont(pages).then((loaded) => { if (loaded && !gone) schedule(); });
  }
  const barV = h("b"), go = h("button", { type: "button", class: "btn primary", onclick: run }, "PDF 만들기");
  const bar = stickyActions(h("div", { class: "est-bar" }, h("span", { class: "est-bar-sum" }, "걷을 돈 ", barV), previewButton(preview), go));
  const form = h("div", { class: "est-form" }, bPanel, monthPanel, unitPanel, itemPanel, payPanel, keepPanel, bar, err.el, prog.el, out);
  root.append(h("div", { class: "est lb fe" }, form, preview));

  /** 세대 · 항목 줄을 다시 그려야 하는지(이름 · 금액만 바뀌면 그대로 둬서 초점이 풀리지 않아요) */
  let shape = "";
  const shapeOf = (m: Month) => JSON.stringify([book.cur, ym, m.units.map((u) => [u.id, u.skip]), m.items.map((x) => [x.id, x.way, x.off])]);
  function renderAll(): void {
    shape = payKey = ""; undo = null; undoBtn.hidden = true; monthB.textContent = monthLabel(ym);
    const m = month(); unitPanel.open = !m.units.length; bPanel.open = !bldg().name;
    changed();
  }
  /** 칸이 바뀔 때마다: 지난 결과를 치우고 계산 · 줄 · 미리보기를 고쳐요 */
  function changed(): void {
    if (busy) { gen++; busy = false; prog.hide(); }
    out.replaceChildren(); err.hide();
    const b = bldg(), m = month();
    sum = feeOf(m);
    const s = shapeOf(m);
    if (s !== shape) { shape = s; rows = []; unitBox.replaceChildren(...m.units.map(unitRow)); itemBox.replaceChildren(...m.items.map(itemCard)); }
    still.forEach((f) => f()); rows.forEach((f) => f()); roundSeg.setValue(m.round);
    bPick.hidden = book.list.length < 2; addB.disabled = book.list.length >= MAX_BLDG; delB.hidden = !bldgFilled(b);
    bSel.replaceChildren(...book.list.map((x, i) => h("option", { value: x.id }, x.name.trim() || `건물 ${i + 1}`))); bSel.value = b.id;
    bSum.textContent = b.name.trim() || "아직 적지 않았어요";
    const live = m.units.filter((u) => !u.skip), ppl = live.reduce((a, u) => a + Number(u.people), 0);
    unitSum.textContent = m.units.length ? [`${live.length}세대`, ppl && `${ppl}명`, m.units.length > live.length && `이달 빠짐 ${m.units.length - live.length}`].filter(Boolean).join(" · ") : "호수를 적어 주세요";
    const months = Object.keys(b.months).sort(), from = b.months[ym] ? "" : months.filter((k) => k < ym).at(-1) ?? months[0];
    const back = from ? b.months[from].units.flatMap((u, i) => (u.skip ? [unitLabel(u, i)] : [])) : [];
    setNote(carry, from ? `${monthLabel(from)}의 세대와 항목을 가져왔어요. 새로 나온 고지서 금액과 검침 값을 적어 주세요.${back.length ? ` ${monthLabel(from)}에 뺀 ${back.join(", ")}도 다시 들어 있어요.` : ""}` : "");
    presetBtns.forEach(({ b: btn, name }) => { btn.disabled = m.items.length >= MAX_FEE_ITEMS; btn.hidden = !!name && m.items.some((x) => x.name.trim() === name); });
    renderPays();
    const need = !live.length ? "세대를 적어 주세요" : sum.bad.length ? "항목을 확인해 주세요" : !sum.collect ? "금액을 적어 주세요" : "";
    go.disabled = !!need; go.textContent = need || "PDF 만들기"; barV.textContent = need ? "—" : `${won(sum.collect)}원`;
    schedule();
  }

  async function run(): Promise<void> {
    if (busy) return;
    const g = ++gen;
    busy = true; go.disabled = true; err.hide(); out.replaceChildren();
    try {
      prog.set(null, "PDF 만드는 중…");
      const base = safeName([FEE_TITLE, bldg().name.trim(), ym].filter(Boolean).join("_")), made: { name: string; blob: Blob; pages: number }[] = [];
      for (const [v, t] of [["table", "전체표"], ["bills", "세대별고지서"]] as const) {
        await ensureFont(layout(v));
        if (g !== gen) return;
        const pages = layout(v), bytes = await sheetPdf(pages, () => g !== gen);
        if (!bytes) return;
        made.push({ name: `${base}_${t}.pdf`, blob: new Blob([bytes], { type: "application/pdf" }), pages: pages.length });
      }
      const box = h("div", { class: "result", id: "result" }, h("h2", {}, icon("ok"), `${monthLabel(ym)} 관리비 PDF를 만들었어요`),
        ...made.map((x) => resultItem({ name: x.name, blob: x.blob, extra: `${x.pages}쪽` })), h("p", { class: "hint" }, "전체 표는 게시판에 붙이고, 세대별 고지서는 가운데 점선을 잘라 나눠 줘요."));
      const files = made.map((x) => new File([x.blob], x.name, { type: "application/pdf" }));
      let can = false;
      try { can = mayShare(2) && navigator.canShare({ files }); } catch { /* 공유를 못 하는 브라우저 */ }
      if (can) box.append(h("div", { class: "row", style: "margin-top:10px" }, h("button", { type: "button", class: "btn", onclick: once(async () => { if (await shareFiles(files) === "failed") toast("공유하지 못했어요. 내려받아서 보내 주세요."); }) }, "카톡 등으로 보내기")));
      out.replaceChildren(box);
    } catch (e) { if (g === gen) err.show(errMsg(e)); }
    finally { if (g === gen) { busy = false; prog.hide(); go.disabled = false; } }
  }

  // 다른 탭에서 적은 것 받기
  const fresh = () => { const was = JSON.stringify(book.list); if (pull() && JSON.stringify(book.list) !== was) { payKey = ""; changed(); } };
  const onStore = (e: StorageEvent) => { if (e.key === PREF.feeBook || e.key === null) fresh(); }, onVis = () => { if (document.visibilityState === "visible") fresh(); };
  window.addEventListener("storage", onStore); document.addEventListener("visibilitychange", onVis);
  let lastW = 0;
  const ro = new ResizeObserver(() => { if (sheets.clientWidth !== lastW) { lastW = sheets.clientWidth; schedule(); } });
  ro.observe(sheets);
  renderAll();
  return { unmount: () => { gone = true; gen++; clearTimeout(drawT); ro.disconnect(); window.removeEventListener("storage", onStore); document.removeEventListener("visibilitychange", onVis); } };
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 권한이 없거나 옛 브라우저 */ }
  const t = h("textarea", { style: "position:fixed;top:0;left:-999px", readonly: true }), back = document.activeElement as HTMLElement | null;
  t.value = text; document.body.append(t); t.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* 복사 못 함 */ }
  t.remove(); back?.focus({ preventScroll: true });
  return ok;
}
