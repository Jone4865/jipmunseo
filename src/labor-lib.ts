// 근로계약서 · 임금명세서의 계산 · 저장한 것 읽기 · 쪽 배치(DOM 없음 — test/labor.test.ts 가 봐요). 화면은 tools-labor.ts, 법정 값은 labor-rates.ts.
// 시간은 모두 분(정수)으로 세고, 금액은 항목마다 시간을 다 더한 뒤 한 번만 원 단위로 맞춰요(명세서의 계산식과 금액이 어긋나지 않게).
import { LAW, BIZ_TAX, bizTaxOn, LOCAL_TAX, RATES, ratesOf, pensionBounds } from "./labor-rates.js";
import { PAGE_W, PAGE_H, commas, won, wrapText, ellipsis, dateLabel, priceText, type Measure, type Op } from "./estimate-lib.js";

export type LaborType = "contract" | "pay";
export const TITLES: Record<LaborType, string> = { contract: "근로계약서", pay: "임금명세서" };
export interface Boss { name: string; ceo: string; tel: string; addr: string }
export interface Worker { name: string; birth: string; tel: string; addr: string }
/** 요일 하나의 정한 시간(0=일 … 6=토). 끝이 시작보다 이르면 다음 날이에요 */
export interface Shift { on: boolean; s: string; e: string; b: string }
/**
 * 그날 한 일: work 근무(정한 날이 아니면 추가 근무) · swap 근무일을 바꿔 나옴(가산 없음) · holiday 휴일근무 · paid 유급휴가·유급휴일 ·
 * rest 쉼(결근 아님) · absent 결근
 */
export type Kind = "work" | "swap" | "holiday" | "paid" | "rest" | "absent";
export interface Day { k: Kind; s: string; e: string; b: string }
export interface Extra { name: string; amt: string; free: boolean }
export type Deduct = "none" | "biz" | "ins";
export const INS = ["np", "hi", "ei"] as const;
export type Ins = (typeof INS)[number];
/** 직접 고쳐 적는 공제: 국민연금 · 건강보험 · 장기요양 · 고용보험 · 소득세 · 지방소득세 */
export const OVR = ["np", "hi", "lt", "ei", "it", "lit"] as const;
export type Ovr = (typeof OVR)[number];
export interface Labor {
  id: string; type: LaborType; me: Boss; w: Worker;
  wage: string; five: boolean; sched: Shift[]; holiday: number;
  start: string; end: string; memo: string;
  // 계약서
  sign: string; place: string; job: string; payDay: string; payWay: "bank" | "cash"; bonus: string; allow: string; cins: string[];
  // 명세서
  month: string; payDate: string; days: Record<string, Day>; weeks: Record<string, boolean>;
  extras: Extra[]; ded: Deduct; ins: Record<Ins, boolean>; ovr: Record<Ovr, string>; cuts: Extra[];
}
export interface Saved { doc: Labor; at: number }
export const CINS = ["고용보험", "산재보험", "국민연금", "건강보험"] as const;
export const DOW = ["일", "월", "화", "수", "목", "금", "토"] as const;
/** 화면 · 계약서의 요일 차례(월요일부터) */
export const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
export const MAX_EXTRA = 5;

export const emptyBoss = (): Boss => ({ name: "", ceo: "", tel: "", addr: "" });
export const emptyWorker = (): Worker => ({ name: "", birth: "", tel: "", addr: "" });
export const emptyShift = (): Shift => ({ on: false, s: "", e: "", b: "0" });
export const emptyOvr = (): Record<Ovr, string> => ({ np: "", hi: "", lt: "", ei: "", it: "", lit: "" });
export function emptyLabor(id: string, type: LaborType, today: string, me: Boss = emptyBoss()): Labor {
  return {
    id, type, me: { ...me }, w: emptyWorker(), wage: "", five: false, sched: Array.from({ length: 7 }, emptyShift), holiday: 0,
    start: type === "contract" ? today : "", end: "", memo: "", sign: today, place: "", job: "", payDay: "매월 10일", payWay: "bank", bonus: "", allow: "", cins: ["고용보험", "산재보험"],
    // 월급날은 대개 다음 달 초중순이라, 보름까지는 지난달 명세서로 시작해요
    month: Number(today.slice(8)) <= 15 ? shiftMonth(today.slice(0, 7), -1) : today.slice(0, 7), payDate: today,
    days: {}, weeks: {}, extras: [], ded: "none", ins: { np: true, hi: true, ei: true }, ovr: emptyOvr(), cuts: [],
  };
}
/** 계약서에서 명세서로 넘길 '일 시작한 날': 계약서 쓴 날이 그대로 들어간 칸(쓴 날과 같은 날)은 비워요. 안 비우면 이달 1일부터 시작 전날까지가 쉬는 날로 채워져요 */
export const payStartFrom = (d: Pick<Labor, "start" | "sign">): string => (d.start && d.start !== d.sign ? d.start : "");
export const laborFilled = (d: Labor): boolean => !!d.wage || d.sched.some((x) => x.on) || [...Object.values(d.w), d.place, d.job, d.memo].some((s) => !!s.trim()) || Object.keys(d.days).length > 0;

/* ───── 날짜 · 시간 ───── */
const pad = (n: number) => String(n).padStart(2, "0");
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const isDate = (s: string): boolean => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(+utc(s)) && utc(s).toISOString().slice(0, 10) === s;
export const addDays = (iso: string, n: number): string => new Date(+utc(iso) + n * 86400_000).toISOString().slice(0, 10);
export const dowOf = (iso: string): number => utc(iso).getUTCDay();
export function shiftMonth(ym: string, n: number): string {
  const m = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1 + n;
  return `${Math.floor(m / 12)}-${pad((m % 12) + 1)}`;
}
/** n달 뒤 같은 날(그 날이 없으면 말일) */
export function moveMonthDay(iso: string, n = 1): string {
  if (!isDate(iso)) return "";
  const ym = shiftMonth(iso.slice(0, 7), n), last = datesOf(ym).length;
  return `${ym}-${pad(Math.min(last, Number(iso.slice(8))))}`;
}
export function datesOf(ym: string): string[] {
  const out: string[] = [];
  for (let d = `${ym}-01`; d.startsWith(ym); d = addDays(d, 1)) out.push(d);
  return out;
}
/** 그 주 월요일 */
export const mondayOf = (iso: string): string => addDays(iso, -((dowOf(iso) + 6) % 7));
export const monthLabel = (ym: string): string => `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`;
export const shortDate = (iso: string): string => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8))}`;
/** 만 나이가 18세 미만인 날인지 */
export function isMinor(birth: string, on: string): boolean {
  return isDate(birth) && isDate(on) && `${Number(birth.slice(0, 4)) + 18}${birth.slice(4)}` > on && birth <= on;
}
const minOf = (t: string): number | null => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
export const breakText = (raw: string): string => raw.normalize("NFKC").replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 3);
/** 일한 시간과 그중 밤 10시~아침 6시(분). 끝이 시작보다 이르거나 같은 때는 다음 날. 쉬는 시간은 낮 시간에서 먼저 빼요 */
export function spanOf(x: { s: string; e: string; b: string }): { work: number; night: number } {
  const s = minOf(x.s), e = minOf(x.e);
  if (s === null || e === null || s === e) return { work: 0, night: 0 };
  const end = e > s ? e : e + 1440, work = Math.max(0, end - s - (Number(x.b) || 0));
  const over = (a: number, z: number) => Math.max(0, Math.min(end, z) - Math.max(s, a));
  return { work, night: Math.min(work, over(0, LAW.nightTo) + over(LAW.nightFrom, 1440 + LAW.nightTo)) };
}
/** 1140 → '19시간', 95 → '1시간 35분' */
export function hm(min: number): string {
  const H = Math.floor(min / 60), m = min % 60;
  return [H && `${H}시간`, m && `${m}분`].filter(Boolean).join(" ") || "0시간";
}

/* ───── 소정근로시간 · 주휴 ───── */
export const shiftMin = (x: Shift, five: boolean): number => { const w = x.on ? spanOf(x).work : 0; return five ? Math.min(w, LAW.dayMax) : w; };
/** 1주 소정근로시간(분). 5명 이상 사업장은 하루 8시간 · 1주 40시간까지가 소정근로시간이고 넘는 만큼은 연장이에요 */
export function weekMin(d: Pick<Labor, "sched" | "five">): number {
  const sum = d.sched.reduce((a, x) => a + shiftMin(x, d.five), 0);
  return d.five ? Math.min(sum, LAW.weekMax) : sum;
}
/** 주휴 시간(분): 1주 소정근로시간 ÷ 5, 8시간까지. 15시간 미만이면 0 */
export const restMin = (week: number): number => (week < LAW.weeklyRestFrom ? 0 : Math.min(LAW.dayMax, Math.ceil(week / 5)));

/** 시급이 최저임금보다 낮은 첫 해. 계약 기간에 걸친 해를 모두 봐요(끝나는 날이 없으면 값을 아는 해까지) */
export function belowMin(wage: number, from: string, to: string): { year: number; min: number } | null {
  if (!wage) return null;
  const a = Number(from.slice(0, 4)), z = to ? Number(to.slice(0, 4)) : Infinity;
  for (const y of Object.keys(RATES).map(Number).sort()) if (y >= a && y <= z && wage < RATES[y].minWage) return { year: y, min: RATES[y].minWage };
  return null;
}

/* ───── 명세서 계산 ───── */
/** 그날의 기록. 고친 날이면 고친 값, 아니면 요일별로 정한 시간(일 시작한 날 ~ 끝난 날 안에서). 아무것도 없으면 null */
export function dayOf(d: Labor, iso: string): Day | null {
  if (d.days[iso]) return d.days[iso];
  const x = d.sched[dowOf(iso)];
  if (!x.on || (d.start && iso < d.start) || (d.end && iso > d.end)) return null;
  return { k: "work", s: x.s, e: x.e, b: x.b };
}
export const worked = (x: Day | null): boolean => !!x && (x.k === "work" || x.k === "swap" || x.k === "holiday");
export interface Line { key: string; name: string; how: string; amount: number }
export interface Cut { key: string; name: string; how: string; amount: number | null }
export interface WeekRow { key: string; from: string; to: string; rest: string; auto: boolean; on: boolean; cross: boolean }
export interface PaySum {
  week: number; rest: number; weeks: WeekRow[]; dayCount: number; work: number; over: number; night: number; hol: number;
  lines: Line[]; gross: number; cuts: Cut[]; cutSum: number; net: number; missing: string[];
}
const wonUp = (wage: number, min: number, x2: number): number => Math.ceil((wage * min * x2) / 120);
/** 10원 미만은 버려요(국고금관리법 제47조). num/den 을 정수로 계산해 소수 오차가 없어요 */
const cut10 = (num: number, den: number): number => Math.floor(num / den / 10) * 10;
const PPM = 1_000_000;
/** 근로자가 내는 보험료(원). 값을 모르면 null */
export function insOf(k: Ins | "lt", ym: string, base: number): number | null {
  const r = ratesOf(ym);
  if (!r || base <= 0) return r ? 0 : null;
  if (k === "np") {
    const b = pensionBounds(ym);
    if (r.pension === null || !b) return null;
    return cut10(Math.min(b.hi, Math.max(b.lo, Math.floor(base / 1000) * 1000)) * r.pension, PPM * 2);
  }
  if (k === "ei") return r.employ === null ? null : cut10(base * r.employ, PPM * 2);
  if (r.health === null) return null;
  const hi = cut10(base * r.health, PPM * 2);
  if (k === "hi") return hi;
  return r.care === null ? null : cut10(hi * careRatio(r.care, r.health), 10_000);
}
/** 건강보험료 대비 장기요양 비율(만분율): 9,448 ÷ 71,900 → 1314 */
export const careRatio = (care: number, health: number): number => Math.round((care * 10_000) / health);
export const pct = (ppm: number): string => `${String(ppm / 10_000)}%`;

/** 세율을 고르는 지급일. 적지 않았으면 그달 말일로 봐요 */
export const paidOn = (d: Pick<Labor, "month" | "payDate">): string => (isDate(d.payDate) ? d.payDate : datesOf(d.month).at(-1)!);
/** 소득세 + 지방소득세: '3.3%' */
export const bizPct = (date: string): string => { const r = bizTaxOn(date); return pct(r + (r * LOCAL_TAX) / PPM); };
/** 공제 칸 아래 안내: 지금 쓴 비율과 기준일, 바뀌는 날과 근거. field 는 지급일 칸의 이름 */
export function bizNote(d: Pick<Labor, "month" | "payDate">, field: string): string {
  const on = paidOn(d), r = bizTaxOn(on), now = BIZ_TAX.at(-1)!;
  return `${dateLabel(on)} 지급 기준으로 ${bizPct(on)}예요(소득세 ${pct(r)} + 지방소득세 ${pct((r * LOCAL_TAX) / PPM)}).${isDate(d.payDate) ? "" : ` ‘${field}’ 칸이 비어 있어 그달 말일로 계산했어요.`}`
    + ` ${dateLabel(now.from)}부터 지급하는 돈은 ${bizPct(now.from)}, 그 전에 지급하면 ${bizPct(addDays(now.from, -1))}예요(소득세법 제129조, ${dateLabel(now.from)} 시행). 의료보건 용역과 보험모집 · 방문판매 · 음료 배달 판매는 그 뒤에도 3.3%예요.`;
}

/**
 * o.week 를 주면 요일이 정해지지 않은 근무로 계산해요(알바생이 쓰는 근무 기록, wage-lib.ts): 1주 소정근로시간을 요일표 대신 받고,
 * 날마다 정한 시간이 없으니 하루 8시간 · 1주 정한 시간만 봐요. d.days 에 앞뒤 달 기록도 있어서 달에 걸친 주의 결근까지 세요.
 */
export function payOf(d: Labor, o: { week?: number } = {}): PaySum {
  const loose = o.week !== undefined, wage = Number(d.wage) || 0, dates = datesOf(d.month), week = loose ? Math.min(o.week!, d.five ? LAW.weekMax : Infinity) : weekMin(d), rest = restMin(week), part = week > 0 && week < LAW.weekMax;
  const byWeek = new Map<string, string[]>();
  for (const iso of dates) { const k = mondayOf(iso); byWeek.set(k, [...(byWeek.get(k) ?? []), iso]); }
  let normal = 0, over = 0, night = 0, hol = 0, holOver = 0, paid = 0, dayCount = 0, work = 0;
  const weeks: WeekRow[] = [];
  const anyWork = dates.some((iso) => worked(dayOf(d, iso)));
  for (const [key, list] of byWeek) {
    let sum = 0, came = false, full = true, planned = 0;
    // 연장: 정한 시간을 넘긴 만큼(단시간) · 하루 8시간 · 1주 40시간 — 한 시간이 두 번 세지지 않게 '보통 시간'을 먼저 채우고 나머지만 연장으로
    const usual = (k: Kind, min: number, plan: number) => Math.min(min, !d.five ? Infinity : Math.min(part && k === "work" && !loose ? plan : LAW.dayMax, Math.max(0, (part ? week : LAW.weekMax) - sum)));
    // 달에 걸친 주: 지난달에 든 날의 시간도 1주 40시간에 세요(지급액에는 넣지 않아요). 지난달에 고친 기록은 이 문서에 없어 정한 시간으로 봐요
    for (let iso = key; iso < list[0]; iso = addDays(iso, 1)) { const x = dayOf(d, iso); if (x && worked(x) && x.k !== "holiday") sum += usual(x.k, spanOf(x).work, shiftMin(d.sched[dowOf(iso)], d.five)); }
    for (const iso of list) {
      const x = dayOf(d, iso), plan = shiftMin(d.sched[dowOf(iso)], d.five);
      if (d.sched[dowOf(iso)].on) { planned++; if (!x || x.k === "absent") full = false; }
      if (!x) continue;
      if (x.k === "paid") { paid += loose ? Math.min(spanOf(x).work, LAW.dayMax) : plan; came = true; continue; }
      if (!worked(x)) continue;
      const t = spanOf(x);
      if (!t.work) continue;
      came = true; dayCount++; work += t.work; night += t.night;
      if (x.k === "holiday") { hol += d.five ? Math.min(t.work, LAW.dayMax) : t.work; if (d.five) holOver += Math.max(0, t.work - LAW.dayMax); continue; }
      const n = usual(x.k, t.work, plan);
      normal += n; sum += n; over += t.work - n;
    }
    // 주휴는 주휴일이 든 달의 명세서에 넣어요
    const restDay = addDays(key, (d.holiday + 6) % 7);
    if (!restDay.startsWith(d.month)) continue;
    const all = loose ? Array.from({ length: 7 }, (_, i) => dayOf(d, addDays(key, i))) : [];
    const auto = rest > 0 && (loose ? all.some((x) => x && (x.k === "paid" || worked(x)) && spanOf(x).work > 0) && !all.some((x) => x?.k === "absent") : full && (came || (!planned && anyWork)));
    weeks.push({ key, from: key, to: addDays(key, 6), rest: restDay, auto, on: rest > 0 && (d.weeks[key] ?? auto), cross: list.length < 7 && list[0].endsWith("-01") });
  }
  const restN = weeks.filter((w) => w.on).length, W = `${won(wage)}원`;
  const lines: Line[] = [];
  const add = (key: string, name: string, min: number, x2: number, how: string) => { if (min > 0 && wage) lines.push({ key, name, how, amount: wonUp(wage, min, x2) }); };
  add("base", "기본급", normal, 2, `${W} × ${hm(normal)}`);
  add("rest", "주휴수당", restN * rest, 2, `${W} × ${hm(rest)} × ${restN}주`);
  add("over", "연장근로수당", over, 3, `${W} × ${hm(over)} × 1.5`);
  add("hol", "휴일근로수당", hol, d.five ? 3 : 2, `${W} × ${hm(hol)}${d.five ? " × 1.5" : ""}`);
  add("holOver", "휴일근로수당(8시간 넘는 시간)", holOver, 4, `${W} × ${hm(holOver)} × 2`);
  if (d.five) add("night", "야간근로수당", night, 1, `${W} × ${hm(night)} × 0.5`);
  add("paid", "유급휴가 · 유급휴일", paid, 2, `${W} × ${hm(paid)}`);
  let free = 0;
  d.extras.forEach((x, i) => { const a = Number(x.amt) || 0; if (!a) return; if (x.free) free += a; lines.push({ key: `x${i}`, name: x.name.trim() || "수당", how: x.free ? "비과세" : "", amount: a }); });
  const gross = lines.reduce((a, l) => a + l.amount, 0), base = gross - free;

  const cuts: Cut[] = [], r = ratesOf(d.month);
  const put = (key: Ovr, name: string, auto: number | null, how: string) => { const o = d.ovr[key]; cuts.push({ key, name, how: o ? "직접 적은 금액" : how, amount: o ? Number(o) : auto }); };
  if (d.ded === "biz") {
    const rate = bizTaxOn(paidOn(d)), tax = cut10(gross * rate, PPM);
    cuts.push({ key: "bt", name: "소득세", how: `${won(gross)}원 × ${pct(rate)}`, amount: tax }, { key: "bl", name: "지방소득세", how: `소득세 × ${pct(LOCAL_TAX)}`, amount: cut10(tax * LOCAL_TAX, PPM) });
  }
  if (d.ded === "ins") {
    const B = `${won(base)}원 × `, half = (x: number | null | undefined) => (x ? pct(x / 2) : "");
    if (d.ins.np) { const b = pensionBounds(d.month), nb = b ? Math.min(b.hi, Math.max(b.lo, Math.floor(base / 1000) * 1000)) : 0; put("np", "국민연금", insOf("np", d.month, base), `${won(nb)}원 × ${half(r?.pension)}`); }
    if (d.ins.hi) {
      const auto = insOf("hi", d.month, base), hi = d.ovr.hi ? Number(d.ovr.hi) : auto;
      put("hi", "건강보험", auto, B + half(r?.health));
      const ratio = r?.care && r.health ? careRatio(r.care, r.health) : null;
      put("lt", "장기요양보험", hi === null || ratio === null ? null : cut10(hi * ratio, 10_000), `건강보험료 × ${ratio === null ? "" : (ratio / 100).toFixed(2)}%`);
    }
    if (d.ins.ei) put("ei", "고용보험", insOf("ei", d.month, base), B + half(r?.employ));
    const it = Number(d.ovr.it) || 0;
    if (it) cuts.push({ key: "it", name: "소득세", how: "직접 적은 금액", amount: it });
    const lit = d.ovr.lit ? Number(d.ovr.lit) : cut10(it * LOCAL_TAX, PPM);
    if (lit) cuts.push({ key: "lit", name: "지방소득세", how: d.ovr.lit ? "직접 적은 금액" : `소득세 × ${pct(LOCAL_TAX)}`, amount: lit });
  }
  d.cuts.forEach((x, i) => { const a = Number(x.amt) || 0; if (a) cuts.push({ key: `c${i}`, name: x.name.trim() || "그 밖의 공제", how: "", amount: a }); });
  const cutSum = cuts.reduce((a, c) => a + (c.amount ?? 0), 0);
  return { week, rest, weeks, dayCount, work, over, night, hol: hol + holOver, lines, gross, cuts, cutSum, net: gross - cutSum, missing: cuts.filter((c) => c.amount === null).map((c) => c.name) };
}

/* ───── 저장한 것 읽기 ───── */
const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const pick = <T extends object>(base: T, raw: unknown): T => { const r = obj(raw); return Object.fromEntries(Object.keys(base).map((k) => [k, str(r[k])])) as T; };
const time = (v: unknown): string => (minOf(str(v)) === null ? "" : str(v));
const day = (v: unknown): string => (isDate(str(v)) ? str(v) : "");
const KINDS: readonly string[] = ["work", "swap", "holiday", "paid", "rest", "absent"];
const extras = (v: unknown): Extra[] => (Array.isArray(v) ? v : []).slice(0, MAX_EXTRA).map((x) => { const o = obj(x); return { name: str(o.name, 30), amt: priceText(str(o.amt)), free: o.free === true }; });
export const readBoss = (raw: unknown): Boss => pick(emptyBoss(), raw);
/** 저장소의 값이 깨졌거나 옛 모양이어도 화면이 멈추지 않게 모양을 맞춰요. 문서가 아니면 null */
export function readLabor(raw: unknown): Labor | null {
  const r = obj(raw);
  if (typeof r.id !== "string" || !r.id || (r.type !== "contract" && r.type !== "pay") || !Array.isArray(r.sched)) return null;
  const sched = r.sched, ins = obj(r.ins), H = Number(r.holiday), month = str(r.month);
  return {
    id: r.id, type: r.type, me: readBoss(r.me), w: { ...pick(emptyWorker(), r.w), birth: day(obj(r.w).birth) },
    wage: priceText(str(r.wage)), five: r.five === true,
    sched: Array.from({ length: 7 }, (_, i) => { const o = obj(sched[i]); return { on: o.on === true, s: time(o.s), e: time(o.e), b: breakText(str(o.b)) || "0" }; }),
    holiday: Number.isInteger(H) && H >= 0 && H < 7 ? H : 0, start: day(r.start), end: day(r.end), memo: str(r.memo, 1000),
    sign: day(r.sign), place: str(r.place), job: str(r.job), payDay: str(r.payDay, 40), payWay: r.payWay === "cash" ? "cash" : "bank", bonus: str(r.bonus, 60), allow: str(r.allow, 80),
    cins: CINS.filter((c) => Array.isArray(r.cins) && r.cins.includes(c)),
    month: /^20\d\d-(0[1-9]|1[0-2])$/.test(month) ? month : "2026-12", payDate: day(r.payDate),
    days: Object.fromEntries(Object.entries(obj(r.days)).filter(([k, v]) => isDate(k) && KINDS.includes(str(obj(v).k))).slice(0, 62).map(([k, v]) => { const o = obj(v); return [k, { k: o.k as Kind, s: time(o.s), e: time(o.e), b: breakText(str(o.b)) || "0" }]; })),
    weeks: Object.fromEntries(Object.entries(obj(r.weeks)).filter(([k, v]) => isDate(k) && typeof v === "boolean")) as Record<string, boolean>,
    extras: extras(r.extras), ded: r.ded === "biz" || r.ded === "ins" ? r.ded : "none", ins: { np: ins.np !== false, hi: ins.hi !== false, ei: ins.ei !== false },
    ovr: Object.fromEntries(OVR.map((k) => [k, priceText(str(obj(r.ovr)[k]))])) as Record<Ovr, string>, cuts: extras(r.cuts),
  };
}
export function readSaved(raw: string | null): Saved[] {
  let arr: unknown;
  try { arr = JSON.parse(raw || "[]"); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  return arr.flatMap((x) => { const o = obj(x), doc = readLabor(o.doc); return doc ? [{ doc, at: Number(o.at) || 0 }] : []; });
}

/* ───── 쪽 배치 ───── */
const M = 40, W = PAGE_W - M * 2, BOTTOM = PAGE_H - 44;
const INK = "#16181d", SUB = "#5b6270", RULE = "#a9b0bb", HEAD = "#2b3a55", TINT = "#eef1f6";
export type Align = "left" | "center" | "right";
export interface TOpt { bold?: boolean; align?: Align; color?: string }
export interface Col { k: string; w: number; align?: Align }

/** 여러 쪽에 걸쳐 위에서 아래로 그리는 펜 */
export function pen(measure: Measure, title: string) {
  const pages: Op[][] = [[]];
  let ops = pages[0];
  const p = {
    y: M,
    text(s: string, x: number, y: number, size: number, o: TOpt = {}) { if (s) ops.push({ t: "text", s, x, y, size, ...o }); },
    line(x1: number, y1: number, x2: number, y2: number, w = 0.6, color = RULE) { ops.push({ t: "line", x1, y1, x2, y2, w, color }); },
    box(x: number, y: number, w: number, h: number, color = TINT) { ops.push({ t: "fill", x, y, w, h, color }); },
    wrap: (s: string, w: number, size: number, bold = false) => wrapText(s, w, (q) => measure(q, size, bold)),
    /** 칸 하나에 한 줄: 넘치면 글자를 줄이고, 그래도 넘치면 줄임표 */
    cell(s: string, x: number, y: number, w: number, h: number, size = 9, o: TOpt = {}) {
      if (!s) return;
      const inner = w - 10;
      while (size > 6 && measure(s, size, !!o.bold) > inner) size -= 0.5;
      if (measure(s, size, !!o.bold) > inner) s = ellipsis(s, (t) => measure(t, size, !!o.bold) <= inner);
      p.text(s, o.align === "center" ? x + w / 2 : o.align === "right" ? x + w - 5 : x + 5, y + h / 2, size, o);
    },
    /** 남은 자리가 h 보다 작으면 다음 쪽으로. 넘어갔으면 true */
    room(h: number): boolean {
      if (p.y + h <= BOTTOM) return false;
      ops = []; pages.push(ops); p.y = M;
      p.cell(title, M - 5, p.y - 6, W + 10, 20, 9, { color: SUB }); p.y += 16; // 이름이 길면 줄여요
      return true;
    },
    head(s: string) { p.room(60); p.text(s, M, p.y + 6, 11, { bold: true, color: HEAD }); p.y += 18; },
    /** 표. 칸마다 줄바꿈하고, 쪽이 넘어가면 머리를 되풀이해요 */
    table(cols: Col[], rows: string[][], o: { total?: string[]; size?: number; row?: number } = {}) {
      const S = o.size ?? 9.5, R = o.row ?? 20, xs = cols.map((_, i) => M + cols.slice(0, i).reduce((a, c) => a + c.w, 0));
      const heads = () => { p.box(M, p.y, W, R, HEAD); cols.forEach((c, i) => p.cell(c.k, xs[i], p.y, c.w, R, 9, { bold: true, align: "center", color: "#ffffff" })); p.y += R; };
      const sides = (h: number) => { [M, ...xs.slice(1), M + W].forEach((x) => p.line(x, p.y, x, p.y + h)); };
      heads();
      for (const r of rows) {
        const ls = r.map((s, i) => (s ? p.wrap(s, cols[i].w - 10, S) : [])), lh = S * 1.28, h = Math.max(R, Math.max(...ls.map((l) => l.length)) * lh + R - lh);
        if (p.room(h)) heads();
        ls.forEach((l, i) => l.forEach((s, j) => { const a = cols[i].align; p.text(s, a === "center" ? xs[i] + cols[i].w / 2 : a === "right" ? xs[i] + cols[i].w - 5 : xs[i] + 5, p.y + h / 2 + (j - (l.length - 1) / 2) * lh, S, { align: a }); }));
        sides(h); p.y += h; p.line(M, p.y, M + W, p.y);
      }
      if (o.total) {
        if (p.room(R + 2)) heads();
        p.box(M, p.y, W, R + 2); o.total.forEach((s, i) => p.cell(s, xs[i], p.y, cols[i].w, R + 2, 10, { bold: true, align: i ? "right" : "center" }));
        p.line(M, p.y, M, p.y + R + 2); p.line(M + W, p.y, M + W, p.y + R + 2); p.y += R + 2; p.line(M, p.y, M + W, p.y, 1, HEAD);
      }
    },
    done(): Op[][] {
      if (pages.length > 1) pages.forEach((q, i) => q.push({ t: "text", s: `${i + 1} / ${pages.length}`, x: PAGE_W / 2, y: PAGE_H - 24, size: 8.5, align: "center", color: SUB }));
      return pages;
    },
  };
  return p;
}

const spread = (s: string) => [...s].join("  ");
/** 정한 날 → 계약서의 요일별 줄 */
const schedRows = (d: Labor): string[][] => WEEK.filter((i) => d.sched[i].on).map((i) => {
  const x = d.sched[i], t = spanOf(x);
  return [`${DOW[i]}요일`, x.s, x.e && (minOf(x.e) ?? 0) <= (minOf(x.s) ?? 0) ? `다음 날 ${x.e}` : x.e, `${Number(x.b) || 0}분`, t.work ? hm(t.work) : ""];
});

export function layoutContract(d: Labor, measure: Measure): Op[][] {
  const p = pen(measure, TITLES.contract), LAB = 84, S = 9.5, LH = 13.5;
  p.text(spread(TITLES.contract), PAGE_W / 2, p.y + 14, 23, { bold: true, align: "center" });
  p.y += 40;
  const boss = d.me.name.trim() || "                    ", who = d.w.name.trim() || "                    ";
  for (const s of p.wrap(`${boss} (아래 ‘사업주’)와 ${who} (아래 ‘근로자’)는 다음과 같이 근로계약을 맺습니다.`, W, S)) { p.text(s, M, p.y + 4, S); p.y += LH; }
  p.y += 3; p.line(M, p.y, M + W, p.y, 1, HEAD);
  let n = 0;
  const row = (label: string, lines: string[]) => {
    const all = lines.flatMap((s) => (s ? p.wrap(s, W - LAB - 14, S) : [])), PAGE_LINES = Math.floor((BOTTOM - M - 16 - 9) / LH), name = `${++n}. ${label}`;
    // 한 쪽보다 긴 칸은 쪽을 나눠 이어 써요 — 예전에는 '그 밖의 사항'이 55줄쯤을 넘으면 나머지가 쪽 밖으로 나가 PDF 에 없었어요
    do {
      const left = Math.floor((BOTTOM - p.y - 9) / LH), ls = all.splice(0, all.length > PAGE_LINES ? (left < 5 ? PAGE_LINES : left) : all.length), h = Math.max(1, ls.length) * LH + 9;
      if (p.room(h)) p.line(M, p.y, M + W, p.y, 1, HEAD);
      p.box(M, p.y, LAB, h); p.cell(name, M, p.y, LAB, h, S, { bold: true });
      ls.forEach((s, i) => p.text(s, M + LAB + 8, p.y + 4.5 + LH * (i + 0.5), S));
      p.y += h; p.line(M, p.y, M + W, p.y);
    } while (all.length);
  };
  const week = weekMin(d), rest = restMin(week), minor = isMinor(d.w.birth, d.start || d.sign);
  row("계약 기간", [d.start ? `${dateLabel(d.start)}부터 ${d.end ? `${dateLabel(d.end)}까지` : "(끝나는 날을 정하지 않음)"}` : ""]);
  row("일하는 곳", [d.place]);
  row("하는 일", [d.job]);
  // 요일별 근로시간 표
  const rows = schedRows(d), R = 17, hd = 17, tableH = hd + Math.max(1, rows.length) * R + 20 + 8;
  if (p.room(tableH)) p.line(M, p.y, M + W, p.y, 1, HEAD);
  p.box(M, p.y, LAB, tableH); p.cell(`${++n}. 근로일과 시간`, M, p.y, LAB, tableH, S, { bold: true });
  const x0 = M + LAB + 8, cw = (W - LAB - 16) / 5; let y = p.y + 5;
  ["요일", "시작", "끝", "쉬는 시간", "근로시간"].forEach((s, i) => p.cell(s, x0 + cw * i, y, cw, hd, 9, { align: "center", color: SUB }));
  y += hd; p.line(x0, y, x0 + cw * 5, y);
  for (const r of rows.length ? rows : [["", "", "", "", ""]]) { r.forEach((s, i) => p.cell(s, x0 + cw * i, y, cw, R, S, { align: "center" })); y += R; p.line(x0, y, x0 + cw * 5, y); }
  p.text(`1주 소정근로시간 ${week ? hm(week) : ""}`, x0, y + 11, S, { bold: true });
  p.y += tableH; p.line(M, p.y, M + W, p.y);

  row("주휴일", [week && !rest ? "1주 소정근로시간이 15시간 미만이라 유급 주휴일을 두지 않음 (근로기준법 제18조제3항)" : `매주 ${DOW[d.holiday]}요일 (1주 소정근로일을 모두 근무하면 유급${rest ? `, ${hm(rest)} 치 임금` : ""})`]);
  row("임금", [
    `시급: ${d.wage ? `${commas(d.wage)}원` : ""}`,
    `상여금: ${d.bonus.trim() || "없음"}`, `그 밖의 수당: ${d.allow.trim() || "없음"}`,
    d.five ? "소정근로시간을 넘긴 근로와 밤 10시부터 아침 6시까지의 근로는 통상임금의 50%를 더해 지급하고, 휴일근로는 8시간까지 50%, 8시간을 넘으면 100%를 더해 지급함" : "소정근로시간을 넘겨 일한 시간도 시급으로 계산해 지급함",
    `지급일: ${d.payDay.trim()} (휴일이면 그 전날)`, `지급 방법: ${d.payWay === "bank" ? "근로자 이름으로 된 계좌에 입금" : "근로자에게 직접 지급"}`,
  ]);
  row("연차휴가", ["근로기준법에서 정하는 바에 따름"]);
  row("사회보험", [d.cins.length ? `${d.cins.join(", ")} 가입` : "해당 없음"]);
  if (minor) row("18세 미만", ["가족관계 증명서와 친권자(후견인) 동의서를 사업장에 갖추어 둠 (근로기준법 제66조)"]);
  row("계약서 교부", ["사업주는 이 계약서를 두 부 써서 한 부를 근로자에게 줌 (근로기준법 제17조)"]);
  row("그 밖의 사항", [...d.memo.trim().split("\n").filter(Boolean), "이 계약서에 적지 않은 것은 근로기준법 등 노동관계 법령에 따름"]);

  // 서명
  const sideW = (W - 16) / 2, sh = 20, sides: [string, [string, string][]][] = [
    ["사업주", [["사업체 이름", d.me.name], ["대표자", d.me.ceo], ["전화", d.me.tel], ["주소", d.me.addr]]],
    ["근로자", [["이름", d.w.name], ["생년월일", dateLabel(d.w.birth)], ["연락처", d.w.tel], ["주소", d.w.addr]]],
  ];
  const cells = sides.map(([, items], c) => items.map(([k, v], i) => {
    const seal = (c === 0 && i === 1) || (c === 1 && i === 0), ls = p.wrap(v.trim(), sideW - 62 - (seal ? 56 : 0), S);
    return { k, ls, seal, h: Math.max(sh, ls.length * 12 + 8) };
  }));
  p.room(52 + Math.max(...cells.map((q) => q.reduce((a, x) => a + x.h, 0)))); p.y += 18;
  p.text(dateLabel(d.sign) || "          년          월          일", PAGE_W / 2, p.y, 11, { align: "center" });
  p.y += 16;
  let bottom = p.y;
  sides.forEach(([who2], c) => {
    const x = M + c * (sideW + 16); let yy = p.y;
    p.text(who2, x, yy + 8, 11, { bold: true, color: HEAD }); yy += 18; p.line(x, yy, x + sideW, yy, 1, HEAD);
    cells[c].forEach(({ k, ls, seal, h }) => {
      p.text(k, x + 2, yy + h / 2, 9, { color: SUB }); ls.forEach((s, j) => p.text(s, x + 60, yy + h / 2 + (j - (ls.length - 1) / 2) * 12, S));
      if (seal) p.text("(서명)", x + sideW - 2, yy + h / 2, 9, { align: "right", color: SUB });
      yy += h; p.line(x, yy, x + sideW, yy);
    });
    bottom = Math.max(bottom, yy);
  });
  p.y = bottom;
  return p.done();
}

export const KIND_LABEL: Record<Kind, string> = { work: "근무", swap: "근무일 바꿈", holiday: "휴일근무", paid: "유급휴가", rest: "쉼", absent: "결근" };

export function layoutPay(d: Labor, measure: Measure, sum: PaySum = payOf(d)): Op[][] {
  const p = pen(measure, `${TITLES.pay} ${monthLabel(d.month)}분 ${d.w.name}`.trim());
  p.text(spread(TITLES.pay), PAGE_W / 2, p.y + 14, 23, { bold: true, align: "center" });
  p.text(`${monthLabel(d.month)}분`, PAGE_W / 2, p.y + 38, 11, { align: "center", color: SUB });
  p.y += 56;
  const h = 22, info: [string, string][][] = [[["이름", d.w.name], ["생년월일", dateLabel(d.w.birth)]], [["사업장", d.me.name], ["임금 지급일", dateLabel(d.payDate)]]];
  p.line(M, p.y, M + W, p.y, 1, HEAD);
  for (const r of info) {
    r.forEach(([k, v], i) => { const x = M + (W / 2) * i; p.box(x, p.y, 72, h); p.cell(k, x, p.y, 72, h, 9, { align: "center", color: SUB }); p.cell(v, x + 74, p.y, W / 2 - 76, h, 10); });
    p.y += h; p.line(M, p.y, M + W, p.y);
  }
  p.y += 10;
  p.box(M, p.y, W, 32); p.line(M, p.y, M + W, p.y, 1, HEAD); p.line(M, p.y + 32, M + W, p.y + 32, 1, HEAD);
  p.cell("실지급액", M, p.y, 80, 32, 11, { bold: true, align: "center" });
  p.cell(`지급 ${won(sum.gross)}원 − 공제 ${won(sum.cutSum)}원`, M + 84, p.y, 250, 32, 9.5, { color: SUB });
  p.cell(`${won(sum.net)}원`, M + 334, p.y, W - 338, 32, 15, { bold: true, align: "right" });
  p.y += 46;
  const cols = (k: string): Col[] => [{ k, w: 150 }, { k: "계산 방법", w: W - 250 }, { k: "금액(원)", w: 100, align: "right" }];
  p.table(cols("지급 항목"), sum.lines.map((l) => [l.name, l.how, won(l.amount)]), { total: ["지급 합계", "", won(sum.gross)] });
  p.y += 12;
  p.table(cols("공제 항목"), sum.cuts.length ? sum.cuts.map((c) => [c.name, c.how, c.amount === null ? "" : won(c.amount)]) : [["없음", "", "0"]], { total: ["공제 합계", "", won(sum.cutSum)] });
  p.y += 16;

  // 근무 기록: 왼쪽 · 오른쪽 두 줄로
  const recs = datesOf(d.month).flatMap((iso) => {
    const x = dayOf(d, iso);
    if (!x) return [];
    const t = worked(x) ? spanOf(x) : { work: 0, night: 0 };
    if (worked(x) && !t.work) return [];
    return [[`${shortDate(iso)} (${DOW[dowOf(iso)]})`, worked(x) ? `${x.s}~${x.e}` : KIND_LABEL[x.k], worked(x) && Number(x.b) ? `${x.b}분` : "", t.work ? hm(t.work) : "", x.k === "work" || !worked(x) ? "" : KIND_LABEL[x.k]]];
  });
  if (recs.length) {
    const R = 15.5, half = Math.ceil(recs.length / 2), ws = [52, 70, 34, 60, 0], bw = (W - 12) / 2; ws[4] = bw - 216;
    p.room(18 + 16 + (half + 1) * R + 6);
    p.text("근무 기록", M, p.y + 6, 11, { bold: true, color: HEAD });
    p.text([`${sum.dayCount}일`, hm(sum.work), sum.over && `연장 ${hm(sum.over)}`, sum.night && `야간 ${hm(sum.night)}`, sum.hol && `휴일 ${hm(sum.hol)}`].filter(Boolean).join(" · "), M + W, p.y + 6, 9.5, { align: "right" });
    p.y += 18;
    [recs.slice(0, half), recs.slice(half)].forEach((part, c) => {
      if (!part.length) return;
      const x = M + c * (bw + 12); let y = p.y;
      p.box(x, y, bw, R);
      ["날짜", "시간", "휴게", "근로", "구분"].forEach((s, i) => p.cell(s, x + ws.slice(0, i).reduce((a, b) => a + b, 0), y, ws[i], R, 8, { align: "center", color: SUB }));
      y += R;
      for (const r of part) { r.forEach((s, i) => p.cell(s, x + ws.slice(0, i).reduce((a, b) => a + b, 0), y, ws[i], R, 8.5, { align: "center" })); y += R; p.line(x, y, x + bw, y); }
    });
    p.y += (half + 1) * R + 14;
  }
  const memo = d.memo.trim();
  if (memo) {
    p.room(30); p.text("비고", M, p.y + 6, 9.5, { bold: true, color: SUB });
    for (const s of p.wrap(memo, W - 40, 9.5)) { p.room(14); p.text(s, M + 36, p.y + 6, 9.5, { color: INK }); p.y += 14; }
  }
  return p.done();
}
export const layoutLabor = (d: Labor, measure: Measure): Op[][] => (d.type === "contract" ? layoutContract(d, measure) : layoutPay(d, measure));
