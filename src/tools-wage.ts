// 알바 근무 기록 · 월급 계산(12-23): 일한 날을 달력에 적으면 그달 급여를 계산하고, 받은 금액과 견주고, 기록을 PDF 로 만들어요.
//  - 계산 · 저장 모양은 wage-lib.ts(수당 · 공제는 임금명세서와 같은 labor-lib.ts), 그리기 · PDF 는 sheet.ts.
//  - 저장: 칸을 고칠 때마다 바로 localStorage 에. 고치기 전에 저장된 것을 다시 읽어서, 탭을 둘 열어도 다른 탭에서 적은 날이 사라지지 않아요.
import { h, stickyActions, previewButton, icon, progress, alertBox, errMsg, resultItem, seg, focusIfLost, once, toast, say, download, revealIfBelow } from "./ui.js";
import { holdTaps } from "./tap.js";
import { kstDateLabel, safeName } from "./lib.js";
import { measure, paint, ensureFont, sheetPdf } from "./sheet.js";
import { mayShare, shareFiles } from "./hwp-export-ui.js";
import { PREF, readPref, writePref } from "./prefs.js";
import { PAGE_W, commas, priceText, tooLong, INT_MAX, won } from "./estimate-lib.js";
import { ratesOf } from "./labor-rates.js";
import { belowMin, bizNote, bizPct, paidOn, breakText, spanOf, hm, datesOf, dowOf, shiftMonth, monthLabel, shortDate, isDate, worked, DOW, WEEK, type Day, type Deduct, type Ins, type Kind, type Ovr, type PaySum } from "./labor-lib.js";
import {
  wageOf, termsOf, ownTerms, gapOf, fillDays, guessTime, hoursText, hoursMin, minHours, emptyJob, jobFilled, readBook, mergeBook, layoutWage, DAY_KINDS, MAX_JOBS, WAGE_TITLE,
  type Book, type Job, type Terms,
} from "./wage-lib.js";
import type { Mounted } from "./app.js";

const today = (): string => kstDateLabel().replace(/\./g, "-");
const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const blankBook = (): Book => { const j = emptyJob(newId()); return { jobs: [j], cur: j.id }; };
const DED_HINT: Record<Exclude<Deduct, "biz">, string> = {
  none: "떼는 금액 없이 계산해요.",
  ins: "보험료는 이 달 급여로 계산한 근로자 몫이에요. 명세서에 적힌 금액이 다르면 그대로 옮겨 적어 주세요.",
};

/** 한 날만 적은 주에도 주휴수당이 붙는 이유: 정한 날을 빠진 날은 직접 결근으로 표시하는 방식이에요 */
const REST_ABSENT_NOTE = "정한 근무일을 다 일한 주에 붙어요(근로기준법 제55조, 시행령 제30조). 한 날만 적은 주도 결근을 적지 않으면 붙으니, 빠진 날은 '결근'으로 표시해 주세요.";

export function mountWage(root: HTMLElement): Mounted {
  let book = readBook(readPref(PREF.wageBook)) ?? blankBook();
  let ym = today().slice(0, 7), gen = 0, busy = false, gone = false, noStore = false, sum: PaySum;
  const job = (): Job => book.jobs.find((j) => j.id === book.cur) as Job;
  const terms = (): Terms => termsOf(job(), ym);
  const err = alertBox(), prog = progress(), out = h("div");

  /* ───── 저장 ───── */
  /** 저장된 것을 다시 읽어요. 이 탭에서 보던 곳은 그대로 — 아직 저장 전인 새 곳(또는 keep 이면 다른 탭에서 지운 곳)은 뒤에 붙여요 */
  let added = "";
  function pull(keep = false): boolean {
    const saved = noStore ? null : readBook(readPref(PREF.wageBook));
    if (!saved) return false;
    const mine = job();
    if (!saved.jobs.some((j) => j.id === mine.id) && (keep || mine.id === added)) saved.jobs.push(mine);
    if (saved.jobs.some((j) => j.id === mine.id)) saved.cur = mine.id;
    book = saved;
    return true;
  }
  function edit(fn: (j: Job, t: () => Terms) => void): void {
    pull(true);
    const j = job();
    fn(j, () => ownTerms(j, ym));
    if (!writePref(PREF.wageBook, JSON.stringify(book)) && !noStore) { noStore = true; toast("이 브라우저에는 저장이 안 돼요. 창을 닫으면 적은 내용이 사라져요"); }
    changed();
  }

  /* ───── 칸 ───── */
  const syncs: (() => void)[] = [];
  interface FieldOpt { ph?: string; max?: number; mode?: string; fmt?: (s: string) => string; money?: boolean; cls?: string; type?: string }
  function field(label: string, get: () => string, set: (v: string) => void, o: FieldOpt = {}): HTMLLabelElement {
    const inp = h("input", { class: `input${o.money ? " est-num" : ""}`, type: o.type || "text", placeholder: o.ph, maxlength: String(o.max ?? 40), inputmode: o.money ? "numeric" : o.mode, autocomplete: "off", enterkeyhint: "next" });
    const show = () => (o.money && get() ? commas(get()) : get());
    inp.addEventListener("input", () => {
      if (o.money && tooLong(inp.value, "price")) { inp.value = get(); toast(`금액은 ${INT_MAX.price}자리까지 적을 수 있어요`); return; }
      set(o.money ? priceText(inp.value) : o.fmt ? o.fmt(inp.value) : inp.value);
    });
    if (o.money) inp.addEventListener("focus", () => { inp.value = get(); inp.select(); });
    inp.addEventListener("blur", () => { inp.value = show(); });
    syncs.push(() => { if (document.activeElement !== inp) inp.value = show(); });
    return h("label", { class: `est-f ${o.cls || ""}` }, h("span", {}, label), inp);
  }
  function check(label: string, get: () => boolean, set: (v: boolean) => void): HTMLLabelElement {
    const c = h("input", { type: "checkbox" });
    c.addEventListener("change", () => set(c.checked));
    syncs.push(() => { c.checked = get(); });
    return h("label", { class: "check-row" }, c, h("span", {}, label));
  }
  const timeIn = (label: string, value: string, set: (v: string) => void) => { const i = h("input", { class: "input", type: "time", "aria-label": label }); i.value = value; i.addEventListener("input", () => set(i.value)); return i; };
  /** 시작 ~ 끝 · 쉬는 시간 한 줄 */
  function timeRow(name: string, x: { s: string; e: string; b: string }, set: (p: Partial<Day>) => void): HTMLElement {
    const b = h("input", { class: "input est-num", type: "text", inputmode: "numeric", maxlength: "4", "aria-label": `${name}쉬는 시간(분)`, autocomplete: "off" }); b.value = x.b;
    b.addEventListener("focus", () => b.select()); b.addEventListener("input", () => set({ b: breakText(b.value) || "0" })); b.addEventListener("blur", () => { b.value = breakText(b.value) || "0"; });
    return h("div", { class: "lb-times" }, timeIn(`${name}시작`, x.s, (s) => set({ s })), h("span", { class: "lb-til", "aria-hidden": "true" }, "~"), timeIn(`${name}끝`, x.e, (e) => set({ e })),
      h("label", { class: "lb-brk" }, h("em", { "aria-hidden": "true" }, "쉬는 시간"), b, h("span", { "aria-hidden": "true" }, "분")));
  }
  const panel = (title: string, ...kids: (Node | string)[]) => h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, title)), ...kids);
  const grid = (...kids: Node[]) => h("div", { class: "est-grid" }, ...kids);
  const setNote = (el: HTMLElement, lines: (string | false | null | undefined)[]) => { const t = lines.filter(Boolean).join("\n"); if (el.textContent !== t) el.textContent = t; el.hidden = !t; };
  const note = (cls = "") => h("p", { class: `lb-note ${cls}`, role: "status" });
  /** 두 번 눌러야 하는 단추 */
  function sureBtn(text: string, ask: string, act: () => void): HTMLButtonElement {
    let t = 0;
    const rest = () => { clearTimeout(t); t = 0; b.textContent = text; b.classList.remove("est-sure"); };
    const b = h("button", { type: "button", class: "btn ghost sm", onclick: () => { if (t) { rest(); act(); return; } b.textContent = ask; b.classList.add("est-sure"); t = window.setTimeout(rest, 4000); } }, text);
    return b;
  }

  /* ───── 일하는 곳 ───── */
  const jobSel = h("select", { class: "input" }), jobPick = h("label", { class: "est-f wide" }, h("span", {}, "보고 있는 곳"), jobSel), allNote = note();
  const jobName = (j: Job) => j.name.trim() || `일하는 곳 ${book.jobs.indexOf(j) + 1}`;
  function goJob(id: string, msg = ""): void { book.cur = id; open = ""; bulkReset(); renderAll(); if (msg) toast(msg); }
  jobSel.addEventListener("change", () => goJob(jobSel.value));
  const addJob = h("button", { type: "button", class: "btn sm", onclick: () => {
    pull(true);
    if (!jobFilled(job())) { toast("지금 비어 있는 곳부터 적어 주세요"); jobNameF.querySelector("input")?.focus(); return; }
    const j = emptyJob(newId()); book.jobs.push(j); added = j.id; goJob(j.id, "새로 일하는 곳을 열었어요"); jobNameF.querySelector("input")?.focus();
  } }, "일하는 곳 더하기");
  const delJob = sureBtn("이곳 기록 모두 지우기", "정말 모두 지울까요?", () => {
    const id = book.cur; added = ""; pull();
    book.jobs = book.jobs.filter((j) => j.id !== id);
    if (!book.jobs.length) book = blankBook(); else book.cur = book.jobs[0].id;
    writePref(PREF.wageBook, book.jobs.some(jobFilled) ? JSON.stringify(book) : "null");
    goJob(book.cur, "기록을 지웠어요"); holdTaps(); focusIfLost(jobNameF.querySelector("input"));
  });
  const jobNameF = field("이름", () => job().name, (v) => edit((j) => { j.name = v; }), { ph: "예) 한빛분식 마포점", cls: "wide" });
  const jobPanel = panel("일하는 곳", grid(jobPick, jobNameF), allNote, h("div", { class: "row wg-jobs" }, addJob, delJob));

  /* ───── 급여 조건 ───── */
  const T = <K extends "wage" | "week" | "extra" | "got" | "payDate">(k: K, label: string, o: FieldOpt) => field(label, () => terms()[k], (v) => edit((_, t) => { t()[k] = v; }), o);
  const restSel = h("select", { class: "input" }, WEEK.map((i) => h("option", { value: String(i) }, `${DOW[i]}요일`)));
  restSel.addEventListener("change", () => edit((_, t) => { t().holiday = Number(restSel.value); }));
  syncs.push(() => { restSel.value = String(terms().holiday); });
  const wageNote = note("warn"), weekNote = note();
  const dedHint = h("div", { class: "hint" }), insNote = note("warn");
  const dedSeg = seg<Deduct>([{ value: "none", label: "없음" }, { value: "ins", label: "4대보험" }, { value: "biz", label: bizPct(paidOn({ month: ym, payDate: "" })) }], "none", (v) => edit((_, t) => { t().ded = v; }));
  const PAY_DAY = "받는 날", payDayF = T("payDate", PAY_DAY, { type: "date" }), payDayBox = grid(payDayF);
  const OV: [Ovr, string, Ins | null][] = [["np", "국민연금", "np"], ["hi", "건강보험", "hi"], ["lt", "장기요양보험", "hi"], ["ei", "고용보험", "ei"], ["it", "소득세", null], ["lit", "지방소득세", null]];
  const ovIn = {} as Record<Ovr, HTMLInputElement>;
  const insOn = (k: Ins, label: string) => check(label, () => terms().ins[k], (v) => edit((_, t) => { t().ins[k] = v; }));
  const insBox = h("div", {}, h("div", { class: "lb-checks" }, insOn("np", "국민연금"), insOn("hi", "건강보험 · 장기요양"), insOn("ei", "고용보험")),
    grid(...OV.map(([k, label]) => { const f = field(label, () => terms().ovr[k], (v) => edit((_, t) => { t().ovr[k] = v; }), { money: true, max: 14 }); ovIn[k] = f.querySelector("input") as HTMLInputElement; return f; })),
    h("p", { class: "hint" }, "흐린 숫자는 계산한 금액이고, 적으면 적은 금액이 들어가요. 소득세는 명세서를 보고 직접 적어요."));
  const termSum = h("span", { class: "est-sum" });
  const termPanel = h("details", { class: "panel" }, h("summary", {}, h("h2", {}, "급여 조건"), termSum),
    grid(T("wage", "시급(원)", { money: true, ph: "0", max: 14 }), T("week", "1주에 정한 시간", { mode: "decimal", ph: "예) 20", max: 6, fmt: hoursText }), h("label", { class: "est-f" }, h("span", {}, "주휴일"), restSel)), wageNote, weekNote,
    check("상시 근로자 5명 이상 사업장", () => terms().five, (v) => edit((_, t) => { t().five = v; })),
    h("p", { class: "hint", style: "margin:0 0 14px" }, "5명 이상이면 하루 8시간이나 1주에 정한 시간을 넘긴 시간, 밤 10시~아침 6시, 휴일근무에 50%를 더해요. 그날 정한 시간보다 더 일한 것은 1주에 정한 시간을 넘길 때만 연장으로 세요."),
    h("div", { class: "opt est-vat" }, h("span", { class: "lbl" }, "떼는 돈"), dedSeg, payDayBox, dedHint), insNote, insBox,
    h("p", { class: "hint" }, "조건은 달마다 따로 저장돼요. 시급이 오른 달에서 고치면 지난달 금액은 그대로예요."));

  /* ───── 달력 ───── */
  const monthB = h("b", { "aria-live": "polite" });
  const goMonth = (n: number) => { const next = shiftMonth(ym, n); if (!next.startsWith("20")) return; ym = next; open = ""; bulkReset(); renderAll(); };
  const monthRow = h("div", { class: "lb-month" }, h("button", { type: "button", class: "btn sm", "aria-label": "이전 달", onclick: () => goMonth(-1) }, "이전"), monthB, h("button", { type: "button", class: "btn sm", "aria-label": "다음 달", onclick: () => goMonth(1) }, "다음"));
  const cal = h("div", { class: "wg-cal", role: "group", "aria-label": "날짜별 일한 시간" });
  let open = "", cells = new Map<string, HTMLButtonElement>();
  const spoken = (iso: string, x?: Day): string => {
    const d = `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8))}일 ${DOW[dowOf(iso)]}요일${iso === today() ? " 오늘" : ""}`;
    if (!x) return `${d}, 적은 것 없음`;
    const w = spanOf(x).work, kind = DAY_KINDS.find(([k]) => k === x.k)?.[1];
    return x.k === "absent" ? `${d}, 결근` : `${d}, ${x.k === "work" ? "" : `${kind} `}${w ? `${x.s}부터 ${x.e}까지 ${hm(w)}` : "시간을 적어 주세요"}`;
  };
  function drawCells(): void {
    const j = job(), now = today();
    for (const [iso, c] of cells) {
      const x = j.days[iso], w = x && x.k !== "absent" ? spanOf(x).work : 0;
      c.className = `wg-day${x ? ` on k-${x.k}` : ""}${iso === now ? " today" : ""}${iso > now ? " later" : ""}${x && x.k !== "absent" && !w ? " bad" : ""}`;
      c.setAttribute("aria-label", spoken(iso, x)); c.setAttribute("aria-expanded", String(open === iso));
      const parts = !x ? [] : x.k === "absent" ? ["결근"] : !w ? ["시간?"] : hm(w).split(" ");
      c.replaceChildren(h("b", {}, String(Number(iso.slice(8)))), ...parts.map((p) => h("span", {}, p)), ...(x?.k === "paid" ? [h("i", {}, "유급")] : x?.k === "holiday" ? [h("i", {}, "휴일")] : []));
    }
  }
  function toggleDay(iso: string): void {
    open = open === iso ? "" : iso;
    renderCal(); cells.get(iso)?.focus({ preventScroll: true });
    if (open) revealIfBelow(cal.querySelector<HTMLElement>(".wg-edit"));
  }
  function editor(iso: string): HTMLElement {
    const box = h("div", { class: "wg-edit", role: "group", "aria-label": `${shortDate(iso)} ${DOW[dowOf(iso)]}요일 적기` });
    let fresh: Day = { k: "work", ...guessTime(job(), iso) };
    const fill = () => {
      const saved = job().days[iso], x = saved ?? fresh, set = (p: Partial<Day>) => { if (job().days[iso]) edit((j) => { j.days[iso] = { ...(j.days[iso] ?? fresh), ...p }; ownTerms(j, ym); }); else { fresh = { ...fresh, ...p }; } };
      const kind = h("select", { class: "input", "aria-label": "어떤 날인지" }, DAY_KINDS.map(([k, t]) => h("option", { value: k }, t))); kind.value = x.k;
      kind.addEventListener("change", () => { const k = kind.value as Kind, cur = job().days[iso] ?? fresh; set({ k, ...(k !== "absent" && !(cur.s && cur.e) ? guessTime(job(), iso) : {}) }); fill(); box.querySelector("select")?.focus(); });
      const close = h("button", { type: "button", class: "btn sm", onclick: () => toggleDay(iso) }, "닫기");
      box.replaceChildren(h("strong", {}, `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8))}일 ${DOW[dowOf(iso)]}요일`), kind, ...(x.k === "absent" ? [] : [timeRow("", x, set)]),
        h("div", { class: "row" }, ...(saved
          ? [close, h("button", { type: "button", class: "btn ghost sm", onclick: () => { edit((j) => { delete j.days[iso]; }); open = ""; renderCal(); cells.get(iso)?.focus({ preventScroll: true }); toast(`${shortDate(iso)} 기록을 지웠어요`); } }, "지우기")]
          : [h("button", { type: "button", class: "btn primary sm", onclick: () => {
              if (fresh.k !== "absent" && !spanOf(fresh).work) { toast("시작과 끝 시간을 확인해 주세요"); return; }
              edit((j) => { j.days[iso] = { ...fresh }; ownTerms(j, ym); }); open = ""; renderCal(); cells.get(iso)?.focus({ preventScroll: true }); say(`${spoken(iso, fresh)} 적었어요`); cells.get(iso)?.classList.add("just");
            } }, "적기"), close])));
    };
    fill();
    return box;
  }
  function renderCal(): void {
    monthB.textContent = monthLabel(ym);
    cells = new Map();
    const dates = datesOf(ym), lead = (dowOf(dates[0]) + 6) % 7, kids: HTMLElement[] = WEEK.map((i) => h("span", { class: `wg-dow${i === 0 ? " sun" : ""}`, "aria-hidden": "true" }, DOW[i]));
    for (let i = 0; i < lead; i++) kids.push(h("span"));
    dates.forEach((iso, n) => { const c = h("button", { type: "button", onclick: () => toggleDay(iso) }); cells.set(iso, c); kids.push(c); if ((n + lead) % 7 === 6 || n === dates.length - 1) kids.push(h("div", { class: "wg-slot", hidden: true })); });
    cal.replaceChildren(...kids);
    if (open) { let s = cells.get(open)?.nextElementSibling; while (s && !s.classList.contains("wg-slot")) s = s.nextElementSibling; s?.replaceWith(editor(open)); }
    drawCells();
  }

  /* 요일로 한 번에 채우기 */
  const pickDow = new Set<number>(); let bulk = { s: "10:00", e: "15:00", b: "30" };
  const fromIn = h("input", { class: "input", type: "date" }), bulkBox = h("div");
  /** 채운 날과 그때 넣은 값 — 되돌릴 때 그 뒤에 고친 날은 지우지 않아요 */
  let undo = new Map<string, string>();
  /** 요일마다 시간을 달리해 나눠 채워도 1주에 정한 시간이 합쳐지게, 요일별 분과 저절로 적은 값을 기억해요 */
  let dowMin = new Map<number, number>(), autoWeek = "", back = { dowMin, autoWeek };
  function bulkReset(): void { undo = new Map(); dowMin = new Map(); autoWeek = ""; }
  const undoBtn = h("button", { type: "button", class: "btn ghost sm", onclick: () => {
    let n = 0;
    edit((j, t) => {
      for (const [d, was] of undo) if (JSON.stringify(j.days[d]) === was) { delete j.days[d]; n++; }
      if (autoWeek !== back.autoWeek && t().week === autoWeek) t().week = back.autoWeek;
    });
    ({ dowMin, autoWeek } = back); const kept = undo.size - n; undo = new Map(); undoBtn.hidden = true;
    if (open) { open = ""; renderCal(); }
    toast(`채운 ${n}일을 되돌렸어요${kept ? `. 그 뒤에 고친 ${kept}일은 두었어요` : ""}`); focusIfLost(fillBtn);
  } }, "채운 날 되돌리기");
  const fillBtn = h("button", { type: "button", class: "btn sm", onclick: () => {
    if (!pickDow.size) { toast("일하는 요일을 골라 주세요"); return; }
    const w = spanOf(bulk).work; if (!w) { toast("시작과 끝 시간을 확인해 주세요"); return; }
    let days: string[] = [], week = "";
    edit((j, t) => {
      days = fillDays(j, ym, [...pickDow], bulk, isDate(fromIn.value) ? fromIn.value : "");
      if (!days.length) return;
      back = { dowMin: new Map(dowMin), autoWeek }; undo = new Map(days.map((d) => [d, JSON.stringify(j.days[d])]));
      for (const d of days) dowMin.set(dowOf(d), w);
      const cur = t().week, all = minHours(Math.min([...dowMin.values()].reduce((a, b) => a + b, 0), 99 * 60));
      if (!cur || cur === autoWeek) { t().week = autoWeek = all; week = `. 1주에 정한 시간은 ${all}시간으로 적었어요`; } else if (cur !== all) week = `. 1주에 정한 시간은 ${cur}시간 그대로예요`;
    });
    if (days.length) undoBtn.hidden = false;
    if (open) { open = ""; renderCal(); }
    toast(days.length ? `${days.length}일을 채웠어요${week}` : "채울 빈 날이 없어요");
  } }, "빈 날에 채우기");
  function renderBulk(): void {
    fromIn.value = `${ym}-01`; undoBtn.hidden = !undo.size;
    bulkBox.replaceChildren(h("div", { class: "lb-checks", role: "group", "aria-label": "일하는 요일" }, WEEK.map((i) => { const c = h("input", { type: "checkbox", "aria-label": `${DOW[i]}요일` }); c.checked = pickDow.has(i); c.addEventListener("change", () => { if (c.checked) pickDow.add(i); else pickDow.delete(i); }); return h("label", { class: "check-row" }, c, h("span", { "aria-hidden": "true" }, DOW[i])); })),
      timeRow("요일로 채울 ", bulk, (p) => { bulk = { ...bulk, ...p }; }));
  }
  const calPanel = panel("일한 날", monthRow, h("p", { class: "hint", style: "margin:10px 0 12px" }, "날짜를 누르고 시간을 적어요. 아직 오지 않은 날을 적으면 한 달 예상 금액에 들어가요."), cal,
    h("details", { class: "est-more" }, h("summary", {}, "요일로 한 번에 채우기"), bulkBox, h("label", { class: "est-f wg-from" }, h("span", {}, "이 날부터"), fromIn), h("div", { class: "row wg-jobs" }, fillBtn, undoBtn)));

  /* ───── 계산 ───── */
  const lines = h("dl", { class: "est-total lb-lines" }), soFar = note(), gapNote = note("wg-gap");
  const weekBox = h("div"), weekMore = h("details", { class: "est-more" }, h("summary", {}, "주휴수당 넣는 주 고르기"), h("p", { class: "hint", style: "margin:0" }, "일한 주 가운데 결근을 적지 않은 주에 넣어요. 다르면 바꿔 주세요."), weekBox);
  const sumPanel = panel("이 달 급여", lines, soFar, weekMore, grid(T("extra", "그 밖의 수당(원)", { money: true, ph: "0", max: 14 }), T("got", "실제로 받은 금액(원)", { money: true, ph: "0", max: 14 })), gapNote);

  /* ───── 백업 ───── */
  const fileIn = h("input", { type: "file", accept: ".json,application/json", class: "sr", tabindex: "-1", "aria-hidden": "true" });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files?.[0]; fileIn.value = "";
    if (!f) return;
    err.hide();
    const add = f.size < 5_000_000 ? readBook(await f.text().catch(() => "")) : null;
    if (!add) { toast("근무 기록 백업 파일이 아니에요"); return; }
    pull();
    const r = mergeBook(book, add);
    if (!writePref(PREF.wageBook, JSON.stringify(book))) noStore = true;
    renderAll();
    toast(r.left ? `${r.days}일을 더했어요. 일하는 곳은 ${MAX_JOBS}곳까지라 ${r.left}곳은 넣지 못했어요` : r.days ? `${r.days}일을 더했어요` : "새로 더할 날이 없어요");
  });
  const saveFile = h("button", { type: "button", class: "btn sm", onclick: () => download(new Blob([JSON.stringify(book)], { type: "application/json" }), `근무기록_백업_${today()}.json`) }, "백업 파일 받기");
  const keepPanel = h("details", { class: "panel" }, h("summary", {}, h("h2", {}, "기록 보관")),
    h("p", { class: "hint", style: "margin:0 0 12px" }, "적은 내용은 이 브라우저에 저장돼요. 사이트 데이터를 지우면 같이 지워지고, 아이폰 Safari는 7일 넘게 열지 않은 사이트의 저장 내용을 지울 수 있어요. 달마다 PDF나 백업 파일을 받아 두세요."),
    h("div", { class: "row" }, saveFile, h("button", { type: "button", class: "btn sm", onclick: () => fileIn.click() }, "백업 파일 불러오기")), fileIn);

  /* ───── 미리보기 · 아래 줄 ───── */
  const sheets = h("div", { class: "est-sheets", role: "img" }), preview = h("div", { class: "est-side" }, h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "미리보기")), sheets));
  let drawT = 0;
  const schedule = () => { clearTimeout(drawT); drawT = window.setTimeout(draw, 160); };
  function draw(): void {
    if (gone) return;
    const pages = layoutWage(job(), ym, measure, today());
    while (sheets.children.length > pages.length) sheets.lastElementChild?.remove();
    while (sheets.children.length < pages.length) sheets.append(h("canvas"));
    const scale = ((sheets.clientWidth || 320) * Math.min(2.5, Math.max(1.5, devicePixelRatio || 1))) / PAGE_W;
    pages.forEach((p, i) => paint(sheets.children[i] as HTMLCanvasElement, p, scale));
    sheets.setAttribute("aria-label", `${WAGE_TITLE} 미리보기 ${pages.length}쪽`);
    void ensureFont(pages).then((loaded) => { if (loaded && !gone) schedule(); });
  }
  const barK = h("span"), barV = h("b"), go = h("button", { type: "button", class: "btn primary", onclick: run }, "PDF 만들기");
  const bar = stickyActions(h("div", { class: "est-bar" }, h("span", { class: "est-bar-sum" }, barK, barV), previewButton(preview), go));
  root.append(h("div", { class: "est lb wg" }, h("div", { class: "est-form" }, jobPanel, termPanel, calPanel, sumPanel, keepPanel, bar, err.el, prog.el, out), preview));

  function renderAll(): void { renderCal(); renderBulk(); changed(); }
  /** 칸이 바뀔 때마다: 지난 결과를 치우고 계산 · 달력 · 미리보기를 고쳐요 */
  function changed(): void {
    if (busy) { gen++; busy = false; prog.hide(); }
    out.replaceChildren(); err.hide();
    const j = job(), t = terms(), now = today(), wage = Number(t.wage) || 0;
    sum = wageOf(j, ym);
    syncs.forEach((f) => f()); dedSeg.setValue(t.ded); drawCells();
    jobPick.hidden = book.jobs.length < 2; addJob.disabled = book.jobs.length >= MAX_JOBS; delJob.hidden = !jobFilled(j);
    jobSel.replaceChildren(...book.jobs.map((x) => h("option", { value: x.id }, jobName(x)))); jobSel.value = j.id;
    const others = book.jobs.map((x) => wageOf(x, ym));
    setNote(allNote, [book.jobs.length > 1 && !others.some((x) => x.missing.length) && `${monthLabel(ym)} ${book.jobs.length}곳 합계 ${won(others.reduce((a, x) => a + x.net, 0))}원`]);

    termSum.textContent = wage ? `시급 ${won(wage)}원${t.week ? ` · 1주 ${hm(hoursMin(t.week))}` : ""}` : "시급을 적어 주세요";
    const low = belowMin(wage, `${ym}-01`, `${ym}-28`);
    setNote(wageNote, [low && `${low.year}년 최저임금 ${won(low.min)}원보다 ${won(low.min - wage)}원 낮아요.`, !ratesOf(ym) && `${ym.slice(0, 4)}년 최저임금과 보험료율은 넣지 않았어요.`]);
    setNote(weekNote, [!sum.week ? "1주에 정한 시간은 계약서에 적힌 시간이에요. 적으면 주휴수당을 계산해요." : sum.rest ? `주휴수당은 한 주에 ${hm(sum.rest)} 치예요${wage ? `(${won(Math.ceil((wage * sum.rest) / 60))}원)` : ""}.` : "1주에 정한 시간이 15시간 미만이면 주휴수당이 없어요(근로기준법 제18조제3항).", sum.rest > 0 && REST_ABSENT_NOTE]);
    const due = { month: ym, payDate: t.payDate };
    dedSeg.lastElementChild!.textContent = bizPct(paidOn(due)); payDayBox.hidden = t.ded !== "biz";
    dedHint.textContent = t.ded === "biz" ? bizNote(due, PAY_DAY) : DED_HINT[t.ded]; insBox.hidden = t.ded !== "ins";
    if (t.ded === "ins") {
      const auto = wageOf({ ...j, months: { ...j.months, [ym]: { ...t, ovr: { np: "", hi: t.ovr.hi, lt: "", ei: "", it: t.ovr.it, lit: "" } } } }, ym), autoHi = wageOf({ ...j, months: { ...j.months, [ym]: { ...t, ovr: { ...t.ovr, hi: "" } } } }, ym);
      OV.forEach(([k, , g]) => { const off = !!g && !t.ins[g], a = (k === "hi" ? autoHi : auto).cuts.find((c) => c.key === k)?.amount; ovIn[k].disabled = off; ovIn[k].placeholder = off || a === null ? "" : won(a ?? 0); });
    }
    setNote(insNote, [sum.missing.length > 0 && `${monthLabel(ym)}에 쓰는 ${sum.missing.join(", ")} 보험료율은 확인하지 못했어요. 명세서에 적힌 금액을 적거나, 가입하지 않았으면 꺼 주세요.`]);

    const known = !sum.missing.length, pair = (k: string, how: string, v: string) => h("div", {}, h("dt", {}, k, how ? h("small", {}, how) : null), h("dd", {}, v));
    lines.replaceChildren(...sum.lines.map((l) => pair(l.name, l.how, `${won(l.amount)}원`)), ...(sum.cuts.length ? [pair("받기 전 합계", "", `${won(sum.gross)}원`)] : []),
      ...sum.cuts.map((c) => pair(c.name, c.amount === null ? "" : c.how, c.amount === null ? "적어 주세요" : `−${won(c.amount)}원`)), pair("계산한 실수령액", `${sum.dayCount}일 · ${hm(sum.work)}`, known ? `${won(sum.net)}원` : "—"));
    const ahead = now.startsWith(ym) && Object.keys(j.days).some((d) => d.startsWith(ym) && d > now && worked(j.days[d]));
    if (ahead && known) { const a = wageOf(j, ym, now); setNote(soFar, [`위 금액은 앞으로 적어 둔 날까지 더한 예상이에요. 오늘까지는 ${a.dayCount}일, ${won(a.net)}원이에요.`]); } else setNote(soFar, []);
    weekMore.hidden = !sum.rest || !sum.weeks.length;
    // 누른 칸의 초점이 풀리지 않게, 주가 바뀌었을 때만 새로 그려요
    const keys = sum.weeks.map((w) => w.rest).join();
    if (weekBox.dataset.keys !== keys) { weekBox.dataset.keys = keys; weekBox.replaceChildren(...sum.weeks.map((w) => { const c = h("input", { type: "checkbox" }); c.addEventListener("change", () => edit((x) => { const auto = sum.weeks.find((q) => q.key === w.key)?.auto; if (c.checked === auto) delete x.weeks[w.key]; else x.weeks[w.key] = c.checked; })); return h("label", { class: "check-row" }, c, h("span", {}, `${shortDate(w.from)}~${shortDate(w.to)}`)); })); }
    sum.weeks.forEach((w, i) => { (weekBox.children[i].querySelector("input") as HTMLInputElement).checked = w.on; });
    const g = gapOf(t, sum);
    setNote(gapNote, [g && (g.gap ? `받은 금액이 계산보다 ${won(Math.abs(g.gap))}원 ${g.gap < 0 ? "적어요" : "많아요"}.${g.same ? ` ${g.same}${g.same === "공제 합계" ? "와" : "과"} 같은 금액이에요.` : ""}` : "받은 금액과 계산이 같아요."), g && g.gap !== 0 && "근무 시간, 쉬는 시간, 떼는 돈이 명세서와 같은지 견줘 보세요."]);

    const need = !wage ? "시급을 적어 주세요" : !sum.gross ? "일한 날을 적어 주세요" : !known ? `${sum.missing[0]}을 적어 주세요` : "";
    go.disabled = !!need; go.textContent = need || "PDF 만들기";
    barK.textContent = ahead ? "이 달 예상 " : "이 달 "; barV.textContent = known ? `${won(sum.net)}원` : "—";
    schedule();
  }

  async function run(): Promise<void> {
    if (busy) return;
    const g = ++gen;
    busy = true; go.disabled = true; err.hide(); out.replaceChildren();
    try {
      prog.set(null, "PDF 만드는 중…");
      await ensureFont(layoutWage(job(), ym, measure, today()));
      if (g !== gen) return;
      const pages = layoutWage(job(), ym, measure, today()), bytes = await sheetPdf(pages, () => g !== gen);
      if (!bytes) return;
      const name = `${safeName([WAGE_TITLE, job().name.trim(), ym].filter(Boolean).join("_"))}.pdf`, blob = new Blob([bytes], { type: "application/pdf" }), file = new File([blob], name, { type: "application/pdf" });
      const box = h("div", { class: "result", id: "result" }, h("h2", {}, icon("ok"), `${monthLabel(ym)} ${WAGE_TITLE} PDF를 만들었어요`), resultItem({ name, blob, extra: `${pages.length}쪽` }));
      let can = false;
      try { can = mayShare(1) && navigator.canShare({ files: [file] }); } catch { /* 공유를 못 하는 브라우저 */ }
      if (can) box.append(h("div", { class: "row", style: "margin-top:10px" }, h("button", { type: "button", class: "btn", onclick: once(async () => { if (await shareFiles([file]) === "failed") toast("공유하지 못했어요. 내려받아서 보내 주세요."); }) }, "카톡 등으로 보내기")));
      out.replaceChildren(box);
    } catch (e) { if (g === gen) err.show(errMsg(e)); }
    finally { if (g === gen) { busy = false; prog.hide(); go.disabled = false; } }
  }

  // 다른 탭에서 적은 것 받기
  const fresh = () => { const was = JSON.stringify(book.jobs); if (pull() && JSON.stringify(book.jobs) !== was) { open = ""; renderAll(); } };
  const onStore = (e: StorageEvent) => { if (e.key === PREF.wageBook || e.key === null) fresh(); }, onVis = () => { if (document.visibilityState === "visible") fresh(); };
  window.addEventListener("storage", onStore); document.addEventListener("visibilitychange", onVis);
  let lastW = 0;
  const ro = new ResizeObserver(() => { if (sheets.clientWidth !== lastW) { lastW = sheets.clientWidth; schedule(); } });
  ro.observe(sheets);
  termPanel.open = !terms().wage;
  renderAll();
  return { unmount: () => { gone = true; gen++; clearTimeout(drawT); ro.disconnect(); window.removeEventListener("storage", onStore); document.removeEventListener("visibilitychange", onVis); } };
}
