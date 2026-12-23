// 관리비 나누기 · 고지서(12-23)의 저장 모양 · 계산 · 쪽 배치(DOM 없음 — test/fee.test.ts 가 봐요). 화면은 tools-fee.ts.
//  - 요금표나 법정 값은 쓰지 않아요. 고지서에 적힌 총액을 건물에서 정한 방법대로 나누기만 해요.
//  - 세대와 항목은 달마다 따로 둬요(세대를 더하거나 지난달을 고쳐도 다른 달 금액은 그대로이게).
import { PAGE_W, PAGE_H, won, commas, qtyText, priceText, dateLabel, wrapText, ellipsis, type Measure, type Op } from "./estimate-lib.js";
import { pen, isDate, monthLabel, type Col } from "./labor-lib.js";

/** 똑같이 · 사람 수대로 · 계량기로 잰 만큼 · 세대마다 같은 금액 · 세대마다 다른 금액 */
export type Way = "same" | "people" | "meter" | "each" | "own";
/** skip = 이달은 나누지 않는 세대(빈집 등) */
export interface Unit { id: string; name: string; people: string; skip: boolean }
/** 지난 검침 · 이번 검침 · 직접 적은 사용량(있으면 이게 먼저) */
export interface Read { a: string; b: string; u: string }
/** amt 는 총액(each 는 한 세대 금액, own 은 쓰지 않음). off 는 이 항목을 내지 않는 세대 */
export interface FeeItem { id: string; name: string; way: Way; amt: string; off: string[]; meter: Record<string, Read>; own: Record<string, string> }
export type Round = 1 | 10 | 100;
export interface Month { units: Unit[]; items: FeeItem[]; paid: string[]; due: string; memo: string; round: Round }
export interface Bldg { id: string; name: string; bank: string; months: Record<string, Month> }
export interface FeeBook { list: Bldg[]; cur: string }

export const MAX_BLDG = 10, MAX_UNITS = 60, MAX_FEE_ITEMS = 12, MEMO_MAX = 120;
export const FEE_TITLE = "관리비";
export const WAYS: readonly [Way, string][] = [["same", "세대 수로 똑같이"], ["people", "사람 수대로"], ["meter", "계량기 사용량대로"], ["each", "세대마다 정해진 금액"], ["own", "세대마다 직접 적기"]];
export const wayName = (w: Way): string => WAYS.find(([k]) => k === w)![1];
export const ROUNDS: readonly [Round, string][] = [[1, "1원까지"], [10, "10원 단위"], [100, "100원 단위"]];

export const emptyMonth = (): Month => ({ units: [], items: [], paid: [], due: "", memo: "", round: 1 });
export const emptyBldg = (id: string): Bldg => ({ id, name: "", bank: "", months: {} });
export const newUnit = (id: string, name = ""): Unit => ({ id, name, people: "", skip: false });
export const newItem = (id: string, name: string, way: Way): FeeItem => ({ id, name, way, amt: "", off: [], meter: {}, own: {} });
export const bldgFilled = (b: Bldg): boolean => !!(b.name.trim() || b.bank.trim()) || Object.values(b.months).some((m) => m.units.length > 0 || m.items.length > 0);

/** '101' → '101호'. 이미 글자가 있으면 적은 그대로 */
export const unitLabel = (u: Unit, i = 0): string => { const s = u.name.trim(); return !s ? `${i + 1}번째 세대` : /^\d+$/.test(s) ? `${s}호` : s; };
export const itemLabel = (x: FeeItem, i = 0): string => x.name.trim() || `${i + 1}번째 항목`;
/** 한 번에 적은 호수를 나눠요. 이미 있는 것과 겹치는 것은 빼요 */
export function splitNames(raw: string, have: readonly Unit[]): string[] {
  const key = (s: string) => unitLabel(newUnit("", s)), seen = new Set(have.map((u, i) => unitLabel(u, i)));
  return raw.split(/[\s,，、/]+/).map((s) => s.trim().slice(0, 12)).filter((s) => s && !seen.has(key(s)) && seen.add(key(s)));
}
export const peopleText = (raw: string): string => raw.normalize("NFKC").replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 2);

/* ───── 나누기 ───── */
/** 총액을 몫대로 나눠요. 원 아래를 버리고 남은 돈은 버린 것이 큰 쪽부터 1원씩 — 더하면 총액과 똑같아요. 몫이 모두 0이면 null */
export function share(total: number, parts: readonly bigint[]): number[] | null {
  const all = parts.reduce((a, b) => a + b, 0n);
  if (all <= 0n) return null;
  const T = BigInt(total), out = parts.map((p) => Number((T * p) / all)), rest = parts.map((p) => (T * p) % all);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const i of parts.map((_, n) => n).sort((a, b) => (rest[a] === rest[b] ? a - b : rest[a] > rest[b] ? -1 : 1))) { if (left <= 0) break; out[i]++; left--; }
  return out;
}
/** '12.345' → 12345n */
const milli = (s: string): bigint => { const [i, d = ""] = s.split("."); return BigInt((i || "0") + d.padEnd(3, "0").slice(0, 3)); };
const milliText = (n: bigint): string => qtyText(`${n / 1000n}.${String(n % 1000n).padStart(3, "0")}`).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
export const emptyRead = (): Read => ({ a: "", b: "", u: "" });
/** 한 세대 사용량(1000배). 아직 모자라면 null, 이번 검침이 더 작으면 "back" */
export function usedOf(r: Read | undefined): bigint | "back" | null {
  if (r?.u) return milli(r.u);
  if (!r?.a || !r.b) return null;
  const n = milli(r.b) - milli(r.a);
  return n < 0n ? "back" : n;
}
export const usedText = (r: Read | undefined): string => { const n = usedOf(r); return typeof n === "bigint" ? milliText(n) : ""; };

/** 이달에 나눌 것이 적힌 항목인지. 총액이 비어 있으면(두 달에 한 번 오는 수도요금 등) 그달은 빼고 계산해요 */
export const billed = (x: FeeItem): boolean => (x.way === "own" ? Object.values(x.own).some((v) => Number(v) > 0) : Number(x.amt) > 0);
const takes = (x: FeeItem, u: Unit): boolean => !u.skip && !x.off.includes(u.id);

export interface Part { item: FeeItem; label: string; amount: number; how: string }
export interface FeeRow { unit: Unit; label: string; parts: Part[]; sum: number; pay: number }
export interface FeeSum {
  rows: FeeRow[]; items: { item: FeeItem; label: string; total: number; how: string }[];
  /** 고지서 합계 · 세대가 낼 돈의 합 · 끝수를 올려 더 걷히는 돈 */
  total: number; collect: number; over: number;
  /** 고쳐야 문서를 만들 수 있는 것(항목 id 와 문구) */
  bad: { item: string; text: string }[];
}
export function feeOf(m: Month): FeeSum {
  const rows: FeeRow[] = m.units.map((unit, i) => ({ unit, label: unitLabel(unit, i), parts: [], sum: 0, pay: 0 })).filter((r) => !r.unit.skip);
  const items: FeeSum["items"] = [], bad: FeeSum["bad"] = [];
  m.items.forEach((x, n) => {
    if (!billed(x)) return;
    const label = itemLabel(x, n), who = rows.filter((r) => takes(x, r.unit)), no = (text: string) => bad.push({ item: x.id, text });
    if (!who.length) { no(`${label}: 낼 세대가 없어요.`); return; }
    const amt = Number(x.amt);
    let money: number[], hows: string[], how = wayName(x.way);
    if (x.way === "each") { money = who.map(() => amt); hows = who.map(() => "세대마다 정해진 금액"); how = `한 세대 ${won(amt)}원`; }
    else if (x.way === "own") { money = who.map((r) => Number(x.own[r.unit.id]) || 0); hows = who.map(() => ""); }
    else {
      let parts: bigint[];
      if (x.way === "same") { parts = who.map(() => 1n); hows = who.map(() => `${won(amt)}원 ÷ ${who.length}세대`); how += `(${who.length}세대)`; }
      else if (x.way === "people") {
        const blank = who.filter((r) => !r.unit.people);
        if (blank.length) { no(`${label}: ${blank[0].label}${blank.length > 1 ? ` 등 ${blank.length}세대` : ""}의 사람 수를 적어 주세요.`); return; }
        parts = who.map((r) => BigInt(r.unit.people));
        const all = parts.reduce((a, b) => a + b, 0n);
        if (!all) { no(`${label}: 사람 수가 모두 0이에요.`); return; }
        hows = who.map((r) => `${all}명 가운데 ${r.unit.people}명`); how += `(${all}명)`;
      } else {
        const used = who.map((r) => usedOf(x.meter[r.unit.id])), back = who.filter((_, i) => used[i] === "back"), blank = who.filter((_, i) => used[i] === null);
        if (back.length) { no(`${label}: ${back[0].label}의 이번 검침이 지난 검침보다 작아요. 계량기를 바꿨으면 사용량 칸에 직접 적어 주세요.`); return; }
        if (blank.length) { no(`${label}: ${blank[0].label}${blank.length > 1 ? ` 등 ${blank.length}세대` : ""}의 검침 값을 적어 주세요.`); return; }
        parts = used as bigint[];
        const all = parts.reduce((a, b) => a + b, 0n);
        if (!all) { no(`${label}: 사용량이 모두 0이에요. 다른 방법으로 나눠 주세요.`); return; }
        hows = who.map((r, i) => { const q = x.meter[r.unit.id]; return `사용량 ${commas(milliText(all))} 가운데 ${commas(milliText(parts[i]))}${q.u ? "" : ` (${commas(q.a)} → ${commas(q.b)})`}`; });
        how += `(모두 ${commas(milliText(all))})`;
      }
      money = share(amt, parts) as number[];
    }
    items.push({ item: x, label, total: money.reduce((a, b) => a + b, 0), how: who.length < m.units.length && x.way !== "same" ? `${how}, ${who.length}세대` : how });
    who.forEach((r, i) => { r.parts.push({ item: x, label, amount: money[i], how: hows[i] }); r.sum += money[i]; });
  });
  for (const r of rows) r.pay = Math.ceil(r.sum / m.round) * m.round;
  const total = items.reduce((a, x) => a + x.total, 0), collect = rows.reduce((a, r) => a + r.pay, 0);
  return { rows, items, total, collect, over: collect - total, bad };
}

/* ───── 달 ───── */
const sameItem = (x: FeeItem, y: FeeItem): boolean => x.id === y.id || (!!x.name.trim() && x.name.trim() === y.name.trim());
/** ym 보다 앞에서 이 항목을 마지막으로 나눈 달의 이번 검침. 두 달에 한 번 나오는 요금은 지난달이 아니라 그 달부터 쓴 양이에요.
 *  나눈 적이 없으면 가장 가까운 앞 달에 적어 둔 검침 */
export function lastRead(b: Bldg, ym: string, item: FeeItem, unit: Unit): string {
  let near = "";
  for (const k of Object.keys(b.months).filter((x) => x < ym).sort().reverse()) {
    const m = b.months[k], x = m.items.find((y) => y.way === "meter" && y.id === item.id) ?? m.items.find((y) => y.way === "meter" && sameItem(y, item));
    const u = m.units.find((v) => v.id === unit.id) ?? m.units.find((v) => !!v.name.trim() && unitLabel(v) === unitLabel(unit)), r = x && u ? x.meter[u.id] : undefined;
    if (!x || !u || !r) continue;
    if (billed(x) && takes(x, u) && (r.b || r.u)) return r.b; // 계량기를 바꿔 사용량만 적은 달이면 빈칸 — 그 앞의 검침을 쓰면 두 번 세요
    near ||= r.b || r.a;
  }
  return near;
}
/** 비어 있는 '지난 검침' 칸을 앞 달 기록으로 채워요 */
export function seedReads(b: Bldg, ym: string, m: Month): void {
  for (const x of m.items) if (x.way === "meter") for (const u of m.units) {
    const r = x.meter[u.id];
    if (r?.a || r?.u) continue;
    const a = lastRead(b, ym, x, u);
    if (a) x.meter[u.id] = { ...(r ?? emptyRead()), a };
  }
}
/** 적힌 '지난 검침'이 앞 달 기록과 다른 세대 — 이달을 먼저 적어 둔 뒤 앞 달 검침을 고친 경우. 계량기를 바꿨을 수도 있어서 값은 바꾸지 않고 알리기만 해요 */
export function oldReads(b: Bldg, ym: string, m: Month, x: FeeItem): { label: string; last: string }[] {
  return x.way !== "meter" ? [] : m.units.flatMap((u, i) => {
    const r = x.meter[u.id], last = takes(x, u) && r?.a && !r.u ? lastRead(b, ym, x, u) : "";
    return last && milli(last) !== milli(r.a) ? [{ label: unitLabel(u, i), last }] : [];
  });
}
const monthNo = (ym: string): number => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
/** 날짜를 n 달 옮겨요. 그달에 없는 날이면 말일로, 말일이었으면 옮긴 달도 말일로(1/31 → 2/28 → 3/31) */
export function moveDate(iso: string, n: number): string {
  if (!isDate(iso)) return "";
  const lastOf = (k: number) => new Date(Date.UTC(Math.floor(k / 12), (k % 12) + 1, 0)).getUTCDate(), from = monthNo(iso), day = Number(iso.slice(8));
  const t = from + n, y = Math.floor(t / 12), mo = t % 12, last = lastOf(t);
  return `${y}-${String(mo + 1).padStart(2, "0")}-${String(day === lastOf(from) ? last : Math.min(day, last)).padStart(2, "0")}`;
}
/** 그달 것. 적은 적이 없으면 가장 가까운 앞 달(없으면 뒤 달)의 세대 · 항목 · 나누는 법을 이어받고, 고지서 총액과 입금 표시, '이달 빼기'는 비워요 */
export function monthOf(b: Bldg, ym: string): Month {
  if (b.months[ym]) return b.months[ym];
  const all = Object.keys(b.months).sort(), from = all.filter((k) => k < ym).at(-1) ?? all[0];
  if (!from) return emptyMonth();
  const m = structuredClone(b.months[from]);
  m.paid = []; m.memo = ""; m.due = moveDate(m.due, monthNo(ym) - monthNo(from));
  for (const u of m.units) u.skip = false;
  for (const x of m.items) { if (x.way !== "each") x.amt = ""; x.meter = {}; }
  seedReads(b, ym, m);
  return m;
}
/** 그달을 고치기 전에 그달 것으로 굳혀요 */
export const ownMonth = (b: Bldg, ym: string): Month => (b.months[ym] ??= monthOf(b, ym));

/* ───── 저장한 것 읽기 ───── */
const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const oneEach = <T extends { id: string }>(xs: T[]): T[] => { const seen = new Set<string>(); return xs.filter((x) => x.id && !seen.has(x.id) && seen.add(x.id)); };
function readMonth(raw: unknown): Month {
  const r = obj(raw), units = oneEach(arr(r.units).map((v) => { const u = obj(v); return { id: str(u.id, 40), name: str(u.name, 12), people: peopleText(str(u.people)), skip: u.skip === true }; })).slice(0, MAX_UNITS);
  const ids = new Set(units.map((u) => u.id)), known = (v: unknown): string[] => [...new Set(arr(v).filter((x): x is string => typeof x === "string" && ids.has(x)))];
  const per = <T>(v: unknown, f: (x: unknown) => T): Record<string, T> => Object.fromEntries(Object.entries(obj(v)).filter(([k]) => ids.has(k)).map(([k, x]) => [k, f(x)]));
  const items = oneEach(arr(r.items).map((v) => {
    const x = obj(v), way = WAYS.find(([k]) => k === x.way)?.[0] ?? "same";
    return { id: str(x.id, 40), name: str(x.name, 20), way, amt: priceText(str(x.amt)), off: known(x.off), meter: per(x.meter, (q) => { const o = obj(q); return { a: qtyText(str(o.a)), b: qtyText(str(o.b)), u: qtyText(str(o.u)) }; }), own: per(x.own, (q) => priceText(str(q))) };
  })).slice(0, MAX_FEE_ITEMS);
  return { units, items, paid: known(r.paid), due: isDate(str(r.due)) ? str(r.due) : "", memo: str(r.memo, MEMO_MAX), round: r.round === 10 || r.round === 100 ? r.round : 1 };
}
/** 모양이 틀린 것은 빼고 읽어요. 쓸 것이 없으면 null */
export function readFee(raw: string | null): FeeBook | null {
  let v: unknown;
  try { v = JSON.parse(raw || "null"); } catch { return null; }
  const list = oneEach(arr(obj(v).list).map((x) => {
    const b = obj(x);
    return { id: str(b.id, 40), name: str(b.name, 40), bank: str(b.bank, 60), months: Object.fromEntries(Object.entries(obj(b.months)).filter(([k]) => /^20\d\d-(0[1-9]|1[0-2])$/.test(k)).map(([k, m]) => [k, readMonth(m)])) };
  })).slice(0, MAX_BLDG);
  if (!list.length) return null;
  const cur = str(obj(v).cur, 40);
  return { list, cur: list.some((b) => b.id === cur) ? cur : list[0].id };
}
/** 백업 파일의 기록을 더해요. 같은 건물이면 지금 있는 달은 두고 없는 달만 넣어요 */
export function mergeFee(now: FeeBook, add: FeeBook): { months: number; left: number } {
  let months = 0, left = 0;
  if (now.list.length === 1 && !bldgFilled(now.list[0])) now.list.length = 0;
  for (const a of add.list) {
    const b = now.list.find((x) => x.id === a.id);
    if (!b) { if (now.list.length < MAX_BLDG) { now.list.push(structuredClone(a)); months += Object.keys(a.months).length; } else left++; continue; }
    months += Object.keys(a.months).filter((k) => !b.months[k]).length;
    b.months = { ...structuredClone(a.months), ...b.months }; b.name ||= a.name; b.bank ||= a.bank;
  }
  if (!now.list.some((b) => b.id === now.cur)) now.cur = now.list[0].id;
  return { months, left };
}

/* ───── 단톡방 글 ───── */
export const docTitle = (b: Bldg, ym: string): string => `${b.name.trim() ? `${b.name.trim()} ` : ""}${Number(ym.slice(5))}월분 관리비`;
const overText = (s: FeeSum, round: Round): string => (s.over ? `세대마다 ${round}원 단위로 올려서 고지서 합계보다 ${won(s.over)}원 많아요.` : "");
/** 누가 냈는지는 넣지 않아요 */
export function chatText(b: Bldg, ym: string, m: Month, s: FeeSum = feeOf(m)): string {
  return [
    `[${docTitle(b, ym)}]`, "", ...s.items.map((x) => `${x.label} ${won(x.total)}원 · ${x.how}`), "", ...s.rows.map((r) => `${r.label} ${won(r.pay)}원`), "",
    `합계 ${won(s.collect)}원`, overText(s, m.round), m.due && `${dateLabel(m.due)}까지`, b.bank.trim() && `입금 ${b.bank.trim()}`, m.memo.trim(),
  ].filter((x, i, a) => x || (a[i - 1] !== "" && x === "")).join("\n").trim();
}

/* ───── 쪽 배치 ───── */
const M = 40, W = PAGE_W - M * 2, SUB = "#5b6270", HEAD = "#2b3a55", TINT = "#eef1f6", RULE = "#a9b0bb";
/** 게시판에 붙이는 전체 표: 항목마다 총액과 나눈 방법 → 세대별 금액 → 검침 */
export function layoutTable(b: Bldg, ym: string, m: Month, measure: Measure, s: FeeSum = feeOf(m)): Op[][] {
  const p = pen(measure, `${docTitle(b, ym)} ${monthLabel(ym)}`);
  p.cell(docTitle(b, ym), M, p.y, W, 30, 21, { bold: true, align: "center" });
  p.y += 36;
  p.text(monthLabel(ym), PAGE_W / 2, p.y + 2, 10.5, { align: "center", color: SUB });
  p.y += 20;
  p.table([{ k: "항목", w: 130 }, { k: "나눈 방법", w: W - 230 }, { k: "금액(원)", w: 100, align: "right" }], s.items.map((x) => [x.label, x.how, won(x.total)]), { total: ["합계", "", won(s.total)] });
  p.y += 18;

  // 세대별 금액: 항목이 많으면 표를 나눠요. 칸 폭은 가장 긴 금액에 맞춰 숫자가 두 줄로 쪼개지지 않게
  const S = 9, wide = (xs: string[]) => Math.max(...xs.map((x) => measure(x, S, false))) + 13, first = 74, last = Math.max(76, wide(s.rows.map((r) => won(r.pay))));
  const need = Math.max(58, wide(s.rows.flatMap((r) => r.parts.map((q) => won(q.amount)))));
  const per = Math.max(1, Math.floor((W - first - last) / need)), groups: FeeSum["items"][] = [];
  for (let i = 0; i < s.items.length; i += per) groups.push(s.items.slice(i, i + per));
  p.head("세대별 금액(원)");
  groups.forEach((g, n) => {
    const end = n === groups.length - 1, w = (W - first - (end ? last : 0)) / g.length;
    const cols: Col[] = [{ k: "세대", w: first }, ...g.map((x): Col => ({ k: x.label, w, align: "right" })), ...(end ? [{ k: "낼 금액", w: last, align: "right" } as Col] : [])];
    const cell = (r: FeeRow, x: FeeItem) => { const q = r.parts.find((y) => y.item === x); return q ? won(q.amount) : "-"; };
    p.table(cols, s.rows.map((r) => [r.label, ...g.map((x) => cell(r, x.item)), ...(end ? [won(r.pay)] : [])]), { size: S, row: 18, total: ["합계", ...g.map((x) => won(x.total)), ...(end ? [won(s.collect)] : [])] });
    p.y += 12;
  });
  const notes = [overText(s, m.round), m.due && `납부 기한  ${dateLabel(m.due)}`, b.bank.trim() && `입금 계좌  ${b.bank.trim()}`, m.memo.trim()].filter(Boolean).flatMap((x) => p.wrap(x, W, 10));
  for (const x of notes) { p.room(16); p.text(x, M, p.y + 5, 10); p.y += 15; }
  p.y += 10;

  for (const { item: x, label } of s.items) if (x.way === "meter") {
    const rows = s.rows.filter((r) => takes(x, r.unit));
    p.head(`${label} 검침`);
    p.table([{ k: "세대", w: W * 0.25 }, { k: "지난 검침", w: W * 0.25, align: "right" }, { k: "이번 검침", w: W * 0.25, align: "right" }, { k: "사용량", w: W * 0.25, align: "right" }],
      rows.map((r) => { const q = x.meter[r.unit.id]; return [r.label, commas(q.a) || "-", commas(q.b) || "-", commas(usedText(q))]; }), { size: S, row: 17 });
    p.y += 14;
  }
  return p.done();
}

/** 세대마다 한 장(A4 반쪽)씩, 한 쪽에 두 장. 가운데 점선을 따라 잘라요 */
export function layoutBills(b: Bldg, ym: string, m: Month, measure: Measure, s: FeeSum = feeOf(m)): Op[][] {
  const pages: Op[][] = [], half = PAGE_H / 2, rows = s.rows.filter((r) => r.pay > 0);
  rows.forEach((r, n) => {
    if (n % 2 === 0) {
      pages.push([]);
      for (let x = M; x < M + W; x += 9) pages.at(-1)!.push({ t: "line", x1: x, y1: half, x2: Math.min(x + 5, M + W), y2: half, w: 0.6, color: RULE });
    }
    bill(pages.at(-1)!, n % 2 ? half : 0, r);
  });
  return pages;

  function bill(ops: Op[], top: number, r: FeeRow): void {
    let y = top + 28;
    const text = (t: string, x: number, yy: number, size: number, o: { bold?: boolean; align?: "left" | "center" | "right"; color?: string } = {}) => { if (t) ops.push({ t: "text", s: t, x, y: yy, size, ...o }); };
    /** 한 줄: 넘치면 줄이고, 금액이 아니면 줄임표 */
    const cell = (t: string, x: number, yy: number, w: number, h: number, size: number, o: { bold?: boolean; align?: "left" | "center" | "right"; color?: string; full?: boolean } = {}) => {
      const { full, ...rest } = o, inner = w - 12;
      while (size > (full ? 3 : 6.5) && measure(t, size, !!o.bold) > inner) size -= 0.5;
      if (!full && measure(t, size, !!o.bold) > inner) t = ellipsis(t, (q) => measure(q, size, !!o.bold) <= inner);
      text(t, o.align === "right" ? x + w - 6 : o.align === "center" ? x + w / 2 : x + 6, yy + h / 2, size, rest);
    };
    const line = (yy: number, w = 0.6, color = RULE) => ops.push({ t: "line", x1: M, y1: yy, x2: M + W, y2: yy, w, color });
    const box = (yy: number, h: number, color: string) => ops.push({ t: "fill", x: M, y: yy, w: W, h, color });
    cell(docTitle(b, ym), M - 6, y, W - 100, 24, 16, { bold: true });
    text(monthLabel(ym), M + W, y + 12, 10, { align: "right", color: SUB });
    y += 30; line(y, 1, HEAD); box(y, 40, TINT);
    cell(r.label, M, y, W * 0.4, 40, 17, { bold: true });
    cell(`${won(r.pay)}원`, M + W * 0.4, y, W * 0.6, 40, 19, { bold: true, align: "right", full: true });
    y += 40; line(y, 1, HEAD); y += 8;
    const c1 = 130, c3 = 96, R = 16.5;
    text("항목", M + 6, y + 8, 8.5, { color: SUB }); text("계산", M + c1 + 6, y + 8, 8.5, { color: SUB }); text("금액(원)", M + W - 6, y + 8, 8.5, { color: SUB, align: "right" });
    y += 16; line(y);
    for (const q of r.parts) {
      cell(q.label, M, y, c1, R, 9.5); cell(q.how, M + c1, y, W - c1 - c3, R, 9, { color: SUB }); cell(won(q.amount), M + W - c3, y, c3, R, 9.5, { align: "right", full: true });
      y += R; line(y);
    }
    if (r.pay !== r.sum) { cell(`${m.round}원 단위로 올림`, M, y, c1, R, 9.5); cell(won(r.pay - r.sum), M + W - c3, y, c3, R, 9.5, { align: "right" }); y += R; line(y); }
    y += 10;
    for (const [k, v] of [["납부 기한", dateLabel(m.due)], ["입금 계좌", b.bank.trim()]]) if (v) { text(k, M + 6, y + 6, 9, { color: SUB }); cell(v, M + 58, y - 2, W - 58, 16, 10.5, { bold: true }); y += 17; }
    for (const t of wrapText(m.memo.replace(/\s+/g, " ").trim(), W - 12, (q) => measure(q, 9, false)).filter(Boolean).slice(0, 4)) { text(t, M + 6, y + 6, 9); y += 12.5; }
  }
}
