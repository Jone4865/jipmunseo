// 차용증 · 상환표(12-23): 빌린 돈과 이자, 갚는 방법을 적으면 회차마다 갚을 돈을 계산해 차용증과 상환표를 PDF 로 만들고, 갚은 날을 적어 둬요.
//  - 계산 · 저장 모양 · 배치 · 법정 값은 loan-lib.ts, 그리기 · PDF 는 sheet.ts.
//  - 저장은 관리비 나누기(tools-fee.ts)와 같은 방식: 고칠 때마다 바로 localStorage 에, 고치기 전에 저장된 것을 다시 읽어요.
import { h, stickyActions, previewButton, icon, iconBtn, progress, alertBox, errMsg, resultItem, seg, focusIfLost, once, toast, say, download, type Seg } from "./ui.js";
import { holdTaps } from "./tap.js";
import { kstDateLabel, safeName } from "./lib.js";
import { measure, paint, ensureFont, sheetPdf } from "./sheet.js";
import { mayShare, shareFiles } from "./hwp-export-ui.js";
import { PREF, readPref, writePref } from "./prefs.js";
import { PAGE_W, commas, dateLabel, koreanNumber, priceText, tooLong, INT_MAX, won, type Op } from "./estimate-lib.js";
import { isDate } from "./labor-lib.js";
import {
  emptyLoan, giftGap, layoutLoan, layoutPaid, loanFilled, loanName, loanOf, mergeLoans, paidOf, paidRows, rateText, readLoans, spanText, timesText,
  LOAN_LAW, LOAN_MEMO, LOAN_WAYS, MAX_LOANS, MAX_PAID, type Loan, type LoanBook, type LoanSum, type LoanWay, type Person, needLabel } from "./loan-lib.js";
import type { Mounted } from "./app.js";

const today = (): string => kstDateLabel().replace(/\./g, "-");
const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const blankBook = (): LoanBook => { const l = emptyLoan(newId(), today()); return { list: [l], cur: l.id }; };
const WAY_HINT: Record<LoanWay, string> = {
  once: "정한 날에 원금과 이자를 한 번에 갚아요.",
  annuity: "매달 내는 돈이 같아요. 처음에는 이자가, 뒤로 갈수록 원금이 많아요.",
  principal: "원금을 똑같이 나누고 남은 원금의 이자를 더해요. 매달 내는 돈이 조금씩 줄어요.",
  interest: "매달 이자만 내고, 마지막 날에 원금을 한 번에 갚아요.",
};

export function mountLoan(root: HTMLElement): Mounted {
  let book = readLoans(readPref(PREF.loanBook)) ?? blankBook();
  let gen = 0, busy = false, gone = false, noStore = false, added = "", sum: LoanSum;
  const loan = (): Loan => book.list.find((l) => l.id === book.cur) as Loan;
  const err = alertBox(), prog = progress(), out = h("div");

  /* ───── 저장 ───── */
  /** 저장된 것을 다시 읽어요. 아직 저장 전인 새 차용증(keep 이면 다른 탭에서 지운 것도)은 뒤에 붙여요 */
  function pull(keep = false): boolean {
    const saved = noStore ? null : readLoans(readPref(PREF.loanBook));
    if (!saved) return false;
    const mine = loan();
    if (!saved.list.some((l) => l.id === mine.id) && (keep || mine.id === added)) saved.list.push(mine);
    if (saved.list.some((l) => l.id === mine.id)) saved.cur = mine.id;
    book = saved;
    return true;
  }
  const NO_STORE = "이 브라우저에는 저장이 안 돼요. 창을 닫으면 적은 내용이 사라져요";
  function keep(): void { if (!writePref(PREF.loanBook, JSON.stringify(book)) && !noStore) { noStore = true; toast(NO_STORE); } }
  function edit(fn: (l: Loan) => void): void { pull(true); fn(loan()); keep(); changed(); }

  /* ───── 칸 ───── */
  type Kind = "text" | "price" | "rate" | "times";
  const still: (() => void)[] = []; let rows: (() => void)[] = [];
  function input(kind: Kind, get: () => string, set: (v: string) => void, o: { label?: string; ph?: string; max?: number; into?: (() => void)[]; tel?: boolean } = {}): HTMLInputElement {
    const num = kind !== "text";
    const inp = h("input", { class: `input${num ? " est-num" : ""}`, type: o.tel ? "tel" : "text", inputmode: kind === "rate" ? "decimal" : num ? "numeric" : null, placeholder: o.ph, maxlength: String(o.max ?? 18), autocomplete: "off", enterkeyhint: "next", "aria-label": o.label });
    const show = () => (kind === "price" ? commas(get()) : get());
    inp.addEventListener("input", () => {
      if (kind === "price" && tooLong(inp.value, "price")) { inp.value = get(); toast(`${INT_MAX.price}자리까지 적을 수 있어요`); return; }
      set(kind === "price" ? priceText(inp.value) : kind === "rate" ? rateText(inp.value) : kind === "times" ? timesText(inp.value) : inp.value);
    });
    // 쉼표는 칸을 떠날 때 넣어요 — 치는 동안 넣으면 커서가 튀어요
    if (num) inp.addEventListener("focus", () => { inp.value = get(); inp.select(); });
    inp.addEventListener("blur", () => { inp.value = show(); });
    inp.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      const all = [...form.querySelectorAll<HTMLInputElement>("input.input")].filter((x) => x.offsetParent && !x.disabled); all[all.indexOf(inp) + 1]?.focus();
    });
    (o.into ?? still).push(() => { if (document.activeElement !== inp) inp.value = show(); });
    return inp;
  }
  function dateIn(get: () => string, set: (v: string) => void, label?: string, into = still): HTMLInputElement {
    const d = h("input", { class: "input", type: "date", "aria-label": label, min: "2000-01-01", max: "2099-12-31" });
    d.addEventListener("change", () => set(isDate(d.value) ? d.value : ""));
    into.push(() => { if (document.activeElement !== d) d.value = get(); });
    return d;
  }
  const field = (label: string, el: HTMLElement, cls = "", after?: HTMLElement) => h("label", { class: `est-f ${cls}` }, h("span", {}, label), el, after);
  const panel = (title: string, ...kids: (Node | string)[]) => h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, title)), ...kids);
  const note = (cls = "") => h("p", { class: `lb-note ${cls}`, role: "status" });
  const setNote = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; el.hidden = !t; };
  /** 두 번 눌러야 하는 단추 */
  function sureBtn(text: string, ask: string, act: () => void): HTMLButtonElement {
    let t = 0;
    const rest = () => { clearTimeout(t); t = 0; b.textContent = text; b.classList.remove("est-sure"); };
    const b = h("button", { type: "button", class: "btn ghost sm", onclick: () => { if (t) { rest(); act(); return; } b.textContent = ask; b.classList.add("est-sure"); say(ask); t = window.setTimeout(rest, 4000); } }, text);
    return b;
  }

  /* ───── 차용증 고르기 ───── */
  const lSel = h("select", { class: "input" }), lPick = field("보고 있는 차용증", lSel, "wide");
  function goLoan(id: string, msg = ""): void { book.cur = id; renderAll(); if (msg) toast(msg); }
  lSel.addEventListener("change", () => goLoan(lSel.value));
  const addL = h("button", { type: "button", class: "btn sm", onclick: () => {
    pull(true);
    if (!loanFilled(loan())) { toast("지금 비어 있는 차용증부터 적어 주세요"); amt.focus(); return; }
    const l = emptyLoan(newId(), today()); book.list.push(l); added = l.id; goLoan(l.id, "새 차용증을 열었어요"); amt.focus();
  } }, "새 차용증");
  const delL = sureBtn("이 차용증과 기록 지우기", "정말 모두 지울까요?", () => {
    const id = book.cur; added = ""; pull();
    book.list = book.list.filter((l) => l.id !== id);
    if (!book.list.length) book = blankBook(); else book.cur = book.list[0].id;
    if (!writePref(PREF.loanBook, book.list.some(loanFilled) ? JSON.stringify(book) : "null")) noStore = true;
    goLoan(book.cur, "차용증을 지웠어요"); holdTaps(); focusIfLost(amt);
  });
  const pickPanel = h("div", { class: "panel ln-pick" }, lPick, h("div", { class: "row wg-jobs" }, addL, delL));

  /* ───── 빌린 돈 ───── */
  const amt = input("price", () => loan().amt, (v) => edit((l) => { l.amt = v; }), { label: "금액(원)", ph: "0" }), amtKo = h("small", { class: "ln-ko" });
  const freeSeg: Seg<boolean> = seg<boolean>([{ value: false, label: "이자 있음" }, { value: true, label: "이자 없음" }], false, (v) => edit((l) => { l.free = v; }));
  const rateF = field("이율(연 %)", input("rate", () => loan().rate, (v) => edit((l) => { l.rate = v; }), { ph: "예) 4.6", max: 6 })), gift = note();
  const moneyPanel = panel("빌린 돈",
    h("div", { class: "est-grid" }, field("금액(원)", amt, "wide", amtKo), field("돈을 건넨 날", dateIn(() => loan().date, (v) => edit((l) => { l.date = v; })))),
    h("div", { class: "opt ln-seg" }, h("span", { class: "lbl" }, "이자"), freeSeg), h("div", { class: "est-grid" }, rateF), gift);

  /* ───── 갚는 방법 ───── */
  const way = h("select", { class: "input" }, LOAN_WAYS.map(([k, t]) => h("option", { value: k }, t)));
  way.addEventListener("change", () => edit((l) => { l.way = way.value as LoanWay; }));
  const firstK = h("span"), firstF = h("label", { class: "est-f" }, firstK, dateIn(() => loan().first, (v) => edit((l) => { l.first = v; })));
  const nF = field("갚는 횟수(달마다 한 번)", input("times", () => loan().n, (v) => edit((l) => { l.n = v; }), { ph: "12", max: 4 }));
  const wayHint = h("p", { class: "hint" }), bad = note("warn"), totals = h("dl", { class: "est-total" });
  const miss = h("select", { class: "input" }, h("option", { value: "" }, "정하지 않음"), h("option", { value: "2" }, "이어서 2번 밀리면"), h("option", { value: "3" }, "이어서 3번 밀리면"));
  miss.addEventListener("change", () => edit((l) => { l.miss = miss.value as Loan["miss"]; }));
  const missF = field("남은 원금을 한 번에 갚는 때", miss, "wide");
  const lateBox = h("details", { class: "est-more" }, h("summary", {}, "늦게 갚을 때 정하기"), h("div", { class: "est-grid" }, field("늦을 때 이율(연 %)", input("rate", () => loan().late, (v) => edit((l) => { l.late = v; }), { ph: "정하지 않음", max: 6 })), missF));
  const turnBox = h("div", { class: "ln-turns", tabindex: "0", role: "region", "aria-label": "상환표" }), turnMore = h("details", { class: "est-more" }, h("summary", {}, "회차마다 갚을 돈 보기"), turnBox);
  const wayPanel = panel("갚는 방법", h("div", { class: "est-grid" }, field("방법", way, "wide"), firstF, nF), wayHint, bad, totals, turnMore, lateBox);

  /* ───── 사람 · 약속 ───── */
  const whoFields = (key: "from" | "to", title: string) => {
    const f = (k: keyof Person, label: string, max: number, cls = "") => field(label, input("text", () => loan()[key][k], (v) => edit((l) => { l[key][k] = v; }), { max, tel: k === "tel" }), cls);
    return h("div", { class: "ln-who", role: "group", "aria-label": title }, h("h3", {}, title), h("div", { class: "est-grid" }, f("name", "이름", 40), field("생년월일", dateIn(() => loan()[key].birth, (v) => edit((l) => { l[key].birth = v; }))), f("tel", "연락처", 30, "wide"), f("addr", "주소", 100, "wide")));
  };
  const memo = h("textarea", { class: "input est-memo", rows: "3", maxlength: String(LOAN_MEMO), placeholder: "예) 갚는 날보다 먼저 갚을 수 있음" });
  memo.addEventListener("input", () => edit((l) => { l.memo = memo.value; }));
  still.push(() => { if (document.activeElement !== memo) memo.value = loan().memo; });
  const whoPanel = panel("사람", h("p", { class: "hint", style: "margin:0 0 4px" }, "비워 둔 칸은 빈 줄로 나와서 인쇄한 뒤 손으로 적을 수 있어요."), whoFields("from", "빌려준 사람"), whoFields("to", "빌린 사람"));
  const morePanel = panel("계좌와 약속", h("div", { class: "est-grid" }, field("돈을 받을 계좌", input("text", () => loan().bank, (v) => edit((l) => { l.bank = v; }), { ph: "은행 · 계좌번호 · 예금주", max: 60 }), "wide"), field("그 밖의 약속", memo, "wide"), field("차용증 쓴 날", dateIn(() => loan().sign, (v) => edit((l) => { l.sign = v; })))));

  /* ───── 갚은 기록 ───── */
  const paidBox = h("div", { class: "ln-paid" }), paidNote = note(), paidSum = h("dl", { class: "est-total" });
  const addP = h("button", { type: "button", class: "btn", onclick: () => {
    if (loan().paid.length >= MAX_PAID) { toast(`갚은 기록은 ${MAX_PAID}번까지 적을 수 있어요`); return; }
    const next = sum.bad.length ? null : paidOf(loan(), sum, today()).next, id = newId();
    edit((l) => { l.paid.push({ id, date: today(), amt: next ? priceText(String(next.amt)) : "" }); });
    paidBox.querySelector<HTMLElement>(`[data-p="${id}"] .est-num`)?.focus(); say(next ? `${next.no}번째에 갚을 돈을 넣었어요` : "갚은 돈 줄을 더했어요");
  } }, "갚은 돈 적기");
  const paidPanel = panel("갚은 기록", h("p", { class: "hint", style: "margin:0 0 12px" }, "돈을 갚거나 받은 날마다 적어요. 누르면 다음에 갚을 금액이 들어가 있고, 다르게 갚았으면 고쳐요."), paidBox, h("div", { class: "row" }, addP), paidSum, paidNote);
  function paidRow(id: string, i: number): HTMLElement {
    const now = () => loan().paid.find((p) => p.id === id) ?? { id, date: "", amt: "" };
    const set = (k: "date" | "amt", v: string) => edit((l) => { const p = l.paid.find((x) => x.id === id); if (p) p[k] = v; });
    return h("div", { class: "ln-pay", "data-p": id, role: "group", "aria-label": `${i + 1}번째 갚은 돈` },
      dateIn(() => now().date, (v) => set("date", v), `${i + 1}번째 갚은 날`, rows), input("price", () => now().amt, (v) => set("amt", v), { label: `${i + 1}번째 갚은 금액(원)`, ph: "0", into: rows }),
      iconBtn("x", `${i + 1}번째 갚은 돈 지우기`, () => {
        const was = now(); edit((l) => { l.paid = l.paid.filter((p) => p.id !== id); }); holdTaps();
        undo = { loan: book.cur, p: was }; undoBtn.hidden = false; undoBtn.textContent = `지운 기록 되돌리기${was.amt ? `: ${commas(was.amt)}원` : ""}`; focusIfLost(undoBtn);
      }, "danger"));
  }
  let undo: { loan: string; p: Loan["paid"][number] } | null = null;
  const undoBtn = h("button", { type: "button", class: "btn ghost sm", hidden: true, onclick: () => {
    const u = undo; undo = null; undoBtn.hidden = true;
    if (u && u.loan === book.cur) edit((l) => { if (!l.paid.some((p) => p.id === u.p.id)) l.paid.push(u.p); });
    focusIfLost(addP);
  } });
  addP.after(undoBtn);

  /* ───── 백업 ───── */
  const fileIn = h("input", { type: "file", accept: ".json,application/json", class: "sr", tabindex: "-1", "aria-hidden": "true" });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files?.[0]; fileIn.value = "";
    if (!f) return;
    const add = f.size < 5_000_000 ? readLoans(await f.text().catch(() => "")) : null;
    if (!add) { toast("차용증 백업 파일이 아니에요"); return; }
    pull(); const r = mergeLoans(book, add); keep(); renderAll();
    const got = [r.loans && `차용증 ${r.loans}개`, r.paid && `갚은 기록 ${r.paid}번`].filter(Boolean).join(", ");
    toast(r.left ? `차용증은 ${MAX_LOANS}개까지라 ${r.left}개는 넣지 못했어요` : got ? `${got}을 더했어요` : "새로 더할 것이 없어요");
  });
  const keepPanel = h("details", { class: "panel" }, h("summary", {}, h("h2", {}, "기록 보관")),
    h("p", { class: "hint", style: "margin:0 0 12px" }, "적은 내용은 이 브라우저에 저장돼요. 사이트 데이터를 지우면 같이 지워지고, 아이폰 Safari는 7일 넘게 열지 않은 사이트의 저장 내용을 지울 수 있어요. 몇 달에 걸쳐 갚는 돈이면 갚은 날을 적을 때마다 백업 파일을 받아 두세요."),
    h("div", { class: "row" }, h("button", { type: "button", class: "btn sm", onclick: () => download(new Blob([JSON.stringify(book)], { type: "application/json" }), `차용증_백업_${today()}.json`) }, "백업 파일 받기"), h("button", { type: "button", class: "btn sm", onclick: () => fileIn.click() }, "백업 파일 불러오기")), fileIn);

  /* ───── 미리보기 · 아래 줄 ───── */
  const sheets = h("div", { class: "est-sheets", role: "img" }), sheetNote = note();
  let view: "loan" | "paid" = "loan";
  const viewSeg: Seg<"loan" | "paid"> = seg<"loan" | "paid">([{ value: "loan", label: "차용증" }, { value: "paid", label: "갚은 기록" }], view, (v) => { view = v; schedule(); }), viewRow = h("div", { class: "row fe-view" }, viewSeg);
  const preview = h("div", { class: "est-side", tabindex: "0", role: "region", "aria-label": "미리보기(화살표로 위아래 넘겨 보기)" }, h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "미리보기")), viewRow, sheets, sheetNote));
  const layout = (v: typeof view): Op[][] => (v === "loan" ? layoutLoan(loan(), measure, sum) : layoutPaid(loan(), today(), measure, sum));
  let drawT = 0;
  const schedule = () => { clearTimeout(drawT); drawT = window.setTimeout(draw, 160); };
  function draw(): void {
    if (gone) return;
    const all = sum.bad.length ? [] : layout(view), pages = all.slice(0, 3);
    setNote(sheetNote, sum.bad.length ? "금액과 갚는 날을 적으면 여기에 보여요." : all.length > pages.length ? `모두 ${all.length}쪽이에요. 앞 ${pages.length}쪽만 보여 줘요.` : "");
    while (sheets.children.length > pages.length) sheets.lastElementChild?.remove();
    while (sheets.children.length < pages.length) sheets.append(h("canvas"));
    const scale = ((sheets.clientWidth || 320) * Math.min(2.5, Math.max(1.5, devicePixelRatio || 1))) / PAGE_W;
    pages.forEach((p, i) => paint(sheets.children[i] as HTMLCanvasElement, p, scale));
    sheets.setAttribute("aria-label", `${view === "loan" ? "차용증" : "갚은 기록"} 미리보기 ${all.length}쪽`);
    if (pages.length) void ensureFont(pages).then((loaded) => { if (loaded && !gone) schedule(); });
  }
  const barV = h("b"), go = h("button", { type: "button", class: "btn primary", onclick: run }, "PDF 만들기");
  const bar = stickyActions(h("div", { class: "est-bar" }, h("span", { class: "est-bar-sum" }, "갚을 돈 모두 ", barV), previewButton(preview), go));
  const form = h("div", { class: "est-form" }, pickPanel, moneyPanel, wayPanel, whoPanel, morePanel, paidPanel, keepPanel, bar, err.el, prog.el, out);
  root.append(h("div", { class: "est lb ln" }, form, preview));

  const dl = (el: HTMLElement, xs: [string, string][]) => { el.hidden = !xs.length; el.replaceChildren(...xs.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))); };
  let shape = "", turnKey = "";
  function renderAll(): void {
    shape = turnKey = ""; undo = null; undoBtn.hidden = true;
    lateBox.open = !!(loan().late || loan().miss);
    changed();
  }
  /** 칸이 바뀔 때마다: 지난 결과를 치우고 계산 · 표 · 미리보기를 고쳐요 */
  function changed(): void {
    if (busy) { gen++; busy = false; prog.hide(); }
    out.replaceChildren(); err.hide();
    const l = loan(), many = l.way !== "once";
    sum = loanOf(l);
    const s = JSON.stringify([l.id, l.paid.map((p) => p.id)]);
    if (s !== shape) { shape = s; rows = []; paidBox.replaceChildren(...l.paid.map((p, i) => paidRow(p.id, i))); }
    still.forEach((f) => f()); rows.forEach((f) => f());
    lPick.hidden = book.list.length < 2; addL.disabled = book.list.length >= MAX_LOANS; delL.hidden = !loanFilled(l); // 윗줄(새 차용증)은 늘 보여요 — 금액 첫 글자를 적는 순간 이 줄이 생기면서 적던 칸이 아래로 밀렸어요(12-24 화면 QA)
    lSel.replaceChildren(...book.list.map((x, i) => h("option", { value: x.id }, loanName(x, i)))); lSel.value = l.id;
    amtKo.textContent = Number(l.amt) ? `${koreanNumber(Number(l.amt))}원` : "";
    freeSeg.setValue(l.free); rateF.hidden = l.free; way.value = l.way; miss.value = l.miss;
    firstK.textContent = many ? "첫 번째 갚는 날" : "갚는 날"; nF.hidden = missF.hidden = !many; wayHint.textContent = WAY_HINT[l.way];
    // 처음 열었을 때부터 빨간 글씨가 줄줄이 나오지 않게, 적기 시작한 뒤 가장 먼저 고칠 것 하나만
    setNote(bad, loanFilled(l) && sum.bad.length ? sum.bad[0] : "");
    const g = giftGap(sum.principal, sum.rate);
    setNote(gift, (l.free || sum.rate) && g ? `세법에서는 연 ${LOAN_LAW.fairRate / 100}%보다 싸게 빌린 1년 치 이자가 ${won(LOAN_LAW.giftFloor / 10_000)}만 원 이상이면 그 금액을 증여로 봐요. 지금 조건은 1년에 ${won(g.gap)}원이라 기준${g.over ? "을 넘거나 같아요" : "보다 적어요"}. 같은 사람에게 1년 안에 또 빌린 돈이 있으면 더해서 봐요. 가족 같은 특수관계가 아니면 정당한 이유 없이 싸게 빌린 때만 해당돼요. 내 경우는 세무서나 국세상담센터(126)에 물어보세요.` : "");

    const t = sum.turns, ok = !sum.bad.length;
    dl(totals, !ok ? [] : [
      ...(sum.span && sum.rate && t.length > 1 && !(sum.span.months === 1 && !sum.span.days) ? [["첫 이자 기간", spanText(sum.span)] as [string, string]] : []),
      ...(t.length > 1 ? [["첫 번째에 갚을 돈", `${won(t[0].pay)}원`], ["두 번째에 갚을 돈", `${won(t[1].pay)}원`], [`마지막(${dateLabel(t[t.length - 1].date)})`, `${won(t[t.length - 1].pay)}원`]] as [string, string][] : []),
      ["이자 모두", `${won(sum.interest)}원`], ["원금과 이자", `${won(sum.total)}원`],
    ]);
    turnMore.hidden = !ok || t.length < 2;
    const paid = paidOf(l, sum, today()), key = JSON.stringify([t, paid.paid]);
    if (key !== turnKey) {
      turnKey = key; let cum = 0;
      turnBox.replaceChildren(t.length < 2 ? "" : h("table", {}, h("thead", {}, h("tr", {}, ["회차", "갚는 날", "원금", "이자", "갚을 돈"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, t.map((x) => { cum += x.pay; const done = cum <= paid.paid; return h("tr", { class: done ? "done" : null }, h("td", {}, String(x.no)), h("td", {}, x.date.replace(/-/g, "."), done ? h("small", {}, "갚음") : null), ...[x.principal, x.interest, x.pay].map((n) => h("td", {}, won(n)))); }))));
    }
    const some = paidRows(l).length > 0;
    dl(paidSum, !some || !ok ? [] : [["오늘까지 갚기로 한 돈", `${won(paid.due)}원`], ["갚은 돈", `${won(paid.paid)}원`], ["남은 돈", `${won(Math.max(0, paid.rest))}원`]]);
    const diff = paid.paid - paid.due;
    setNote(paidNote, !some || !ok ? "" : paid.rest < 0 ? `갚기로 한 돈보다 ${won(-paid.rest)}원 더 갚았어요.` : !paid.rest ? "모두 갚았어요." : [diff < 0 ? `오늘까지 ${won(-diff)}원을 덜 갚았어요.` : diff ? `정한 날보다 ${won(diff)}원을 먼저 갚았어요.` : "정한 대로 갚고 있어요.", paid.next ? `다음은 ${dateLabel(paid.next.date)} ${won(paid.next.amt)}원이에요.` : "", diff && sum.rate ? "늦거나 먼저 갚은 만큼의 이자는 다시 계산하지 않았어요." : ""].filter(Boolean).join(" "));
    viewRow.hidden = !some; if (!some && view === "paid") { view = "loan"; viewSeg.setValue(view); }
    const need = !ok ? needLabel(sum.bad[0]) : "";
    go.disabled = !!need; go.textContent = need || "PDF 만들기"; barV.textContent = need ? "—" : `${won(sum.total)}원`;
    schedule();
  }

  async function run(): Promise<void> {
    if (busy) return;
    const g = ++gen;
    busy = true; go.disabled = true; err.hide(); out.replaceChildren();
    try {
      prog.set(null, "PDF 만드는 중…");
      const l = loan(), who = l.to.name.trim(), made: { name: string; blob: Blob; pages: number }[] = [];
      for (const [v, t] of [["loan", "차용증"], ["paid", "갚은기록"]] as const) {
        if (v === "paid" && !paidRows(l).length) continue;
        await ensureFont(layout(v));
        if (g !== gen) return;
        const pages = layout(v), bytes = await sheetPdf(pages, () => g !== gen);
        if (!bytes) return;
        made.push({ name: `${safeName([t, who, v === "loan" ? l.date : today()].filter(Boolean).join("_"))}.pdf`, blob: new Blob([bytes], { type: "application/pdf" }), pages: pages.length });
      }
      const box = h("div", { class: "result", id: "result" }, h("h2", {}, icon("ok"), "차용증 PDF를 만들었어요"),
        ...made.map((x) => resultItem({ name: x.name, blob: x.blob, extra: `${x.pages}쪽` })), h("p", { class: "hint" }, "두 부를 인쇄해 두 사람이 서명하고 한 부씩 가져요."));
      const files = made.map((x) => new File([x.blob], x.name, { type: "application/pdf" }));
      let can = false;
      try { can = mayShare(files.length) && navigator.canShare({ files }); } catch { /* 공유를 못 하는 브라우저 */ }
      if (can) box.append(h("div", { class: "row", style: "margin-top:10px" }, h("button", { type: "button", class: "btn", onclick: once(async () => { if (await shareFiles(files) === "failed") toast("공유하지 못했어요. 내려받아서 보내 주세요."); }) }, "카톡 등으로 보내기")));
      out.replaceChildren(box);
    } catch (e) { if (g === gen) err.show(errMsg(e)); }
    finally { if (g === gen) { busy = false; prog.hide(); go.disabled = false; } }
  }

  // 다른 탭에서 적은 것 받기
  const fresh = () => { const was = JSON.stringify(book.list); if (pull() && JSON.stringify(book.list) !== was) changed(); };
  const onStore = (e: StorageEvent) => { if (e.key === PREF.loanBook || e.key === null) fresh(); }, onVis = () => { if (document.visibilityState === "visible") fresh(); };
  window.addEventListener("storage", onStore); document.addEventListener("visibilitychange", onVis);
  let lastW = 0;
  const ro = new ResizeObserver(() => { if (sheets.clientWidth !== lastW) { lastW = sheets.clientWidth; schedule(); } });
  ro.observe(sheets);
  renderAll();
  return { unmount: () => { gone = true; gen++; clearTimeout(drawT); ro.disconnect(); window.removeEventListener("storage", onStore); document.removeEventListener("visibilitychange", onVis); } };
}
