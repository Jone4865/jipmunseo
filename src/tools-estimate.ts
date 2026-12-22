// 견적서 · 거래명세서 작성기(12-22). 칸을 채우면 한국 양식(A4)으로 그려서 PDF 로 만들어요. 이 기기 안에서만 돌아요.
//  - 그리기: estimate-lib.ts layoutEst 의 그리기 목록 → 캔버스. 미리보기와 PDF 가 같은 목록이에요.
//  - PDF: HWP 보기와 같은 길(쪽 JPEG → PDF 워커 runPdf("pages")). 그림 PDF 라 받는 쪽 기기에 한글 글꼴이 없어도 깨지지 않아요.
//  - 저장: 저장한 문서 · 쓰던 문서 · 공급자 정보를 localStorage 에 둬요(처리방침 '이 브라우저에 기억하는 것').
import { h, stickyActions, icon, iconBtn, progress, alertBox, errMsg, resultItem, seg, runPdf, canvasToBlob, focusIfLost, once, toast, say } from "./ui.js";
import { holdTaps } from "./tap.js";
import { kstDateLabel, needsKoFont, safeName } from "./lib.js";
import { mayShare, shareFiles } from "./hwp-export-ui.js";
import { PREF, readPref, writePref } from "./prefs.js";
import { layoutEst, lineOf, sumOf, won, commas, qtyText, priceText, bizNoText, bizNoOk, readEst, readSaved, readSupplier, mergeSupplier, nextNo, itemFilled, estFilled, emptyBuyer, emptyItem, emptySupplier, dateLabel, TITLES, MAX_ITEMS, PAGE_W, PAGE_H, type Est, type EstType, type Item, type Op, type Saved, type VatMode } from "./estimate-lib.js";
import type { Mounted } from "./app.js";

const DPI = 200, JPG_Q = 0.92;
const FONT = '"JL Sans", "JL Sans Ko", -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
const today = (): string => kstDateLabel().replace(/\./g, "-");
const VAT_HINT: Record<VatMode, string> = {
  add: "적은 단가에 10%를 더해요. 세액은 품목마다 원 단위로 반올림해요.",
  incl: "적은 단가 안에서 공급가액과 세액을 나눠요. 세액은 품목마다 원 단위로 맞춰요.",
  none: "세액 칸 없이 금액만 나와요. 면세 품목이나 세금을 따로 받지 않을 때 써요.",
};
const NO_STORE = "이 브라우저에 저장하지 못했어요. 시크릿 창이거나 저장 공간이 가득 찼을 수 있어요. PDF로 받아 두세요.";

const readDocs = (): Saved[] => readSaved(readPref(PREF.estDocs));
function readJson(k: string): unknown { try { return JSON.parse(readPref(k) || "null"); } catch { return null; } }

let measureCtx: CanvasRenderingContext2D | null = null;
const fontOf = (size: number, bold?: boolean) => `${bold ? 700 : 400} ${size}px ${FONT}`;
function measure(s: string, size: number, bold: boolean): number {
  measureCtx ||= document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  // 작은 글자는 브라우저가 폭을 어림해서, 열 배로 재고 나눠요
  measureCtx.font = fontOf(size * 10, bold);
  return measureCtx.measureText(s).width / 10;
}
/** 쪽 하나를 캔버스에(scale = 1pt 가 몇 픽셀인지) */
function paint(c: HTMLCanvasElement, ops: Op[], scale: number): void {
  c.width = Math.round(PAGE_W * scale); c.height = Math.round(PAGE_H * scale);
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.textBaseline = "middle";
  for (const o of ops) {
    if (o.t === "fill") { g.fillStyle = o.color; g.fillRect(o.x, o.y, o.w, o.h); }
    else if (o.t === "line") { g.strokeStyle = o.color; g.lineWidth = o.w; g.beginPath(); g.moveTo(o.x1, o.y1); g.lineTo(o.x2, o.y2); g.stroke(); }
    else { g.font = fontOf(o.size, o.bold); g.fillStyle = o.color || "#16181d"; g.textAlign = o.align || "left"; g.fillText(o.s, o.x, o.y + o.size * 0.04); }
  }
}
let coreP: Promise<string | null> | null = null;
let fontKey = "";
/** 그릴 글자가 든 글꼴 파일을 받아요. 한글 더 파일은 첫 파일에 없는 글자가 있을 때만(tools-mask.ts 와 같은 방식) */
async function ensureFont(pages: Op[][]): Promise<boolean> {
  const text = [...new Set(pages.flat().map((o) => (o.t === "text" ? o.s : "")).join(""))].sort().join("");
  if (!document.fonts || text === fontKey) return false;
  const core = await (coreP ||= import("./font-core.js").then((m) => m.JL_CORE, () => { coreP = null; return null; }));
  const fam = core !== null && !needsKoFont(text, core) ? ['"JL Sans"'] : ['"JL Sans"', '"JL Sans Ko"'];
  try { await Promise.all(fam.map((f) => document.fonts.load(`700 40px ${f}`, text))); fontKey = text; return true; }
  catch { return false; } // 못 받으면 기기 글꼴로 그려요. true 를 돌려주면 미리보기가 끝없이 다시 그려져요
}

export function mountEstimate(root: HTMLElement): Mounted {
  let me = readSupplier(readJson(PREF.estMe));
  const fresh = (type: EstType): Est => {
    const date = today();
    return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, type, no: nextNo(date, readDocs().map((d) => d.est.no)), date, valid: "견적일부터 30일", subject: "", me: { ...me }, to: emptyBuyer(), items: [emptyItem()], vat: "add", memo: "" };
  };
  // 열어 보기만 한 빈 문서는 이어 쓰지 않아요 — 며칠 뒤 다시 오면 그날 날짜와 번호로 시작하게
  const draft = readEst(readJson(PREF.estDraft));
  let est = draft && estFilled(draft) ? draft : { ...fresh(draft?.type || "quote"), vat: draft?.vat || "add" };
  let gen = 0, busy = false, warned = false, gone = false;
  const err = alertBox(), prog = progress(), out = h("div");

  /* ───── 저장 ───── */
  let draftT = 0;
  function keepDraft(): void {
    clearTimeout(draftT);
    if (!writePref(PREF.estDraft, JSON.stringify(est)) && !warned) { warned = true; toast("이 브라우저에는 저장이 안 돼요. 창을 닫으면 쓰던 내용이 사라져요"); }
  }
  const hasContent = () => estFilled(est);
  const savedOne = () => readDocs().find((d) => d.est.id === est.id);
  const isSaved = () => { const s = savedOne(); return !!s && JSON.stringify(s.est) === JSON.stringify(readEst(est)); };
  function store(): boolean {
    const list = readDocs().filter((d) => d.est.id !== est.id);
    const ok = writePref(PREF.estDocs, JSON.stringify([{ est, at: Date.now() }, ...list]));
    if (ok) renderDocs(); else err.show(NO_STORE);
    return ok;
  }
  /** 저장이 막힌 브라우저에서 PDF 로 받아 둔 내용 — 이대로면 저장이 안 돼도 새 문서로 넘어가요 */
  let pdfOf = "";
  /** 다른 문서로 넘어가기 전에 쓰던 것을 저장 목록에 넣어요. 저장이 안 되면 넘어가지 않아요 */
  const leaveCurrent = (): boolean => !hasContent() || isSaved() || pdfOf === JSON.stringify(est) || store();
  function open(next: Est, msg: string): void {
    est = next; keepDraft(); fillForm(); changed(); toast(msg);
    form.scrollIntoView({ block: "start" }); holdTaps();
  }

  /* ───── 칸 ───── */
  const syncs: (() => void)[] = [];
  interface FieldOpt { ph?: string; max?: number; mode?: string; ac?: string; cls?: string; fmt?: (s: string) => string; type?: string; after?: HTMLElement }
  function field(label: string, get: () => string, set: (v: string) => void, o: FieldOpt = {}): HTMLLabelElement {
    const inp = h("input", { class: "input", type: o.type || "text", placeholder: o.ph, maxlength: String(o.max ?? 60), inputmode: o.mode, autocomplete: o.ac || "off", enterkeyhint: "next" });
    inp.addEventListener("input", () => { set(o.fmt && o.type !== "date" ? o.fmt(inp.value) : inp.value); changed(); });
    inp.addEventListener("change", () => { if (inp.value !== get()) inp.value = get(); });
    syncs.push(() => { inp.value = get(); });
    return h("label", { class: `est-f ${o.cls || ""}` }, h("span", {}, label), inp, o.after);
  }
  const typeSeg = seg<EstType>([{ value: "quote", label: "견적서" }, { value: "statement", label: "거래명세서" }], est.type, switchType);
  const typeHint = h("div", { class: "hint" });
  function switchType(t: EstType): void {
    if (t === est.type) return;
    // 저장해 둔 문서의 종류를 바꾸면 그 문서는 두고 새 문서로 이어 써요(견적서를 보낸 뒤 같은 품목으로 거래명세서)
    const had = savedOne();
    if (had && !isSaved() && !store()) { typeSeg.setValue(est.type); return; }
    est = { ...est, type: t };
    if (had) { const f = fresh(t); est.id = f.id; est.no = f.no; est.date = f.date; toast(`${TITLES[had.est.type]}는 저장 목록에 있어요. 같은 내용으로 ${TITLES[t]}를 써요`); }
    fillForm(); changed();
  }
  const validF = field("유효기간", () => est.valid, (v) => { est.valid = v; }, { ph: "견적일부터 30일", max: 40 });
  const dateF = field("날짜", () => est.date, (v) => { est.date = v; }, { type: "date" });
  const noF = field("문서번호", () => est.no, (v) => { est.no = v; }, { max: 30 });
  const docPanel = h("div", { class: "panel" },
    h("div", { class: "row est-type" }, typeSeg), typeHint,
    h("div", { class: "est-grid" }, dateF, validF, noF,
      field("건명", () => est.subject, (v) => { est.subject = v; }, { ph: "예) 매장 간판 제작", max: 80, cls: "wide" })));

  const badNo = (get: () => string) => { const el = h("small", { class: "est-bad", role: "status" }); syncs.push(() => check()); const check = () => { const v = get(); el.textContent = v.replace(/\D/g, "").length === 10 && !bizNoOk(v) ? "번호를 다시 확인해 주세요" : ""; }; return { el, check }; };
  const toNo = badNo(() => est.to.bizNo), meNo = badNo(() => est.me.bizNo);
  const to = <K extends keyof Est["to"]>(k: K, label: string, o: FieldOpt = {}) => field(label, () => est.to[k], (v) => { est.to[k] = v; }, o);
  const toMore = h("details", { class: "est-more" }, h("summary", {}, "사업자 정보"),
    h("div", { class: "est-grid" },
      field("사업자등록번호", () => est.to.bizNo, (v) => { est.to.bizNo = bizNoText(v); toNo.check(); }, { ph: "000-00-00000", mode: "numeric", max: 20, after: toNo.el }), to("ceo", "대표자"),
      to("addr", "주소", { max: 100, cls: "wide" }), to("biz", "업태", { ph: "예) 도소매" }), to("kind", "종목", { ph: "예) 사무용품" })));
  const toPanel = h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "받는 곳")),
    h("div", { class: "est-grid" }, to("name", "상호 또는 이름", { ph: "예) 한빛상사", cls: "wide" }), to("person", "담당자"), to("tel", "전화", { mode: "tel", max: 30 })), toMore);

  // 고친 칸만 바꿔요 — 옛 문서를 열어 한 칸 고쳤다고 지금 내 정보(주소 · 계좌)가 옛 값으로 돌아가지 않게
  const saveMe = (...keys: (keyof Est["me"])[]) => { me = mergeSupplier(readPref(PREF.estMe) === null ? me : readSupplier(readJson(PREF.estMe)), est.me, keys); writePref(PREF.estMe, JSON.stringify(me)); meTitle(); };
  const mine = <K extends keyof Est["me"]>(k: K, label: string, o: FieldOpt = {}) => field(label, () => est.me[k], (v) => { est.me[k] = v; saveMe(k); }, o);
  const meSum = h("span", { class: "est-sum" });
  const meTitle = () => { meSum.textContent = est.me.name || "아직 적지 않았어요"; };
  const wipeMe = h("button", { type: "button", class: "btn ghost sm", style: "margin-top:12px" }, "내 정보 비우기");
  let wipeArmed = 0;
  const wipeRest = () => { clearTimeout(wipeArmed); wipeArmed = 0; wipeMe.textContent = "내 정보 비우기"; wipeMe.classList.remove("est-sure"); };
  wipeMe.addEventListener("click", () => {
    if (!wipeArmed) { wipeMe.textContent = "정말 비울까요?"; wipeMe.classList.add("est-sure"); wipeArmed = window.setTimeout(wipeRest, 4000); return; }
    wipeRest(); est.me = emptySupplier(); saveMe(...(Object.keys(est.me) as (keyof Est["me"])[])); fillForm(); changed(); toast("내 정보를 비웠어요");
  });
  const mePanel = h("details", { class: "panel est-me", open: !est.me.name || null }, h("summary", {}, h("h2", {}, "공급자(내 정보)"), meSum),
    h("p", { class: "hint", style: "margin:0 0 12px" }, "한 번 적으면 다음 문서에도 들어가요."),
    h("div", { class: "est-grid" },
      mine("name", "상호"), mine("ceo", "대표자"), field("사업자등록번호", () => est.me.bizNo, (v) => { est.me.bizNo = bizNoText(v); meNo.check(); saveMe("bizNo"); }, { ph: "000-00-00000", mode: "numeric", max: 20, after: meNo.el }), mine("tel", "전화", { mode: "tel", max: 30 }),
      mine("addr", "주소", { max: 100, cls: "wide" }), mine("biz", "업태", { ph: "예) 서비스" }), mine("kind", "종목", { ph: "예) 디자인" }),
      mine("bank", "입금 계좌", { ph: "은행 · 계좌번호 · 예금주", max: 80, cls: "wide" })),
    wipeMe);
  syncs.push(meTitle);

  /* ───── 품목 ───── */
  const list = h("div", { class: "est-items" });
  const addBtn = h("button", { type: "button", class: "btn", onclick: () => add(false) }, "품목 더하기");
  const offBtn = h("button", { type: "button", class: "btn ghost", onclick: () => add(true) }, "할인 줄 넣기");
  function add(off: boolean): void {
    if (est.items.length >= MAX_ITEMS) return;
    est.items.push(emptyItem(off)); renderItems(); changed();
    list.lastElementChild?.querySelectorAll<HTMLInputElement>("input")[off ? 2 : 0].focus();
  }
  function itemRow(it: Item, i: number): HTMLElement {
    const amt = h("b", { class: "est-amt" }), amtLbl = h("span");
    const upd = () => { const l = lineOf(it, est.vat); amt.textContent = `${won(l.total)}원`; amtLbl.textContent = est.vat === "none" ? "금액 " : "부가세 포함 "; };
    const cell = (label: string, cls: string, k: "name" | "spec" | "note" | "qty" | "price", o: FieldOpt = {}) => {
      const num = k === "qty" ? qtyText : k === "price" ? priceText : null;
      const show = () => (num ? commas(it[k]) : it[k]);
      const inp = h("input", { class: `input${num ? " est-num" : ""}`, type: "text", inputmode: o.mode, maxlength: String(o.max ?? 50), placeholder: o.ph, autocomplete: "off", enterkeyhint: "next" });
      inp.value = show();
      inp.addEventListener("input", () => {
        if (k === "price" && !it.off && /[-−]/.test(inp.value)) toast("빼는 금액은 ‘할인 줄 넣기’로 적어 주세요");
        it[k] = num ? num(inp.value) : inp.value; upd(); changed(); });
      if (num) {
        // 쉼표는 칸을 떠날 때 넣어요 — 치는 동안 넣으면 커서가 튀어요
        inp.addEventListener("focus", () => { inp.value = it[k]; inp.select(); });
        inp.addEventListener("blur", () => { inp.value = show(); });
      }
      inp.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        const all = [...list.querySelectorAll<HTMLInputElement>("input")], nx = all[all.indexOf(inp) + 1];
        if (nx) nx.focus(); else add(false);
      });
      return h("label", { class: `est-f ${cls}` }, h("span", {}, label), inp);
    };
    upd();
    amtUpd.push(upd);
    const row = h("div", { class: `est-item${it.off ? " off" : ""}`, role: "group", "aria-label": `${i + 1}번째 ${it.off ? "할인" : "품목"}` },
      cell(it.off ? "할인 이름" : "품목", "nm", "name", { ph: it.off ? "" : "예) 명함 양면 200매", max: 100 }),
      cell("수량", "qt", "qty", { mode: "decimal", max: 14 }), cell(it.off ? "뺄 금액" : "단가", "pr", "price", { mode: "numeric", ph: "0", max: 18 }),
      cell("규격", "sp", "spec", { ph: "크기 · 단위" }), cell("비고", "nt", "note"),
      h("div", { class: "est-foot" }, h("span", {}, amtLbl, amt), iconBtn("x", `${i + 1}번째 줄 빼기`, () => {
        est.items.splice(i, 1); if (!est.items.length) est.items.push(emptyItem());
        renderItems(); changed(); holdTaps(); say(`${i + 1}번째 줄을 뺐어요`);
        focusIfLost(list.querySelectorAll<HTMLElement>(".est-foot button")[Math.min(i, est.items.length - 1)]);
      }, "danger")));
    return row;
  }
  let amtUpd: (() => void)[] = [];
  function renderItems(): void { amtUpd = []; list.replaceChildren(...est.items.map(itemRow)); addBtn.disabled = offBtn.disabled = est.items.length >= MAX_ITEMS; }
  const vatHint = h("div", { class: "hint" });
  const vatSeg = seg<VatMode>([{ value: "add", label: "별도" }, { value: "incl", label: "포함" }, { value: "none", label: "없음" }], est.vat, (v) => { est.vat = v; vatHint.textContent = VAT_HINT[v]; amtUpd.forEach((f) => f()); changed(); });
  const sums = h("dl", { class: "est-total" });
  const itemPanel = h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "품목")),
    h("div", { class: "opt est-vat" }, h("span", { class: "lbl" }, "단가에 부가세"), vatSeg, vatHint), list,
    h("div", { class: "row", style: "margin-top:12px" }, addBtn, offBtn), sums);

  const memo = h("textarea", { class: "input est-memo", rows: "3", maxlength: "1000", placeholder: "예) 납기: 발주 후 7일 / 결제: 계약금 50%, 완료 후 50%" });
  memo.addEventListener("input", () => { est.memo = memo.value; changed(); });
  syncs.push(() => { memo.value = est.memo; });
  const memoPanel = h("div", { class: "panel" }, h("label", { class: "est-f" }, h("span", {}, "비고"), memo));

  /* ───── 저장 목록 ───── */
  const docsBox = h("div"), docsCount = h("span", { class: "est-sum" });
  const docsPanel = h("details", { class: "panel est-docs" }, h("summary", {}, h("h2", {}, "저장한 문서"), docsCount), docsBox);
  function renderDocs(): void {
    const docs = readDocs();
    docsCount.textContent = docs.length ? `${docs.length}개` : "아직 없어요";
    docsBox.replaceChildren(...(docs.length ? docs.map(({ est: d }) => {
      const label = `${TITLES[d.type]} · ${d.to.name || "받는 곳 없음"}`;
      const del = h("button", { type: "button", class: "btn ghost sm", "aria-label": `${label} 지우기` }, "지우기");
      let armed = 0;
      del.addEventListener("click", () => {
        if (!armed) { del.textContent = "정말 지울까요?"; del.setAttribute("aria-label", `${label} 정말 지우기`); del.classList.add("est-sure"); armed = window.setTimeout(() => { armed = 0; del.textContent = "지우기"; del.setAttribute("aria-label", `${label} 지우기`); del.classList.remove("est-sure"); }, 4000); return; }
        clearTimeout(armed);
        if (!writePref(PREF.estDocs, JSON.stringify(readDocs().filter((x) => x.est.id !== d.id)))) { err.show(NO_STORE); return; }
        if (est.id === d.id) { est = fresh(est.type); keepDraft(); fillForm(); changed(); }
        renderDocs(); holdTaps(); toast("저장한 문서를 지웠어요");
        focusIfLost(docsPanel.querySelector("summary"));
      });
      return h("div", { class: "est-doc" },
        h("div", { class: "fmeta" }, h("div", { class: "fname" }, label), h("div", { class: "fsub" }, [dateLabel(d.date), d.subject, `${won(sumOf(d.items, d.vat).total)}원`].filter(Boolean).join(" · "))),
        h("div", { class: "row" },
          h("button", { type: "button", class: "btn sm", "aria-label": `${label} 열기`, onclick: () => { if (leaveCurrent()) open(readDocs().find((x) => x.est.id === d.id)?.est || d, "저장한 문서를 열었어요"); } }, "열기"),
          h("button", { type: "button", class: "btn sm", "aria-label": `${label} 복사해서 새로 쓰기`, onclick: () => { if (!leaveCurrent()) return; const f = fresh(d.type); open({ ...structuredClone(d), id: f.id, no: f.no, date: f.date }, "내용을 복사해 새 문서로 열었어요"); } }, "복사해서 쓰기"), del));
    }) : [h("p", { class: "hint" }, "‘저장’을 누르거나 PDF를 만들면 여기에 남아요.")]), h("p", { class: "hint" }, "이 브라우저에만 저장돼요. 다른 기기에서는 보이지 않고, 사이트 데이터를 지우면 같이 지워져요."));
  }

  /* ───── 미리보기 ───── */
  const sheets = h("div", { class: "est-sheets", role: "img" });
  const preview = h("div", { class: "est-side" }, h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "미리보기")), sheets));
  let drawT = 0;
  const schedule = () => { clearTimeout(drawT); drawT = window.setTimeout(draw, 160); };
  function draw(): void {
    if (gone) return;
    const pages = layoutEst(est, measure);
    while (sheets.children.length > pages.length) sheets.lastElementChild?.remove();
    while (sheets.children.length < pages.length) sheets.append(h("canvas"));
    const w = sheets.clientWidth || 320, scale = (w * Math.min(2.5, Math.max(1.5, devicePixelRatio || 1))) / PAGE_W;
    pages.forEach((p, i) => paint(sheets.children[i] as HTMLCanvasElement, p, scale));
    sheets.setAttribute("aria-label", `${TITLES[est.type]} 미리보기 ${pages.length}쪽, 합계 ${won(sumOf(est.items, est.vat).total)}원`);
    void ensureFont(pages).then((loaded) => { if (loaded && !gone) schedule(); });
  }

  /* ───── 아래 줄 ───── */
  const totalB = h("b");
  const saveBtn = h("button", { type: "button", class: "btn", onclick: () => { err.hide(); if (store()) toast("이 브라우저에 저장했어요"); } }, "저장");
  const go = h("button", { type: "button", class: "btn primary", onclick: run }, "PDF 만들기");
  const bar = stickyActions(h("div", { class: "est-bar" }, h("span", { class: "est-bar-sum" }, "합계 ", totalB), saveBtn, go));
  const newBtn = h("button", { type: "button", class: "btn sm", onclick: () => { const had = hasContent(); if (leaveCurrent()) open(fresh(est.type), had ? "새 문서를 열었어요. 쓰던 것은 저장 목록에 있어요" : "새 문서를 열었어요"); } }, "새로 쓰기");
  docPanel.firstElementChild?.append(newBtn);
  const form = h("div", { class: "est-form" }, docsPanel, docPanel, toPanel, itemPanel, mePanel, memoPanel, bar, err.el, prog.el, out);
  root.append(h("div", { class: "est" }, form, preview));

  function fillForm(): void {
    typeSeg.setValue(est.type); vatSeg.setValue(est.vat); vatHint.textContent = VAT_HINT[est.vat];
    typeHint.textContent = est.type === "quote" ? "일을 맡기 전에 금액을 알려 줄 때 써요." : "물건이나 일을 넘기면서 내역을 줄 때 써요. 세금계산서를 대신하지는 않아요.";
    validF.hidden = est.type !== "quote";
    noF.classList.toggle("wide", est.type === "quote");
    (dateF.firstElementChild as HTMLElement).textContent = est.type === "quote" ? "견적일" : "거래일";
    toMore.open = est.type === "statement" || !!(est.to.bizNo || est.to.addr);
    renderItems(); syncs.forEach((f) => f());
  }
  /** 칸이 바뀔 때마다: 지난 결과(옛 금액 PDF)를 치우고 합계 · 미리보기 · 쓰던 내용을 고쳐요 */
  function changed(): void {
    if (busy) { gen++; busy = false; prog.hide(); }
    out.replaceChildren(); err.hide();
    const s = sumOf(est.items, est.vat), ready = est.items.some(itemFilled);
    totalB.textContent = `${won(s.total)}원`;
    const pair = (k: string, v: number) => h("div", {}, h("dt", {}, k), h("dd", {}, `${won(v)}원`));
    sums.replaceChildren(...(est.vat === "none" ? [] : [pair("공급가액", s.supply), pair("세액", s.tax)]), pair("합계", s.total));
    go.disabled = !ready; saveBtn.disabled = !hasContent();
    go.textContent = ready ? "PDF 만들기" : "품목을 적어 주세요";
    clearTimeout(draftT); draftT = window.setTimeout(keepDraft, 400);
    schedule();
  }

  async function run(): Promise<void> {
    if (busy) return;
    const g = ++gen;
    busy = true; go.disabled = true; err.hide(); out.replaceChildren();
    try {
      prog.set(null, "PDF 만드는 중…");
      await ensureFont(layoutEst(est, measure));
      if (g !== gen) return;
      const pages = layoutEst(est, measure), made: { bytes: Uint8Array<ArrayBuffer>; wPt: number; hPt: number }[] = [];
      for (const p of pages) {
        const c = document.createElement("canvas");
        paint(c, p, DPI / 72);
        const blob = await canvasToBlob(c, "image/jpeg", JPG_Q);
        c.width = c.height = 0;
        made.push({ bytes: new Uint8Array(await blob.arrayBuffer()), wPt: PAGE_W, hPt: PAGE_H });
        if (g !== gen) return;
      }
      const { bytes } = await runPdf<{ bytes: Uint8Array<ArrayBuffer> }>("pages", { pages: made }, made.map((m) => m.bytes.buffer));
      if (g !== gen) return;
      const name = `${safeName([TITLES[est.type], est.to.name.trim(), est.date].filter(Boolean).join("_"))}.pdf`;
      const blob = new Blob([bytes], { type: "application/pdf" });
      const kept = store();
      if (!kept) pdfOf = JSON.stringify(est);
      const box = h("div", { class: "result", id: "result" }, h("h2", {}, icon("ok"), `${TITLES[est.type]} PDF를 만들었어요`),
        resultItem({ name, blob, extra: `${pages.length}쪽${kept ? " · 저장 목록에도 넣었어요" : ""}` }));
      const file = new File([blob], name, { type: "application/pdf" });
      let can = false;
      try { can = mayShare(1) && navigator.canShare({ files: [file] }); } catch { /* 공유를 못 하는 브라우저 */ }
      if (can) box.append(h("div", { class: "row", style: "margin-top:10px" }, h("button", { type: "button", class: "btn", onclick: once(async () => { if (await shareFiles([file]) === "failed") toast("공유하지 못했어요. 내려받아서 보내 주세요."); }) }, "카톡 등으로 보내기")));
      out.replaceChildren(box);
    } catch (e) { if (g === gen) err.show(errMsg(e)); }
    finally { if (g === gen) { busy = false; prog.hide(); go.disabled = false; } }
  }

  const flush = () => { if (document.visibilityState === "hidden") keepDraft(); };
  document.addEventListener("visibilitychange", flush);
  let lastW = 0;
  const ro = new ResizeObserver(() => { if (sheets.clientWidth !== lastW) { lastW = sheets.clientWidth; schedule(); } });
  ro.observe(sheets);
  renderDocs(); fillForm(); changed();
  return { unmount: () => { gone = true; gen++; keepDraft(); clearTimeout(drawT); ro.disconnect(); document.removeEventListener("visibilitychange", flush); } };
}
