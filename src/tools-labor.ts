// 알바 근로계약서 · 임금명세서(12-22). 견적서(tools-estimate.ts)와 같은 방식: 칸을 채우면 A4 로 그려 PDF 로 만들고, 이 기기 안에서만 돌아요.
//  - 계산 · 배치는 labor-lib.ts, 법정 값(최저임금 · 보험료율)은 labor-rates.ts, 그리기 · PDF 는 sheet.ts.
//  - 명세서의 날짜는 '요일별로 정한 시간'에서 저절로 채워지고, 다르게 일한 날만 고쳐요(고친 날만 저장해요 — 31일치 칸을 펼치지 않게).
//  - 저장: 저장한 문서 · 쓰던 문서 · 사업장 정보를 localStorage 에 둬요(처리방침 '이 브라우저에 기억하는 것').
import { h, stickyActions, previewButton, icon, iconBtn, progress, alertBox, errMsg, resultItem, seg, focusIfLost, once, toast, say } from "./ui.js";
import { holdTaps } from "./tap.js";
import { kstDateLabel, safeName } from "./lib.js";
import { measure, paint, ensureFont, sheetPdf } from "./sheet.js";
import { mayShare, shareFiles } from "./hwp-export-ui.js";
import { PREF, readPref, writePref } from "./prefs.js";
import { draftSlot, rescued, watchDraft } from "./draft.js";
import { PAGE_W, commas, priceText, tooLong, INT_MAX, won } from "./estimate-lib.js";
import { LAW, ratesOf } from "./labor-rates.js";
import {
  layoutLabor, bizNote, bizPct, paidOn, payOf, weekMin, restMin, belowMin, dayOf, worked, spanOf, hm, datesOf, mondayOf, dowOf, shiftMonth, moveMonthDay, monthLabel, shortDate, isMinor, breakText,
  readLabor, readSaved, readBoss, emptyLabor, emptyBoss, emptyOvr, laborFilled, payStartFrom, TITLES, DOW, WEEK, CINS, KIND_LABEL, MAX_EXTRA,
  type Deduct, type Extra, type Ins, type Kind, type Labor, type LaborType, type Ovr, type PaySum, type Saved,
} from "./labor-lib.js";
import type { Mounted } from "./app.js";

const today = (): string => kstDateLabel().replace(/\./g, "-");
const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const NO_STORE = "이 브라우저에 저장하지 못했어요. 시크릿 창이거나 저장 공간이 가득 찼을 수 있어요. PDF로 받아 두세요.";
const DED_HINT: Record<Exclude<Deduct, "biz">, string> = {
  none: "떼는 금액 없이 지급액만 나와요.",
  ins: "보험료는 이 달 과세 지급액으로 계산한 근로자 몫이에요. 고지서 금액과 다르면 고지서대로 고쳐 적어 주세요.",
};
const readDocs = (): Saved[] => readSaved(readPref(PREF.laborDocs));
function readJson(k: string): unknown { try { return JSON.parse(readPref(k) || "null"); } catch { return null; } }

export function mountLabor(root: HTMLElement): Mounted {
  let me = readBoss(readJson(PREF.laborMe));
  const fresh = (type: LaborType): Labor => emptyLabor(newId(), type, today(), me);
  const draft = readLabor(readJson(PREF.laborDraft));
  let doc = draft && laborFilled(draft) ? draft : fresh(draft?.type || "contract");
  let gen = 0, busy = false, warned = false, gone = false, sum: PaySum = payOf(doc);
  const err = alertBox(), prog = progress(), out = h("div");

  /* ───── 저장 ───── */
  const slot = draftSlot<Labor>({
    key: PREF.laborDraft, now: () => doc, read: readLabor, filled: laborFilled,
    rescue: (d) => {
      const docs = readDocs(), old = readLabor(JSON.parse(JSON.stringify(d))), one = old && rescued(docs.map((x) => x.doc), old);
      if (!one) return;
      if (writePref(PREF.laborDocs, JSON.stringify([{ doc: one, at: Date.now() }, ...docs]))) { renderDocs(); toast("다른 창에서 쓰던 문서는 저장한 문서에 넣었어요"); }
    },
    adopt: (d) => { doc = d; fillForm(); changed(); slot.settle(); },
    fail: () => { if (!warned) { warned = true; toast("이 브라우저에는 저장이 안 돼요. 창을 닫으면 쓰던 내용이 사라져요"); } },
  });
  const keepDraft = slot.keep;
  const savedOne = () => readDocs().find((d) => d.doc.id === doc.id);
  const isSaved = () => { const s = savedOne(); return !!s && JSON.stringify(s.doc) === JSON.stringify(readLabor(doc)); };
  function store(): boolean {
    const ok = writePref(PREF.laborDocs, JSON.stringify([{ doc, at: Date.now() }, ...readDocs().filter((d) => d.doc.id !== doc.id)]));
    if (ok) renderDocs(); else err.show(NO_STORE);
    return ok;
  }
  /** 저장이 막힌 브라우저에서 PDF 로 받아 둔 내용 — 이대로면 저장이 안 돼도 다른 문서로 넘어가요 */
  let pdfOf = "";
  const leaveCurrent = (): boolean => !laborFilled(doc) || isSaved() || pdfOf === JSON.stringify(doc) || store();
  function open(next: Labor, msg: string): void {
    doc = next; keepDraft(); fillForm(); changed(); toast(msg);
    form.scrollIntoView({ block: "start" }); holdTaps();
  }
  /** 계약서의 사람 · 시급 · 시간으로 새 명세서를 써요 */
  const payFrom = (d: Labor): Labor => { const f = fresh("pay"); return { ...structuredClone(d), id: f.id, type: "pay", start: payStartFrom(d), month: f.month, payDate: f.payDate, days: {}, weeks: {}, ovr: emptyOvr(), memo: "" }; };
  const nextPay = (d: Labor, n = 1): Labor => ({ ...structuredClone(d), id: newId(), month: shiftMonth(d.month, n), payDate: moveMonthDay(d.payDate, n), days: {}, weeks: {}, ovr: emptyOvr(), cuts: [] }); // 가불금 같은 공제는 그달만

  /* ───── 칸 ───── */
  const syncs: (() => void)[] = [];
  interface FieldOpt { ph?: string; max?: number; mode?: string; cls?: string; fmt?: (s: string) => string; type?: string; money?: boolean; after?: HTMLElement }
  function field(label: string, get: () => string, set: (v: string) => void, o: FieldOpt = {}): HTMLLabelElement {
    const inp = h("input", { class: `input${o.money ? " est-num" : ""}`, type: o.type || "text", placeholder: o.ph, maxlength: String(o.max ?? 60), inputmode: o.money ? "numeric" : o.mode, autocomplete: "off", enterkeyhint: "next" });
    const show = () => (o.money && get() ? commas(get()) : get());
    inp.addEventListener("input", () => {
      if (o.money && tooLong(inp.value, "price")) { inp.value = get(); toast(`금액은 ${INT_MAX.price}자리까지 적을 수 있어요`); return; }
      set(o.money ? priceText(inp.value) : o.fmt ? o.fmt(inp.value) : inp.value); changed(); });
    if (o.money) { inp.addEventListener("focus", () => { inp.value = get(); inp.select(); }); inp.addEventListener("blur", () => { inp.value = show(); }); }
    else inp.addEventListener("change", () => { if (inp.value !== get()) inp.value = get(); });
    syncs.push(() => { inp.value = show(); });
    inp.value = show();
    return h("label", { class: `est-f ${o.cls || ""}` }, h("span", {}, label), inp, o.after);
  }
  function check(label: string, get: () => boolean, set: (v: boolean) => void): HTMLLabelElement {
    const c = h("input", { type: "checkbox" });
    c.addEventListener("change", () => { set(c.checked); changed(); });
    syncs.push(() => { c.checked = get(); });
    c.checked = get();
    return h("label", { class: "check-row" }, c, h("span", {}, label));
  }
  function select<T extends string | number>(opts: [T, string][], get: () => T, set: (v: T) => void, label: string): HTMLSelectElement {
    const s = h("select", { class: "input", "aria-label": label }, opts.map(([v, t]) => h("option", { value: String(v) }, t)));
    s.addEventListener("change", () => { set(opts[s.selectedIndex][0]); });
    s.value = String(get());
    return s;
  }
  const panel = (title: string, ...kids: (Node | string)[]) => h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, title)), ...kids);
  const grid = (...kids: Node[]) => h("div", { class: "est-grid" }, ...kids);
  const note = () => h("p", { class: "lb-note", role: "status" });

  /* ───── 문서 ───── */
  const typeSeg = seg<LaborType>([{ value: "contract", label: "근로계약서" }, { value: "pay", label: "임금명세서" }], doc.type, switchType);
  const typeHint = h("div", { class: "hint" });
  function switchType(t: LaborType): void {
    if (t === doc.type) return;
    const from = doc.type;
    if (laborFilled(doc)) {
      // 두 문서는 따로예요 — 쓰던 것을 저장해 두고, 사람 · 시급 · 시간만 이어받아요
      if (!leaveCurrent()) { typeSeg.setValue(from); return; }
      doc = t === "pay" ? payFrom(doc) : { ...structuredClone(doc), id: newId(), type: "contract", sign: today(), start: doc.start || today(), days: {}, weeks: {}, memo: "" };
      toast(`${TITLES[from]}는 저장 목록에 있어요. 같은 사람으로 ${TITLES[t]}를 써요`);
    } else doc = fresh(t);
    fillForm(); changed();
  }
  const docPanel = h("div", { class: "panel" }, h("div", { class: "row est-type" }, typeSeg), typeHint);

  const w = <K extends keyof Labor["w"]>(k: K, label: string, o: FieldOpt = {}) => field(label, () => doc.w[k], (v) => { doc.w[k] = v; }, o);
  const whoNote = note();
  const whoPanel = panel("일하는 사람", grid(w("name", "이름"), w("birth", "생년월일", { type: "date" }), w("tel", "연락처", { mode: "tel", max: 30 }), w("addr", "주소", { max: 100 })), whoNote);

  /* ───── 시급 · 시간 ───── */
  const wageNote = note(), hoursNote = note();
  const schedBox = h("div", { class: "lb-sched" });
  const timeIn = (label: string, value: string, set: (v: string) => void) => { const i = h("input", { class: "input", type: "time", "aria-label": label }); i.value = value; i.addEventListener("input", () => { set(i.value); changed(); }); return i; };
  const breakIn = (label: string, value: string, set: (v: string) => void) => {
    const i = h("input", { class: "input est-num", type: "text", inputmode: "numeric", maxlength: "4", "aria-label": label, autocomplete: "off" }); i.value = value;
    i.addEventListener("focus", () => i.select()); i.addEventListener("input", () => { set(breakText(i.value) || "0"); changed(); }); i.addEventListener("blur", () => { i.value = breakText(i.value) || "0"; }); return i;
  };
  function renderSched(): void {
    schedBox.replaceChildren(...WEEK.map((i) => {
      const x = doc.sched[i], D = `${DOW[i]}요일`;
      const box = h("input", { type: "checkbox" }); box.checked = x.on;
      box.addEventListener("change", () => {
        x.on = box.checked;
        // 새로 켠 요일은 먼저 적은 요일의 시간을 그대로 받아요
        if (x.on && !x.s && !x.e) { const src = WEEK.map((k) => doc.sched[k]).find((k) => k !== x && k.on && k.s && k.e) ?? { s: "10:00", e: "15:00", b: "30" }; Object.assign(x, { s: src.s, e: src.e, b: src.b }); }
        renderSched(); changed();
        focusIfLost(schedBox.children[WEEK.indexOf(i)].querySelector("input"));
      });
      return h("div", { class: `lb-day${x.on ? "" : " off"}`, role: "group", "aria-label": D },
        h("label", { class: "check-row" }, box, h("span", {}, DOW[i], h("span", { class: "sr" }, "요일 근무"))),
        x.on ? [timeIn(`${D} 시작`, x.s, (v) => { x.s = v; }), h("span", { class: "lb-til", "aria-hidden": "true" }, "~"), timeIn(`${D} 끝`, x.e, (v) => { x.e = v; }), h("label", { class: "lb-brk" }, h("em", { "aria-hidden": "true" }, "쉬는 시간"), breakIn(`${D} 쉬는 시간(분)`, x.b, (v) => { x.b = v; }), h("span", { "aria-hidden": "true" }, "분"))] : h("span", { class: "lb-off" }, "쉬는 날"));
    }));
  }
  const restSel = select(WEEK.map((i) => [i, `${DOW[i]}요일`] as [number, string]), () => doc.holiday, (v) => { doc.holiday = v; changed(); }, "주휴일");
  syncs.push(() => { restSel.value = String(doc.holiday); });
  const workPanel = panel("시급과 근로시간",
    grid(field("시급(원)", () => doc.wage, (v) => { doc.wage = v; }, { money: true, ph: "0", max: 14 }), h("label", { class: "est-f" }, h("span", {}, "주휴일"), restSel)), wageNote,
    check("상시 근로자 5명 이상 사업장", () => doc.five, (v) => { doc.five = v; }),
    h("p", { class: "hint", style: "margin:0 0 14px" }, "5명 이상이면 연장 · 야간 · 휴일근로에 50%를 더해 계산해요."),
    h("div", { class: "lb-cap" }, h("b", {}, "요일별 시간"), h("span", { class: "lb-capn" }, "마지막 칸은 쉬는 시간(분)")), schedBox, hoursNote);

  /* ───── 계약 조건 ───── */
  const insRow = h("div", { class: "lb-checks" }, CINS.map((c) => check(c, () => doc.cins.includes(c), (v) => { doc.cins = CINS.filter((k) => (k === c ? v : doc.cins.includes(k))); })));
  const waySeg = seg<Labor["payWay"]>([{ value: "bank", label: "계좌 입금" }, { value: "cash", label: "직접 지급" }], doc.payWay, (v) => { doc.payWay = v; changed(); });
  const termPanel = panel("계약 조건",
    grid(field("시작하는 날", () => doc.start, (v) => { doc.start = v; }, { type: "date" }), field("끝나는 날(없으면 빈칸)", () => doc.end, (v) => { doc.end = v; }, { type: "date" }),
      field("일하는 곳", () => doc.place, (v) => { doc.place = v; }, { ph: "예) 한빛분식 마포점", max: 100, cls: "wide" }), field("하는 일", () => doc.job, (v) => { doc.job = v; }, { ph: "예) 주방 보조와 홀 서빙", max: 100, cls: "wide" }),
      field("임금 지급일", () => doc.payDay, (v) => { doc.payDay = v; }, { ph: "매월 10일", max: 40 }), field("계약서 쓰는 날", () => doc.sign, (v) => { doc.sign = v; }, { type: "date" }),
      field("상여금", () => doc.bonus, (v) => { doc.bonus = v; }, { ph: "없음" }), field("그 밖의 수당", () => doc.allow, (v) => { doc.allow = v; }, { ph: "예) 식대 하루 5,000원", max: 80 })),
    h("div", { class: "opt", style: "margin-top:14px" }, h("span", { class: "lbl" }, "지급 방법"), waySeg),
    h("div", { class: "opt", style: "margin-top:14px" }, h("span", { class: "lbl" }, "가입하는 사회보험"), insRow));

  /* ───── 한 달 근무 ───── */
  const monthB = h("b", { "aria-live": "polite" });
  /** 다른 달로: 저장했거나 그 달에만 드는 것을 적은 문서는 저장해 두고 새 문서로 — 같은 문서의 달만 바꾸면 저장한 지난달 명세서를 덮어써요 */
  function goMonth(n: number): void {
    const month = shiftMonth(doc.month, n), was = monthLabel(doc.month), who = doc.w;
    const own = !!savedOne() || Object.keys(doc.days).length + Object.keys(doc.weeks).length + doc.cuts.length > 0 || Object.values(doc.ovr).some(Boolean);
    if (own && !leaveCurrent()) return;
    const had = who.name.trim() ? readDocs().find((x) => x.doc.type === "pay" && x.doc.month === month && x.doc.w.name === who.name && x.doc.w.birth === who.birth) : undefined;
    if (had) { doc = had.doc; toast(`저장한 ${monthLabel(month)} 명세서를 열었어요`); }
    else if (own) { doc = nextPay(doc, n); toast(`${was} 명세서는 저장 목록에 있어요`); }
    else { doc.month = month; doc.payDate = moveMonthDay(doc.payDate, n); } // 지급일이 지난달에 남으면 사업소득 세율이 틀려요
    keepDraft(); fillForm(); changed();
  }
  const monthRow = h("div", { class: "lb-month" }, h("button", { type: "button", class: "btn sm", "aria-label": "이전 달", onclick: () => goMonth(-1) }, "이전"), monthB, h("button", { type: "button", class: "btn sm", "aria-label": "다음 달", onclick: () => goMonth(1) }, "다음"));
  const daysBox = h("div", { class: "lb-days" });
  let opened = "";
  let dayUpd: (() => void)[] = [];
  const KIND_OPT: [Kind, string][] = [["work", "근무"], ["swap", "근무일을 바꿔 나온 날"], ["holiday", "휴일근무"], ["paid", "유급휴가 · 유급휴일"], ["rest", "쉼(결근 아님)"], ["absent", "결근"]];
  function dayRow(iso: string): HTMLElement {
    const planned = doc.sched[dowOf(iso)].on, body = h("div", { class: "lb-edit", hidden: opened !== iso || null });
    const text = h("span"), tag = h("small"), btn = h("button", { type: "button", class: "lb-row", "aria-expanded": String(opened === iso) }, h("b", {}, `${Number(iso.slice(8))}일 ${DOW[dowOf(iso)]}`), text, tag);
    const upd = () => {
      const x = dayOf(doc, iso), t = worked(x) && x ? spanOf(x).work : 0;
      text.textContent = !x ? "쉬는 날" : worked(x) ? (t ? `${x.s}~${x.e} · ${hm(t)}` : "시간을 적어 주세요") : KIND_LABEL[x.k];
      const extra = x?.k === "work" && !planned ? "추가 근무" : x?.k === "swap" || x?.k === "holiday" ? KIND_LABEL[x.k] : "";
      tag.textContent = extra || (doc.days[iso] ? "고침" : "");
      row.classList.toggle("off", !x || !worked(x)); row.classList.toggle("bad", x?.k === "absent");
    };
    const fillBody = () => {
      const x = dayOf(doc, iso), own = !!doc.days[iso];
      const edit = (p: Partial<NonNullable<typeof x>>) => { const cur = dayOf(doc, iso) ?? { k: "rest" as Kind, s: "", e: "", b: "0" }; doc.days[iso] = { ...cur, ...p }; };
      const kind = select<Kind | "">(planned || x ? KIND_OPT : [["", "쉬는 날"], ...KIND_OPT.slice(0, 3)], () => x?.k ?? "", (k) => {
        if (!k) delete doc.days[iso];
        else {
          const src = [doc.sched[dowOf(iso)], ...WEEK.map((i) => doc.sched[i])].find((q) => q.s && q.e);
          edit({ k, ...(!x?.s && src ? { s: src.s, e: src.e, b: src.b } : {}) });
        }
        fillBody(); changed();
        body.querySelector("select")?.focus();
      }, `${shortDate(iso)} 어떻게 일했는지`);
      body.replaceChildren(kind, ...(x && worked(x) ? [h("div", { class: "lb-times" }, timeIn(`${shortDate(iso)} 시작`, x.s, (v) => edit({ s: v })), h("span", { class: "lb-til", "aria-hidden": "true" }, "~"), timeIn(`${shortDate(iso)} 끝`, x.e, (v) => edit({ e: v })), h("label", { class: "lb-brk" }, h("em", { "aria-hidden": "true" }, "쉬는 시간"), breakIn(`${shortDate(iso)} 쉬는 시간(분)`, x.b, (v) => edit({ b: v })), h("span", { "aria-hidden": "true" }, "분")))] : []),
        ...(own ? [h("button", { type: "button", class: "btn ghost sm", onclick: () => { delete doc.days[iso]; fillBody(); changed(); say("정한 시간으로 되돌렸어요"); btn.focus(); } }, "정한 시간으로 되돌리기")] : []));
    };
    btn.addEventListener("click", () => {
      const on = opened !== iso;
      daysBox.querySelectorAll<HTMLElement>(".lb-edit").forEach((e) => { e.hidden = true; }); daysBox.querySelectorAll(".lb-row").forEach((e) => e.setAttribute("aria-expanded", "false"));
      opened = on ? iso : ""; if (on) fillBody(); body.hidden = !on; btn.setAttribute("aria-expanded", String(on));
    });
    if (opened === iso) fillBody();
    const row = h("div", { class: "lb-date" }, btn, body);
    dayUpd.push(upd);
    return row;
  }
  function renderDays(): void {
    dayUpd = [];
    monthB.textContent = monthLabel(doc.month);
    const by = new Map<string, string[]>();
    for (const iso of datesOf(doc.month)) { const k = mondayOf(iso); by.set(k, [...(by.get(k) ?? []), iso]); }
    daysBox.replaceChildren(...[...by].map(([key, list], n) => {
      const c = h("input", { type: "checkbox" }), txt = h("span"), lab = h("label", { class: "check-row lb-rest" }, c, txt);
      c.addEventListener("change", () => { const auto = sum.weeks.find((x) => x.key === key)?.auto; if (c.checked === auto) delete doc.weeks[key]; else doc.weeks[key] = c.checked; changed(); });
      dayUpd.push(() => {
        const r = sum.weeks.find((x) => x.key === key);
        c.checked = !!r?.on; c.disabled = !r || !sum.rest; lab.classList.toggle("dim", c.disabled);
        txt.textContent = !r ? `주휴일(${DOW[doc.holiday]}요일)이 다른 달이라 그 달 명세서에 넣어요` : !sum.rest ? "주휴수당 없음" : `주휴수당 ${hm(sum.rest)}${r.cross && r.on ? " (지난달에 결근했으면 꺼 주세요)" : ""}`;
      });
      return h("div", { class: "lb-week", role: "group", "aria-label": `${n + 1}번째 주` }, h("div", { class: "lb-weekhead" }, `${shortDate(list[0])}~${shortDate(list[list.length - 1])}`), ...list.map(dayRow), lab);
    }));
  }
  const monthPanel = panel("한 달 근무",
    monthRow, h("p", { class: "hint", style: "margin:10px 0 12px" }, "요일별 시간대로 채워져 있어요. 다르게 일한 날만 눌러서 고쳐 주세요."), daysBox,
    h("details", { class: "est-more" }, h("summary", {}, "일을 시작하거나 그만둔 달"), grid(field("일 시작한 날", () => doc.start, (v) => { doc.start = v; }, { type: "date" }), field("마지막으로 일한 날", () => doc.end, (v) => { doc.end = v; }, { type: "date" }))));

  /* ───── 지급 · 공제 ───── */
  const extraList = (key: "extras" | "cuts", ph: string, addLabel: string) => {
    const box = h("div", { class: "lb-extras" }), addB = h("button", { type: "button", class: "btn sm", onclick: () => { doc[key].push({ name: "", amt: "", free: false }); draw2(); changed(); box.lastElementChild?.querySelector("input")?.focus(); } }, addLabel);
    const one = (x: Extra, i: number) => h("div", { class: "lb-extra", role: "group", "aria-label": `${i + 1}번째` },
      loose(() => field("이름", () => x.name, (v) => { x.name = v; }, { ph, max: 30 })), loose(() => field("금액(원)", () => x.amt, (v) => { x.amt = v; }, { money: true, ph: "0", max: 14 })),
      iconBtn("x", `${i + 1}번째 줄 빼기`, () => { doc[key].splice(i, 1); draw2(); changed(); holdTaps(); focusIfLost(addB); }, "danger"),
      key === "extras" ? loose(() => check("비과세", () => x.free, (v) => { x.free = v; })) : null);
    const draw2 = () => { box.replaceChildren(...doc[key].map(one)); addB.disabled = doc[key].length >= MAX_EXTRA; };
    syncs.push(draw2);
    return h("div", {}, box, addB);
  };
  /** 다시 그리는 줄의 칸은 syncs 에 쌓지 않아요 */
  function loose<T>(make: () => T): T { const n = syncs.length, r = make(); syncs.length = n; return r; }
  const payLines = h("dl", { class: "est-total lb-lines" });
  const payPanel = panel("지급", grid(field("임금 지급일", () => doc.payDate, (v) => { doc.payDate = v; }, { type: "date" })), payLines, extraList("extras", "예) 식대, 교통비", "수당 더하기"));

  const dedHint = h("div", { class: "hint" });
  const dedSeg = seg<Deduct>([{ value: "none", label: "없음" }, { value: "ins", label: "4대보험" }, { value: "biz", label: bizPct(paidOn(doc)) }], doc.ded, (v) => { doc.ded = v; changed(); });
  const OV: [Ovr, string, Ins | null][] = [["np", "국민연금", "np"], ["hi", "건강보험", "hi"], ["lt", "장기요양보험", "hi"], ["ei", "고용보험", "ei"], ["it", "소득세", null], ["lit", "지방소득세", null]];
  const ovIn = {} as Record<Ovr, HTMLInputElement>;
  const insBox = h("div", {}, h("div", { class: "lb-checks" }, check("국민연금", () => doc.ins.np, (v) => { doc.ins.np = v; }), check("건강보험 · 장기요양", () => doc.ins.hi, (v) => { doc.ins.hi = v; }), check("고용보험", () => doc.ins.ei, (v) => { doc.ins.ei = v; })),
    grid(...OV.map(([k, label]) => { const f = field(label, () => doc.ovr[k], (v) => { doc.ovr[k] = v; }, { money: true, max: 14 }); ovIn[k] = f.querySelector("input") as HTMLInputElement; return f; })),
    h("p", { class: "hint" }, "흐린 숫자는 계산한 금액이고, 적으면 적은 금액이 들어가요. 소득세는 간이세액표나 일용근로 계산에 따라 직접 적어요."));
  const insNote = note();
  const cutLines = h("dl", { class: "est-total lb-lines" });
  const cutPanel = panel("공제", h("div", { class: "opt est-vat" }, dedSeg, dedHint), insNote, insBox, cutLines, extraList("cuts", "예) 가불금", "공제 더하기"));

  /* ───── 사업장 ───── */
  // 고친 칸만 바꿔요 — 옛 문서를 열어 한 칸 고쳤다고 지금 사업장 정보가 옛 값으로 돌아가지 않게
  const saveMe = (...keys: (keyof Labor["me"])[]) => { me = { ...(readPref(PREF.laborMe) === null ? me : readBoss(readJson(PREF.laborMe))), ...Object.fromEntries(keys.map((k) => [k, doc.me[k]])) }; writePref(PREF.laborMe, JSON.stringify(me)); meTitle(); };
  const mine = <K extends keyof Labor["me"]>(k: K, label: string, o: FieldOpt = {}) => field(label, () => doc.me[k], (v) => { doc.me[k] = v; saveMe(k); }, o);
  const meSum = h("span", { class: "est-sum" }), meTitle = () => { meSum.textContent = doc.me.name || "아직 적지 않았어요"; };
  const wipeMe = h("button", { type: "button", class: "btn ghost sm", style: "margin-top:12px" }, "사업장 정보 비우기");
  let wipeArmed = 0;
  const wipeRest = () => { clearTimeout(wipeArmed); wipeArmed = 0; wipeMe.textContent = "사업장 정보 비우기"; wipeMe.classList.remove("est-sure"); };
  wipeMe.addEventListener("click", () => {
    if (!wipeArmed) { wipeMe.textContent = "정말 비울까요?"; wipeMe.classList.add("est-sure"); wipeArmed = window.setTimeout(wipeRest, 4000); return; }
    wipeRest(); doc.me = emptyBoss(); saveMe("name", "ceo", "tel", "addr"); fillForm(); changed(); toast("사업장 정보를 비웠어요");
  });
  const mePanel = h("details", { class: "panel est-me", open: !doc.me.name || null }, h("summary", {}, h("h2", {}, "사업장"), meSum),
    h("p", { class: "hint", style: "margin:0 0 12px" }, "한 번 적으면 다음 문서에도 들어가요."),
    grid(mine("name", "사업체 이름"), mine("ceo", "대표자"), mine("tel", "전화", { mode: "tel", max: 30 }), mine("addr", "주소", { max: 100 })),
    wipeMe);
  syncs.push(meTitle);

  const memo = h("textarea", { class: "input est-memo", rows: "3", maxlength: "1000" }), memoLabel = h("span");
  memo.addEventListener("input", () => { doc.memo = memo.value; changed(); });
  syncs.push(() => { memo.value = doc.memo; });
  const memoPanel = h("div", { class: "panel" }, h("label", { class: "est-f" }, memoLabel, memo));

  /* ───── 저장 목록 ───── */
  const docsBox = h("div"), docsCount = h("span", { class: "est-sum" });
  const docsPanel = h("details", { class: "panel est-docs" }, h("summary", {}, h("h2", {}, "저장한 문서"), docsCount), docsBox);
  const labelOf = (d: Labor) => `${TITLES[d.type]} · ${d.w.name || "이름 없음"}`;
  function renderDocs(): void {
    const docs = readDocs();
    docsCount.textContent = docs.length ? `${docs.length}개` : "아직 없어요";
    docsBox.replaceChildren(...(docs.length ? docs.map(({ doc: d }) => {
      const label = labelOf(d) + (d.type === "pay" ? ` ${monthLabel(d.month)}` : "");
      const del = h("button", { type: "button", class: "btn ghost sm", "aria-label": `${label} 지우기` }, "지우기");
      let armed = 0;
      del.addEventListener("click", () => {
        if (!armed) { del.textContent = "정말 지울까요?"; del.setAttribute("aria-label", `${label} 정말 지우기`); del.classList.add("est-sure"); armed = window.setTimeout(() => { armed = 0; del.textContent = "지우기"; del.setAttribute("aria-label", `${label} 지우기`); del.classList.remove("est-sure"); }, 4000); return; }
        clearTimeout(armed);
        if (!writePref(PREF.laborDocs, JSON.stringify(readDocs().filter((x) => x.doc.id !== d.id)))) { err.show(NO_STORE); return; }
        if (doc.id === d.id) { doc = fresh(doc.type); keepDraft(); fillForm(); changed(); }
        renderDocs(); holdTaps(); toast("저장한 문서를 지웠어요");
        focusIfLost(docsPanel.querySelector("summary"));
      });
      const latest = () => readDocs().find((x) => x.doc.id === d.id)?.doc || d;
      const act = (text: string, make: () => Labor, msg: string) => h("button", { type: "button", class: "btn sm", "aria-label": `${label} ${text}`, onclick: () => { if (leaveCurrent()) open(make(), msg); } }, text);
      return h("div", { class: "est-doc" },
        h("div", { class: "fmeta" }, h("div", { class: "fname" }, label), h("div", { class: "fsub" }, d.type === "pay" ? `실지급 ${won(payOf(d).net)}원` : `시급 ${won(Number(d.wage))}원 · 1주 ${hm(weekMin(d))}`)),
        h("div", { class: "row" }, act("열기", latest, "저장한 문서를 열었어요"),
          d.type === "pay" ? act("다음 달 쓰기", () => nextPay(latest()), "같은 사람으로 다음 달 명세서를 열었어요") : act("명세서 쓰기", () => payFrom(latest()), "계약서의 시급과 시간으로 명세서를 열었어요"), del));
    }) : [h("p", { class: "hint" }, "‘저장’을 누르거나 PDF를 만들면 여기에 남아요.")]), h("p", { class: "hint" }, "이 브라우저에만 저장돼요. 다른 기기에서는 보이지 않고, 사이트 데이터를 지우면 같이 지워져요."));
  }

  /* ───── 미리보기 ───── */
  const sheets = h("div", { class: "est-sheets", role: "img" });
  const preview = h("div", { class: "est-side" }, h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "미리보기")), sheets));
  let drawT = 0;
  const schedule = () => { clearTimeout(drawT); drawT = window.setTimeout(draw, 160); };
  function draw(): void {
    if (gone) return;
    const pages = layoutLabor(doc, measure);
    while (sheets.children.length > pages.length) sheets.lastElementChild?.remove();
    while (sheets.children.length < pages.length) sheets.append(h("canvas"));
    const width = sheets.clientWidth || 320, scale = (width * Math.min(2.5, Math.max(1.5, devicePixelRatio || 1))) / PAGE_W;
    pages.forEach((p, i) => paint(sheets.children[i] as HTMLCanvasElement, p, scale));
    sheets.setAttribute("aria-label", `${TITLES[doc.type]} 미리보기 ${pages.length}쪽`);
    void ensureFont(pages).then((loaded) => { if (loaded && !gone) schedule(); });
  }

  /* ───── 아래 줄 ───── */
  const barK = h("span"), barV = h("b");
  const saveBtn = h("button", { type: "button", class: "btn", onclick: () => { err.hide(); if (store()) toast("이 브라우저에 저장했어요"); } }, "저장");
  const go = h("button", { type: "button", class: "btn primary", onclick: run }, "PDF 만들기");
  const bar = stickyActions(h("div", { class: "est-bar" }, h("span", { class: "est-bar-sum" }, barK, barV), previewButton(preview), saveBtn, go));
  docPanel.firstElementChild?.append(h("button", { type: "button", class: "btn sm", onclick: () => { const had = laborFilled(doc); if (leaveCurrent()) open(fresh(doc.type), had ? "새 문서를 열었어요. 쓰던 것은 저장 목록에 있어요" : "새 문서를 열었어요"); } }, "새로 쓰기"));
  const form = h("div", { class: "est-form" }, docsPanel, docPanel, whoPanel, workPanel, termPanel, monthPanel, payPanel, cutPanel, mePanel, memoPanel, bar, err.el, prog.el, out);
  root.append(h("div", { class: "est lb" }, form, preview));

  function fillForm(): void {
    const pay = doc.type === "pay";
    opened = "";
    typeSeg.setValue(doc.type); dedSeg.setValue(doc.ded); waySeg.setValue(doc.payWay);
    typeHint.textContent = pay ? "임금을 줄 때 같이 주는 문서예요. 일한 시간으로 주휴수당과 공제액을 계산해요." : "고용노동부 표준근로계약서의 항목에 맞춘 참고용 서식이에요.";
    termPanel.hidden = pay; monthPanel.hidden = payPanel.hidden = cutPanel.hidden = !pay;
    memoLabel.textContent = pay ? "비고" : "그 밖에 정한 것";
    memo.placeholder = pay ? "" : "예) 근무복은 사업장에서 준비함";
    renderSched(); if (pay) renderDays(); syncs.forEach((f) => f());
  }
  const setNote = (el: HTMLElement, lines: (string | false | null | undefined)[]) => { const t = lines.filter(Boolean).join("\n"); if (el.textContent !== t) el.textContent = t; el.hidden = !t; };
  function notes(): void {
    const pay = doc.type === "pay", wage = Number(doc.wage) || 0, week = weekMin(doc), rest = restMin(week);
    const low = pay ? belowMin(wage, `${doc.month}-01`, `${doc.month}-28`) : belowMin(wage, doc.start || doc.sign || today(), doc.end);
    const known = !pay || !!ratesOf(doc.month);
    setNote(wageNote, [low && `${low.year}년 최저임금 ${won(low.min)}원보다 ${won(low.min - wage)}원 낮아요.`,
      low && "1년 이상 계약한 수습 근로자는 처음 3개월 동안 10% 낮은 금액이 기준이에요(단순노무 직종은 제외).", !known && `${doc.month.slice(0, 4)}년 최저임금과 보험료율은 아직 넣지 않았어요.`]);
    wageNote.classList.toggle("warn", !!low);
    const minor = isMinor(doc.w.birth, pay ? `${doc.month}-01` : doc.start || doc.sign || today());
    setNote(whoNote, [minor && "18세 미만이에요. 사업장에 가족관계 증명서와 친권자(후견인) 동의서를 두어야 해요(근로기준법 제66조)."]);
    const day = Math.max(...doc.sched.map((x) => (x.on ? spanOf(x).work : 0))), raw = doc.sched.reduce((a, x) => a + (x.on ? spanOf(x).work : 0), 0), night = doc.sched.some((x) => x.on && spanOf(x).night > 0);
    setNote(hoursNote, [raw > 0 && `1주 소정근로시간 ${hm(week)}`,
      raw > 0 && (rest ? `주휴수당은 한 주에 ${hm(rest)} 치예요${wage ? `(${won(Math.ceil((wage * rest) / 60))}원)` : ""}.` : "15시간 미만이라 주휴수당이 없어요(근로기준법 제18조제3항)."),
      doc.five && raw > week && `하루 8시간 · 1주 40시간을 넘는 ${hm(raw - week)}은 연장근로로 계산해요.`,
      doc.sched.some((x) => { const t = x.on ? spanOf(x).work + (Number(x.b) || 0) : 0, b = Number(x.b) || 0; return spanOf(x).work > 0 && ((t >= 240 && b < 30) || (spanOf(x).work >= 480 && b < 60)); }) && "쉬는 시간은 근로시간이 4시간이면 30분, 8시간이면 1시간 이상이에요(근로기준법 제54조).",
      minor && (day > LAW.minorDay || raw > LAW.minorWeek) && "18세 미만의 근로시간은 하루 7시간, 1주 35시간까지예요(근로기준법 제69조).",
      minor && night && "18세 미만의 밤 10시~아침 6시 근로에는 본인 동의와 고용노동부 인가가 필요해요(근로기준법 제70조)."]);
  }
  /** 칸이 바뀔 때마다: 지난 결과를 치우고 계산 · 미리보기 · 쓰던 내용을 고쳐요 */
  function changed(): void {
    if (busy) { gen++; busy = false; prog.hide(); }
    out.replaceChildren(); err.hide(); notes();
    const pay = doc.type === "pay";
    // 끝나는 날이 시작보다 앞선 계약서가 그대로 만들어졌어요("2027년 1월 2일부터 2026년 12월 31일까지")
    let need = !Number(doc.wage) ? "시급을 적어 주세요" : doc.start && doc.end && doc.end < doc.start ? `${pay ? "마지막 일한 날" : "끝나는 날"}을 확인해 주세요` : "";
    if (pay) {
      sum = payOf(doc);
      const pair = (k: string, how: string, v: string) => h("div", {}, h("dt", {}, k, how ? h("small", {}, how) : null), h("dd", {}, v));
      payLines.replaceChildren(...sum.lines.map((l) => pair(l.name, l.how, `${won(l.amount)}원`)), pair("지급 합계", "", `${won(sum.gross)}원`));
      cutLines.replaceChildren(...sum.cuts.map((c) => pair(c.name, c.amount === null ? "" : c.how, c.amount === null ? "적어 주세요" : `${won(c.amount)}원`)), pair("공제 합계", "", `${won(sum.cutSum)}원`));
      dedSeg.lastElementChild!.textContent = bizPct(paidOn(doc));
      dedHint.textContent = doc.ded === "biz" ? `${bizNote(doc, "임금 지급일")} 근로계약을 맺고 받는 임금은 근로소득이라 세금 계산 방법이 달라요.` : DED_HINT[doc.ded]; insBox.hidden = doc.ded !== "ins";
      OV.forEach(([k, , g]) => {
        const c = sum.cuts.find((x) => x.key === k), off = !!g && !doc.ins[g], auto = payOf({ ...doc, ovr: { ...doc.ovr, [k]: "" } }).cuts.find((x) => x.key === k)?.amount;
        ovIn[k].disabled = off; ovIn[k].placeholder = off || (g && c?.amount === null) ? "" : won(auto ?? 0);
      });
      setNote(insNote, [doc.ded === "ins" && sum.missing.length > 0 && `${monthLabel(doc.month)}에 쓰는 ${sum.missing.join(", ")} 보험료율은 확인하지 못했어요. 고지된 금액을 적거나, 가입하지 않았으면 꺼 주세요.`]);
      insNote.classList.add("warn");
      dayUpd.forEach((f) => f());
      need ||= !sum.gross ? "근무시간을 적어 주세요" : doc.ded === "ins" && sum.missing.length ? `${sum.missing[0]}을 적어 주세요` : sum.net < 0 ? "공제가 지급보다 커요" : "";
      barK.textContent = "실지급 "; barV.textContent = `${won(sum.net)}원`;
    } else { barK.textContent = "1주 "; barV.textContent = hm(weekMin(doc)); need ||= weekMin(doc) ? "" : "요일별 시간을 골라 주세요"; }
    go.disabled = !!need; go.textContent = need || "PDF 만들기"; saveBtn.disabled = !laborFilled(doc);
    slot.later();
    schedule();
  }

  async function run(): Promise<void> {
    if (busy) return;
    const g = ++gen;
    busy = true; go.disabled = true; err.hide(); out.replaceChildren();
    try {
      prog.set(null, "PDF 만드는 중…");
      await ensureFont(layoutLabor(doc, measure));
      if (g !== gen) return;
      const pages = layoutLabor(doc, measure), bytes = await sheetPdf(pages, () => g !== gen);
      if (!bytes) return;
      const T = TITLES[doc.type], name = `${safeName([T, doc.w.name.trim(), doc.type === "pay" ? doc.month : doc.sign].filter(Boolean).join("_"))}.pdf`;
      const blob = new Blob([bytes], { type: "application/pdf" }), kept = store();
      if (!kept) pdfOf = JSON.stringify(doc);
      const box = h("div", { class: "result", id: "result" }, h("h2", {}, icon("ok"), `${T} PDF를 만들었어요`), resultItem({ name, blob, extra: `${pages.length}쪽${kept ? " · 저장 목록에도 넣었어요" : ""}` }));
      const file = new File([blob], name, { type: "application/pdf" });
      let can = false;
      try { can = mayShare(1) && navigator.canShare({ files: [file] }); } catch { /* 공유를 못 하는 브라우저 */ }
      if (can) box.append(h("div", { class: "row", style: "margin-top:10px" }, h("button", { type: "button", class: "btn", onclick: once(async () => { if (await shareFiles([file]) === "failed") toast("공유하지 못했어요. 내려받아서 보내 주세요."); }) }, "카톡 등으로 보내기")));
      if (doc.type === "contract") box.append(h("p", { class: "hint" }, "휴대폰으로 서명을 받으려면 내려받은 PDF를 ", h("a", { href: "https://signkok.pages.dev", target: "_blank", rel: "noopener" }, "서명콕"), "에 올려요."));
      out.replaceChildren(box);
    } catch (e) { if (g === gen) err.show(errMsg(e)); }
    finally { if (g === gen) { busy = false; prog.hide(); go.disabled = false; } }
  }

  const unwatch = watchDraft(slot, { draft: PREF.laborDraft, docs: PREF.laborDocs }, () => renderDocs());
  let lastW = 0;
  const ro = new ResizeObserver(() => { if (sheets.clientWidth !== lastW) { lastW = sheets.clientWidth; schedule(); } });
  ro.observe(sheets);
  renderDocs(); fillForm(); changed(); slot.settle(); // 열기만 한 것은 저장하지 않아요
  return { unmount: () => { gone = true; gen++; slot.flush(); clearTimeout(drawT); ro.disconnect(); unwatch(); } };
}
