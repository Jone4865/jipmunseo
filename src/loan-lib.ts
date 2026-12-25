// 차용증 · 상환표 · 갚은 기록의 계산 · 저장 모양 · 쪽 배치(DOM 없음 — test/loan.test.ts 가 봐요). 화면은 tools-loan.ts.
// 이자는 돈을 건넨 날부터 세요(민법 제600조). 한 달을 꽉 채운 기간은 연 이율 ÷ 12, 남는 날은 연 이율 ÷ 365 × 날수, 회차마다 원 아래는 버려요.
// 회차 날짜는 앞 회차가 아니라 첫 날짜에서 세요 — 앞 회차에서 세면 1/31 → 2/28 뒤가 3/28 이 돼요.
import { PAGE_W, commas, dateLabel, koreanNumber, priceText, won, type Measure, type Op } from "./estimate-lib.js";
import { DOW, dowOf, isDate, moveMonthDay, pen, type Col } from "./labor-lib.js";

/** 법에서 정한 값. 2026-12-23 국가법령정보센터(law.go.kr)에서 봤어요. 바뀌면 public/loan.html 도 같이 고쳐요(시험이 맞춰 봐요) */
export const LOAN_LAW = {
  /** 최고 이자율 연 20%(%×100) — 이자제한법 제2조제1항의 최고이자율에 관한 규정, 2021-07-07 시행 */
  maxRate: 2000,
  /** 적정 이자율 연 4.6%(%×100) — 상증세법 시행령 제31조의4① → 시행규칙 제10조의5 → 법인세법 시행규칙 제43조②(1,000분의 46) */
  fairRate: 460,
  /** 이 금액 '미만'이면 증여로 보지 않아요 — 상증세법 제41조의4①, 시행령 제31조의4② */
  giftFloor: 10_000_000,
} as const;

export type LoanWay = "once" | "interest" | "annuity" | "principal";
export const LOAN_WAYS: readonly (readonly [LoanWay, string])[] = [
  ["once", "갚는 날에 한 번에"], ["annuity", "매달 같은 금액(원리금균등)"], ["principal", "매달 같은 원금(원금균등)"], ["interest", "이자만 매달, 원금은 마지막에"],
];
export interface Person { name: string; birth: string; tel: string; addr: string }
/** 갚은 기록은 회차가 아니라 날짜와 금액으로 둬요 — 조건을 고쳐도 다른 회차에 붙지 않게 */
export interface Paid { id: string; date: string; amt: string }
export interface Loan {
  id: string; amt: string; date: string; free: boolean; rate: string; way: LoanWay;
  /** 갚는 날(한 번에) 또는 첫 번째 갚는 날 */
  first: string; n: string; late: string; miss: "" | "2" | "3";
  from: Person; to: Person; bank: string; memo: string; sign: string; paid: Paid[];
}
export interface LoanBook { list: Loan[]; cur: string }
export const MAX_LOANS = 20, MAX_TIMES = 360, MAX_PAID = 500, LOAN_MEMO = 500;

export const emptyPerson = (): Person => ({ name: "", birth: "", tel: "", addr: "" });
export const emptyLoan = (id: string, today: string): Loan => ({
  id, amt: "", date: today, free: false, rate: "", way: "once", first: "", n: "12", late: "", miss: "", from: emptyPerson(), to: emptyPerson(), bank: "", memo: "", sign: today, paid: [],
});
export const loanFilled = (l: Loan): boolean => !!(l.amt || l.rate || l.paid.length) || [...Object.values(l.from), ...Object.values(l.to), l.bank, l.memo].some((s) => !!s.trim());
export const loanName = (l: Loan, i = 0): string => {
  const who = [l.from.name.trim(), l.to.name.trim()];
  return `${who[0] || who[1] ? `${who[0] || "?"} → ${who[1] || "?"}` : `차용증 ${i + 1}`}${l.amt ? ` · ${commas(l.amt)}원` : ""}`;
};

/* ───── 칸 ───── */
/** 이율(%): 정수 두 자리, 소수 둘째 자리까지 */
export function rateText(raw: string): string {
  const m = /^(\d*)(\.\d*)?/.exec(raw.normalize("NFKC").replace(/,/g, ".").replace(/[^\d.]/g, ""));
  if (!m || !(m[1] || m[2])) return "";
  return (m[1].replace(/^0+(?=\d)/, "").slice(0, 2) || "0") + (m[2] ? m[2].slice(0, 3) : "");
}
/** 이율 글자 → %×100 정수(4.6 → 460). 소수로 곱하지 않으려고요 */
export const rateOf = (s: string): number => { const [i, d = ""] = s.split("."); return Number(i || 0) * 100 + Number(d.padEnd(2, "0").slice(0, 2)); };
export const rateLabel = (s: string): string => String(rateOf(s) / 100);
export const timesText = (raw: string): string => raw.normalize("NFKC").replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 3);
const monthly = (l: Loan): boolean => l.way !== "once";

/* ───── 이자 ───── */
const dayNo = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
/** 두 날짜 사이를 꽉 찬 달과 남는 날로 */
export function spanOf(a: string, b: string): { months: number; days: number } {
  let m = (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  if (moveMonthDay(a, m) > b) m--;
  return { months: m, days: dayNo(b) - dayNo(moveMonthDay(a, m)) };
}
/** 원금 × 연 이율 × (달 ÷ 12 + 날 ÷ 365), 원 아래 버림 */
export const interestOf = (principal: number, rate: number, s: { months: number; days: number }): number =>
  Number((BigInt(principal) * BigInt(rate) * BigInt(s.months * 365 + s.days * 12)) / BigInt(10_000 * 12 * 365));
export const spanText = (s: { months: number; days: number }): string => [s.months && `${s.months}달`, s.days && `${s.days}일`].filter(Boolean).join(" ") || "0일";

export interface Turn { no: number; date: string; principal: number; interest: number; pay: number; left: number }
/** 아래 '만들기' 단추에 쓸 짧은 말 — 화면 밖 칸을 찾지 않아도 무엇이 비었는지 보이게 */
export function needLabel(bad: string): string {
  if (bad.startsWith("빌린 금액을")) return "금액을 적어 주세요";
  if (bad.startsWith("돈을 건넨 날")) return "건넨 날을 적어 주세요";
  if (bad.startsWith("이율을 적어")) return "이율을 적어 주세요";
  if (bad.includes("까지 적을 수 있어요") && !bad.includes("횟수")) return "이율을 확인해 주세요";
  if (bad.includes("매달 낼 이자")) return "갚는 방법을 골라 주세요";
  if (bad.endsWith("갚는 날을 적어 주세요.")) return "갚는 날을 적어 주세요";
  if (bad.includes("뒤여야")) return "갚는 날을 확인해 주세요";
  return "횟수를 확인해 주세요";
}
export interface LoanSum { bad: string[]; turns: Turn[]; principal: number; interest: number; total: number; rate: number; span: { months: number; days: number } | null }

export function loanOf(l: Loan): LoanSum {
  const P = Number(l.amt) || 0, rate = l.free ? 0 : rateOf(l.rate), n = monthly(l) ? Number(l.n) || 0 : 1, bad: string[] = [];
  if (!P) bad.push("빌린 금액을 적어 주세요.");
  if (!isDate(l.date)) bad.push("돈을 건넨 날을 적어 주세요.");
  if (!l.free && !rate) bad.push("이율을 적어 주세요. 이자를 받지 않으면 ‘이자 없음’을 골라 주세요.");
  if (rate > LOAN_LAW.maxRate) bad.push(`이자는 연 ${LOAN_LAW.maxRate / 100}%까지 적을 수 있어요(이자제한법).`);
  if (rateOf(l.late) > LOAN_LAW.maxRate) bad.push(`늦게 갚을 때 이율도 연 ${LOAN_LAW.maxRate / 100}%까지 적을 수 있어요.`);
  if (l.free && l.way === "interest") bad.push("이자가 없으면 매달 낼 이자도 없어요. 다른 갚는 방법을 골라 주세요.");
  if (!isDate(l.first)) bad.push(monthly(l) ? "첫 번째 갚는 날을 적어 주세요." : "갚는 날을 적어 주세요.");
  else if (isDate(l.date) && l.first <= l.date) bad.push("갚는 날은 돈을 건넨 날보다 뒤여야 해요.");
  if (n < 1 || n > MAX_TIMES) bad.push(`갚는 횟수는 1번부터 ${MAX_TIMES}번까지 적을 수 있어요.`);
  else if (P && P < n) bad.push("빌린 금액보다 갚는 횟수가 많아요.");
  const none: LoanSum = { bad, turns: [], principal: P, interest: 0, total: P, rate, span: null };
  if (bad.length) return none;

  const span = spanOf(l.date, l.first), MONTH = { months: 1, days: 0 }, r = rate / 10_000 / 12;
  const even = Math.floor(P / n), same = rate ? Math.round((P * r) / (1 - (1 + r) ** -n)) : even;
  const turns: Turn[] = [];
  let left = P;
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    // 첫 기간이 한 달이 아니어도 원금은 한 달치 이자로 나눠요 — 그래야 다음 달부터 내는 돈이 같아요
    const want = l.way === "annuity" ? same - (rate ? interestOf(left, rate, MONTH) : 0) : l.way === "principal" ? even : 0;
    const principal = last ? left : Math.min(left, Math.max(0, want)), interest = interestOf(left, rate, i ? MONTH : span);
    left -= principal;
    turns.push({ no: i + 1, date: moveMonthDay(l.first, i), principal, interest, pay: principal + interest, left });
  }
  const interest = turns.reduce((a, t) => a + t.interest, 0);
  return { bad, turns, principal: P, interest, total: P + interest, rate, span };
}

/** 적정 이자율로 계산한 1년 이자와의 차이(원금이 그대로일 때). 적정 이자율 이상이면 null */
export function giftGap(P: number, rate: number): { gap: number; over: boolean } | null {
  if (!P || rate >= LOAN_LAW.fairRate) return null;
  const x = BigInt(P) * BigInt(LOAN_LAW.fairRate - rate);
  return { gap: Number(x / 10_000n), over: x >= BigInt(LOAN_LAW.giftFloor) * 10_000n };
}

/* ───── 갚은 기록 ───── */
export const paidRows = (l: Loan): (Paid & { n: number; sum: number })[] => {
  let sum = 0;
  return l.paid.filter((p) => isDate(p.date) && Number(p.amt)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((p) => ({ ...p, n: Number(p.amt), sum: (sum += Number(p.amt)) }));
};
export interface PaidSum { paid: number; due: number; rest: number; next: { no: number; date: string; amt: number } | null }
/** 오늘까지 갚기로 한 돈과 실제로 갚은 돈. 이자를 다시 계산하지는 않아요 */
export function paidOf(l: Loan, s: LoanSum, today: string): PaidSum {
  const paid = paidRows(l).reduce((a, p) => a + p.n, 0), due = s.turns.filter((t) => t.date <= today).reduce((a, t) => a + t.pay, 0);
  let cum = 0, next: PaidSum["next"] = null;
  for (const t of s.turns) { cum += t.pay; if (cum > paid) { next = { no: t.no, date: t.date, amt: cum - paid }; break; } }
  return { paid, due, rest: s.total - paid, next };
}

/* ───── 저장한 것 읽기 ───── */
const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const day = (v: unknown): string => (isDate(str(v)) ? str(v) : "");
const oneEach = <T extends { id: string }>(xs: T[]): T[] => { const seen = new Set<string>(); return xs.filter((x) => x.id && !seen.has(x.id) && seen.add(x.id)); };
const person = (v: unknown): Person => { const o = obj(v); return { name: str(o.name, 40), birth: day(o.birth), tel: str(o.tel, 30), addr: str(o.addr, 100) }; };
/** 모양이 틀린 것은 빼고 읽어요. 쓸 것이 없으면 null */
export function readLoans(raw: string | null): LoanBook | null {
  let v: unknown;
  try { v = JSON.parse(raw || "null"); } catch { return null; }
  const list = oneEach(arr(obj(v).list).map((x): Loan => {
    const o = obj(x);
    return {
      id: str(o.id, 40), amt: priceText(str(o.amt)), date: day(o.date), free: o.free === true, rate: rateText(str(o.rate)), way: LOAN_WAYS.find(([k]) => k === o.way)?.[0] ?? "once",
      first: day(o.first), n: timesText(str(o.n)), late: rateText(str(o.late)), miss: o.miss === "2" || o.miss === "3" ? o.miss : "",
      from: person(o.from), to: person(o.to), bank: str(o.bank, 60), memo: str(o.memo, LOAN_MEMO), sign: day(o.sign),
      paid: oneEach(arr(o.paid).map((q) => { const p = obj(q); return { id: str(p.id, 40), date: day(p.date), amt: priceText(str(p.amt)) }; })).slice(0, MAX_PAID),
    };
  })).slice(0, MAX_LOANS);
  if (!list.length) return null;
  const cur = str(obj(v).cur, 40);
  return { list, cur: list.some((l) => l.id === cur) ? cur : list[0].id };
}
/** 백업을 더해요. 같은 차용증이면 지금 것을 두고, 없는 갚은 기록만 넣어요 */
export function mergeLoans(now: LoanBook, add: LoanBook): { loans: number; paid: number; left: number } {
  let loans = 0, paid = 0, left = 0;
  if (now.list.length === 1 && !loanFilled(now.list[0])) now.list.length = 0;
  for (const a of add.list) {
    if (!loanFilled(a)) continue;
    const l = now.list.find((x) => x.id === a.id);
    if (!l) { if (now.list.length < MAX_LOANS) { now.list.push(structuredClone(a)); loans++; } else left++; continue; }
    const more = a.paid.filter((p) => !l.paid.some((q) => q.id === p.id)).slice(0, MAX_PAID - l.paid.length);
    l.paid.push(...structuredClone(more)); paid += more.length;
  }
  if (!now.list.length) now.list.push(structuredClone(add.list[0]));
  if (!now.list.some((l) => l.id === now.cur)) now.cur = now.list[0].id;
  return { loans, paid, left };
}

/* ───── 쪽 배치 ───── */
const M = 40, W = PAGE_W - M * 2, SUB = "#5b6270", HEAD = "#2b3a55";
const withDow = (iso: string): string => `${iso.replace(/-/g, ".")} (${DOW[dowOf(iso)]})`;
const spread = (s: string): string => [...s].join("  ");
type Pen = ReturnType<typeof pen>;

/** 이자를 센 방법 — 표만 보고도 다시 계산해 볼 수 있게 문서에도 적어요 */
export function ruleText(l: Loan, s: LoanSum): string {
  if (!s.rate || !s.span) return "";
  const first = `${dateLabel(l.date)}부터 ${dateLabel(l.first)}까지 ${spanText(s.span)}`;
  return `이자는 남은 원금에 연 ${rateLabel(l.rate)}%로 계산함. 한 달은 연 이율의 12분의 1, 한 달이 안 되는 날은 연 이율을 365로 나눈 값에 날수를 곱하고 원 아래는 버림. ${monthly(l) ? "첫 이자 기간은" : "이자 기간은"} ${first}.`;
}
/** 차용증의 '갚는 방법' */
export function wayText(l: Loan, s: LoanSum): string[] {
  const t = s.turns;
  if (!t.length) return [""];
  const end = t[t.length - 1], every = t.length > 1 ? `${dateLabel(l.first)}부터 ${dateLabel(end.date)}까지 매달 ${Number(l.first.slice(8))}일(그날이 없는 달은 말일)에 ${t.length}번` : `${dateLabel(l.first)}에`;
  if (l.way === "once") return [`${dateLabel(l.first)}에 한 번에 갚음`, s.interest ? `원금 ${won(s.principal)}원 + 이자 ${won(s.interest)}원 = ${won(s.total)}원` : `${won(s.total)}원`];
  const how = l.way === "interest" ? "이자를 내고, 원금은 마지막 날에 한 번에 갚음" : `${s.rate ? (l.way === "annuity" ? "원금과 이자를 더한 금액이 같도록" : "원금을 똑같이 나누고 이자를 더해") : "똑같이"} 나눠 갚음`;
  return [`${every} ${how}`, t.length > 1 ? "날짜와 금액은 붙임 상환표에 따름" : `원금 ${won(end.principal)}원${end.interest ? ` + 이자 ${won(end.interest)}원 = ${won(end.pay)}원` : ""}`];
}

function signs(p: Pen, sides: [string, Person][], date: string): void {
  const sideW = (W - 16) / 2, S = 9.5;
  const cells = sides.map(([, w]) => ([["이름", w.name], ["생년월일", dateLabel(w.birth)], ["연락처", w.tel], ["주소", w.addr]] as [string, string][]).map(([k, v], i) => {
    const ls = p.wrap(v.trim(), sideW - 62 - (i ? 0 : 62), S);
    return { k, ls, seal: !i, h: Math.max(i ? 20 : 26, ls.length * 12 + 8) };
  }));
  p.room(56 + Math.max(...cells.map((c) => c.reduce((a, x) => a + x.h, 0)))); p.y += 22;
  p.text(dateLabel(date) || "          년          월          일", PAGE_W / 2, p.y, 11, { align: "center" });
  p.y += 16;
  let bottom = p.y;
  sides.forEach(([who], c) => {
    const x = M + c * (sideW + 16); let y = p.y;
    p.text(who, x, y + 8, 11, { bold: true, color: HEAD }); y += 18; p.line(x, y, x + sideW, y, 1, HEAD);
    for (const { k, ls, seal, h } of cells[c]) {
      p.text(k, x + 2, y + h / 2, 9, { color: SUB }); ls.forEach((s, j) => p.text(s, x + 60, y + h / 2 + (j - (ls.length - 1) / 2) * 12, S));
      if (seal) p.text("(서명 또는 인)", x + sideW - 2, y + h / 2, 8.5, { align: "right", color: SUB });
      y += h; p.line(x, y, x + sideW, y);
    }
    bottom = Math.max(bottom, y);
  });
  p.y = bottom;
}

const people = (l: Loan): [string, Person][] => [["빌려준 사람(채권자)", l.from], ["빌린 사람(채무자)", l.to]];
export function layoutLoan(l: Loan, measure: Measure, s: LoanSum = loanOf(l)): Op[][] {
  const p = pen(measure, "차용증"), LAB = 84, S = 10, LH = 14.5;
  p.text(spread("차용증"), PAGE_W / 2, p.y + 14, 23, { bold: true, align: "center" });
  p.y += 44;
  p.line(M, p.y, M + W, p.y, 1, HEAD); p.box(M, p.y, W, 38);
  p.cell("빌린 금액", M, p.y, LAB, 38, 11, { bold: true });
  p.cell(`일금 ${koreanNumber(s.principal)}원정`, M + LAB, p.y, W - LAB - 150, 38, 13, { bold: true });
  p.cell(`₩${won(s.principal)}`, M + W - 150, p.y, 150, 38, 13, { bold: true, align: "right" });
  p.y += 38; p.line(M, p.y, M + W, p.y, 1, HEAD); p.y += 12;
  const say = `빌린 사람은 ${dateLabel(l.date)}에 빌려준 사람에게서 위 금액을 받았고, 아래와 같이 갚기로 약속합니다.`;
  for (const x of p.wrap(say, W, S)) { p.text(x, M, p.y + 5, S); p.y += LH; }
  p.y += 6; p.line(M, p.y, M + W, p.y, 1, HEAD);
  let no = 0;
  const row = (label: string, lines: string[]) => {
    const ls = lines.flatMap((x) => (x ? p.wrap(x, W - LAB - 14, S) : [])), h = Math.max(1, ls.length) * LH + 10;
    if (p.room(h)) p.line(M, p.y, M + W, p.y, 1, HEAD);
    p.box(M, p.y, LAB, h); p.cell(`${++no}. ${label}`, M, p.y, LAB, h, 9.5, { bold: true });
    ls.forEach((x, i) => p.text(x, M + LAB + 8, p.y + 5 + LH * (i + 0.5), S));
    p.y += h; p.line(M, p.y, M + W, p.y);
  };
  row("이자", s.rate ? [`연 ${rateLabel(l.rate)}%`, ruleText(l, s)] : ["없음(무이자)"]);
  row("갚는 방법", wayText(l, s));
  row("갚는 곳", [l.bank.trim()]);
  const late = rateOf(l.late), many = s.turns.length > 1;
  const slow = [late && `정한 날까지 갚지 않은 원금에는 다음 날부터 갚는 날까지 연 ${rateLabel(l.late)}%의 지연손해금을 더함`, many && l.miss && `정한 날에 갚지 않은 것이 이어서 ${l.miss}번이 되면, 빌려준 사람은 남은 원금을 한 번에 갚으라고 요구할 수 있음`].filter((x): x is string => !!x);
  if (slow.length) row("늦게 갚을 때", slow);
  if (l.memo.trim()) row("그 밖의 약속", l.memo.trim().split("\n"));
  row("보관", ["이 차용증을 두 부 써서 한 부씩 가짐"]);
  signs(p, people(l), l.sign);

  if (many) {
    p.room(9999); // 상환표는 새 쪽에서
    p.text("붙임  상환표", M, p.y + 8, 15, { bold: true, color: HEAD }); p.y += 24;
    p.text([`원금 ${won(s.principal)}원`, s.rate ? `연 ${rateLabel(l.rate)}%` : "이자 없음", `${s.turns.length}번`].join("  ·  "), M, p.y + 5, 10, { color: SUB }); p.y += 18;
    const w = (W - 40 - 96) / 4, num = (k: string): Col => ({ k, w, align: "right" });
    p.table([{ k: "회차", w: 40, align: "center" }, { k: "갚는 날", w: 96, align: "center" }, num("원금(원)"), num("이자(원)"), num("갚을 돈(원)"), num("남은 원금(원)")],
      s.turns.map((t) => [String(t.no), withDow(t.date), won(t.principal), won(t.interest), won(t.pay), won(t.left)]), { size: 9, row: 18, total: ["합계", "", won(s.principal), won(s.interest), won(s.total), ""] });
    p.y += 10;
    for (const x of p.wrap(ruleText(l, s), W, 9)) { p.room(13); p.text(x, M, p.y + 5, 9, { color: SUB }); p.y += 12.5; }
  }
  return p.done();
}

/** 갚은 기록: 빌려준 사람이 서명하면 받은 확인이 돼요 */
export function layoutPaid(l: Loan, today: string, measure: Measure, s: LoanSum = loanOf(l)): Op[][] {
  const p = pen(measure, "갚은 기록"), rows = paidRows(l), sum = rows.at(-1)?.sum ?? 0;
  p.text(spread("갚은 기록"), PAGE_W / 2, p.y + 14, 23, { bold: true, align: "center" });
  p.y += 44; p.line(M, p.y, M + W, p.y, 1, HEAD);
  for (const [k, v] of [["빌려준 사람", l.from.name.trim()], ["빌린 사람", l.to.name.trim()], ["빌린 돈", `${dateLabel(l.date)} · ${won(s.principal)}원 · ${s.rate ? `연 ${rateLabel(l.rate)}%` : "이자 없음"}`]]) {
    p.box(M, p.y, 84, 22); p.cell(k, M, p.y, 84, 22, 9.5, { bold: true }); p.cell(v, M + 86, p.y, W - 86, 22, 10); p.y += 22; p.line(M, p.y, M + W, p.y);
  }
  p.y += 14;
  p.table([{ k: "번째", w: 50, align: "center" }, { k: "갚은 날", w: 155, align: "center" }, { k: "갚은 금액(원)", w: (W - 205) / 2, align: "right" }, { k: "모두 더하면(원)", w: (W - 205) / 2, align: "right" }],
    rows.map((r, i) => [String(i + 1), withDow(r.date), won(r.n), won(r.sum)]), { size: 9.5, row: 19, total: ["합계", "", won(sum), ""] });
  p.y += 16;
  p.room(20); p.text("빌려준 사람은 위 금액을 받았음을 확인합니다.", M, p.y + 5, 10); p.y += 12;
  signs(p, people(l), today);
  return p.done();
}
