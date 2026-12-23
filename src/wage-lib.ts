// 알바 근무 기록(12-23)의 저장 모양 · 계산 · 쪽 배치(DOM 없음 — test/wage.test.ts 가 봐요). 화면은 tools-wage.ts.
//  - 수당 · 공제 계산은 임금명세서와 같은 labor-lib.ts 의 payOf 를 써요(사장 쪽과 알바 쪽 금액이 갈리지 않게). 법정 값은 labor-rates.ts.
//  - 날짜 기록은 일하는 곳마다 여러 달을 한데 두고, 시급 · 공제 같은 조건은 달마다 따로 둬요(1월에 시급을 올려도 12월 금액이 그대로이게).
import { PAGE_W, won, dateLabel, priceText, type Measure, type Op } from "./estimate-lib.js";
import {
  payOf, emptyLabor, emptyOvr, pen, spanOf, hm, datesOf, dowOf, shortDate, monthLabel, isDate, addDays, breakText, worked, DOW, OVR,
  type Col, type Day, type Deduct, type Ins, type Kind, type Ovr, type PaySum,
} from "./labor-lib.js";

/** 한 달의 조건. week 는 1주에 일하기로 정한 시간("20", "17.5") */
export interface Terms {
  wage: string; week: string; holiday: number; five: boolean; ded: Deduct; ins: Record<Ins, boolean>;
  /** 그달에만 드는 값: 고쳐 적은 공제 · 그 밖의 수당 · 받은 돈 · 받는 날(사업소득 세율을 골라요. 비면 그달 말일) */
  ovr: Record<Ovr, string>; extra: string; got: string; payDate: string;
}
export interface Job { id: string; name: string; months: Record<string, Terms>; days: Record<string, Day>; weeks: Record<string, boolean> }
export interface Book { jobs: Job[]; cur: string }
export const MAX_JOBS = 10, MAX_DAYS = 4000;
export const WAGE_TITLE = "근무 기록";
export const DAY_KINDS: readonly [Kind, string][] = [["work", "근무"], ["holiday", "휴일근무"], ["paid", "유급휴가 · 유급휴일"], ["absent", "결근"]];

export const emptyTerms = (): Terms => ({ wage: "", week: "", holiday: 0, five: false, ded: "none", ins: { np: true, hi: true, ei: true }, ovr: emptyOvr(), extra: "", got: "", payDate: "" });
export const emptyJob = (id: string): Job => ({ id, name: "", months: {}, days: {}, weeks: {} });
export const jobFilled = (j: Job): boolean => !!j.name.trim() || Object.keys(j.days).length > 0 || Object.values(j.months).some((t) => t.wage || t.week || t.got);

/** 그달의 조건. 적은 적이 없으면 가장 가까운 앞 달(없으면 뒤 달) 것을 이어받고, 그달에만 드는 값은 비워요 */
export function termsOf(j: Job, ym: string): Terms {
  if (j.months[ym]) return j.months[ym];
  const all = Object.keys(j.months).sort(), from = all.filter((m) => m < ym).at(-1) ?? all[0];
  return from ? { ...structuredClone(j.months[from]), ovr: emptyOvr(), extra: "", got: "", payDate: "" } : emptyTerms();
}
/** 그달을 고치기 전에 조건을 그달 것으로 굳혀요 */
export const ownTerms = (j: Job, ym: string): Terms => (j.months[ym] ??= termsOf(j, ym));

/** 시간 칸: 숫자와 점 하나(소수 둘째 자리까지) */
export function hoursText(raw: string): string {
  const [i, ...f] = raw.normalize("NFKC").replace(/[^\d.]/g, "").split("."), int = i.replace(/^0+(?=\d)/, "").slice(0, 2);
  return f.length ? `${int || "0"}.${f.join("").slice(0, 2)}` : int;
}
export const hoursMin = (s: string): number => Math.round((Number(s) || 0) * 60);
export const minHours = (min: number): string => String(Math.round((min / 60) * 100) / 100);

/** 한 달 계산. until 을 주면 그날까지 적은 것만(주휴도 주휴일이 지난 주만) */
export function wageOf(j: Job, ym: string, until = ""): PaySum {
  const t = termsOf(j, ym), first = addDays(`${ym}-01`, -7), last = addDays(datesOf(ym).at(-1)!, 7);
  const days = Object.fromEntries(Object.entries(j.days).filter(([d]) => d >= first && d <= last && (!until || d <= until)));
  const d = { ...emptyLabor(j.id, "pay", `${ym}-28`), month: ym, payDate: t.payDate, wage: t.wage, five: t.five, holiday: t.holiday, ded: t.ded, ins: t.ins, ovr: t.ovr, days, weeks: { ...j.weeks }, extras: t.extra ? [{ name: "그 밖의 수당", amt: t.extra, free: false }] : [] };
  if (until) for (const w of payOf(d, { week: hoursMin(t.week) }).weeks) if (w.rest > until) d.weeks[w.key] = false;
  return payOf(d, { week: hoursMin(t.week) });
}
/** 받은 돈과 계산한 실수령액의 차이(받은 돈 − 계산). same 은 차이와 금액이 똑같은 항목 이름 */
export function gapOf(t: Terms, sum: PaySum): { gap: number; same: string } | null {
  if (!t.got || sum.missing.length) return null;
  const gap = Number(t.got) - sum.net, tax = sum.cuts.reduce((a, c) => a + (c.amount ?? 0), 0);
  const same = gap < 0 ? sum.lines.find((l) => l.key !== "base" && l.amount === -gap)?.name ?? "" : gap > 0 && gap === tax ? "공제 합계" : "";
  return { gap, same };
}

/** 고른 요일의 빈 날을 채워요. 채운 날짜를 돌려줘요 */
export function fillDays(j: Job, ym: string, dows: readonly number[], x: { s: string; e: string; b: string }, from = ""): string[] {
  const added = datesOf(ym).filter((iso) => iso >= from && dows.includes(dowOf(iso)) && !j.days[iso]);
  for (const iso of added) j.days[iso] = { k: "work", s: x.s, e: x.e, b: x.b };
  return added;
}
/** 새로 적을 날에 미리 넣을 시간: 같은 요일의 가장 가까운 앞 기록 → 가장 가까운 앞 기록 → 아무 기록 */
export function guessTime(j: Job, iso: string): { s: string; e: string; b: string } {
  const all = Object.keys(j.days).filter((d) => j.days[d].s && j.days[d].e).sort(), before = all.filter((d) => d < iso).reverse();
  const d = before.find((x) => dowOf(x) === dowOf(iso) && x >= addDays(iso, -28)) ?? before[0] ?? all[0], x = d ? j.days[d] : { s: "10:00", e: "15:00", b: "30" };
  return { s: x.s, e: x.e, b: x.b };
}

/* ───── 저장한 것 읽기 ───── */
const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const time = (v: unknown): string => (/^([01]\d|2[0-3]):[0-5]\d$/.test(str(v)) ? str(v) : "");
const isMonth = (s: string): boolean => /^20\d\d-(0[1-9]|1[0-2])$/.test(s);
function readTerms(raw: unknown): Terms {
  const r = obj(raw), ins = obj(r.ins), o = obj(r.ovr), H = Number(r.holiday);
  return {
    wage: priceText(str(r.wage)), week: hoursText(str(r.week)), holiday: Number.isInteger(H) && H >= 0 && H < 7 ? H : 0, five: r.five === true,
    ded: r.ded === "biz" || r.ded === "ins" ? r.ded : "none", ins: { np: ins.np !== false, hi: ins.hi !== false, ei: ins.ei !== false },
    ovr: Object.fromEntries(OVR.map((k) => [k, priceText(str(o[k]))])) as Record<Ovr, string>, extra: priceText(str(r.extra)), got: priceText(str(r.got)), payDate: isDate(str(r.payDate)) ? str(r.payDate) : "",
  };
}
function readJob(raw: unknown): Job | null {
  const r = obj(raw), kinds = DAY_KINDS.map(([k]) => k as string);
  if (typeof r.id !== "string" || !r.id) return null;
  return {
    id: r.id.slice(0, 40), name: str(r.name, 40),
    months: Object.fromEntries(Object.entries(obj(r.months)).filter(([k]) => isMonth(k)).map(([k, v]) => [k, readTerms(v)])),
    days: Object.fromEntries(Object.entries(obj(r.days)).filter(([k, v]) => isDate(k) && kinds.includes(str(obj(v).k))).slice(-MAX_DAYS).map(([k, v]) => { const o = obj(v); return [k, { k: o.k as Kind, s: time(o.s), e: time(o.e), b: breakText(str(o.b)) || "0" }]; })),
    weeks: Object.fromEntries(Object.entries(obj(r.weeks)).filter(([k, v]) => isDate(k) && typeof v === "boolean")) as Record<string, boolean>,
  };
}
/** 모양이 틀린 것은 빼고 읽어요. 쓸 것이 없으면 null */
export function readBook(raw: string | null): Book | null {
  let v: unknown;
  try { v = JSON.parse(raw || "null"); } catch { return null; }
  const list = obj(v).jobs, seen = new Set<string>();
  const jobs = (Array.isArray(list) ? list : []).flatMap((x) => { const j = readJob(x); return j && !seen.has(j.id) && seen.add(j.id) ? [j] : []; }).slice(0, MAX_JOBS);
  if (!jobs.length) return null;
  const cur = str(obj(v).cur);
  return { jobs, cur: jobs.some((j) => j.id === cur) ? cur : jobs[0].id };
}
/** 백업 파일의 기록을 더해요. 같은 일하는 곳이면 지금 있는 날 · 달은 두고 없는 것만 넣어요. 더한 날 수와 자리가 없어 못 넣은 곳 수 */
export function mergeBook(now: Book, add: Book): { days: number; left: number } {
  let days = 0, left = 0;
  if (now.jobs.length === 1 && !jobFilled(now.jobs[0])) now.jobs.length = 0;
  for (const a of add.jobs) {
    const j = now.jobs.find((x) => x.id === a.id);
    if (!j) { if (now.jobs.length < MAX_JOBS) { now.jobs.push(structuredClone(a)); days += Object.keys(a.days).length; } else left++; continue; }
    days += Object.keys(a.days).filter((d) => !j.days[d]).length;
    j.days = { ...a.days, ...j.days }; j.months = { ...a.months, ...j.months }; j.weeks = { ...a.weeks, ...j.weeks }; j.name ||= a.name;
  }
  if (!now.jobs.some((j) => j.id === now.cur)) now.cur = now.jobs[0].id;
  return { days, left };
}

/* ───── 쪽 배치 ───── */
const M = 40, W = PAGE_W - M * 2, SUB = "#5b6270", HEAD = "#2b3a55";
/** now 뒤의 날은 아직 일하지 않은 날이라 구분에 '예정' 을 적어요 */
export function layoutWage(j: Job, ym: string, measure: Measure, now = "9999-12-31", sum: PaySum = wageOf(j, ym)): Op[][] {
  const t = termsOf(j, ym), p = pen(measure, `${WAGE_TITLE} ${monthLabel(ym)} ${j.name}`.trim());
  p.text([...WAGE_TITLE].join("  "), PAGE_W / 2, p.y + 14, 23, { bold: true, align: "center" });
  p.text(monthLabel(ym), PAGE_W / 2, p.y + 38, 11, { align: "center", color: SUB });
  p.y += 56;
  const h = 22, info: [string, string][][] = [
    [["일하는 곳", j.name.trim()], ["시급", t.wage ? `${won(Number(t.wage))}원` : ""]],
    [["일한 날", `${sum.dayCount}일`], ["일한 시간", hm(sum.work)]],
    [["1주 정한 시간", sum.week ? hm(sum.week) : ""], ["주휴일", sum.rest ? `${DOW[t.holiday]}요일` : ""]],
  ];
  p.line(M, p.y, M + W, p.y, 1, HEAD);
  for (const r of info) {
    r.forEach(([k, v], i) => { const x = M + (W / 2) * i; p.box(x, p.y, 78, h); p.cell(k, x, p.y, 78, h, 9, { align: "center", color: SUB }); p.cell(v, x + 80, p.y, W / 2 - 82, h, 10); });
    p.y += h; p.line(M, p.y, M + W, p.y);
  }
  p.y += 18;

  const recs = datesOf(ym).flatMap((iso) => {
    const x = j.days[iso];
    if (!x) return [];
    const on = worked(x), w = on || x.k === "paid" ? spanOf(x).work : 0, kind = iso > now ? "예정" : x.k === "paid" ? "유급" : x.k === "holiday" ? "휴일근무" : "";
    if (x.k === "absent") return [[`${shortDate(iso)} (${DOW[dowOf(iso)]})`, "결근", "", "", ""]];
    return w ? [[`${shortDate(iso)} (${DOW[dowOf(iso)]})`, `${x.s}~${x.e}`, Number(x.b) ? `${x.b}분` : "", hm(w), kind]] : [];
  });
  // 날짜가 많으면 왼쪽 · 오른쪽 두 줄로
  if (recs.length) {
    const R = 16, half = Math.ceil(recs.length / 2), bw = (W - 12) / 2, ws = [54, 72, 36, 56, bw - 218];
    p.head("날짜별 시간");
    [recs.slice(0, half), recs.slice(half)].forEach((part, c) => {
      if (!part.length) return;
      const x = M + c * (bw + 12), at = (i: number) => x + ws.slice(0, i).reduce((a, b) => a + b, 0); let y = p.y;
      p.box(x, y, bw, R); ["날짜", "시간", "휴게", "일한 시간", "구분"].forEach((s, i) => p.cell(s, at(i), y, ws[i], R, 8, { align: "center", color: SUB }));
      y += R;
      for (const r of part) { r.forEach((s, i) => p.cell(s, at(i), y, ws[i], R, 8.5, { align: "center" })); y += R; p.line(x, y, x + bw, y); }
    });
    p.y += (half + 1) * R + 18;
  }
  const cols = (k: string): Col[] => [{ k, w: 150 }, { k: "계산 방법", w: W - 250 }, { k: "금액(원)", w: 100, align: "right" }];
  p.room(100);
  p.table(cols("항목"), sum.lines.map((l) => [l.name, l.how, won(l.amount)]), { total: ["합계", "", won(sum.gross)] });
  if (sum.cuts.length) { p.y += 12; p.table(cols("공제"), sum.cuts.map((c) => [c.name, c.how, c.amount === null ? "" : won(c.amount)]), { total: ["공제 합계", "", won(sum.cutSum)] }); }
  p.y += 12;
  const g = gapOf(t, sum), tail: [string, string][] = [["계산한 실수령액", `${won(sum.net)}원`], ...(g ? [["받은 금액", `${won(Number(t.got))}원`], ["차이", `${g.gap > 0 ? "+" : ""}${won(g.gap)}원`]] as [string, string][] : [])];
  p.room(tail.length * 26 + 40);
  p.line(M, p.y, M + W, p.y, 1, HEAD);
  tail.forEach(([k, v], i) => { p.box(M, p.y, 110, 26); p.cell(k, M, p.y, 110, 26, 10, { bold: true, align: "center" }); p.cell(v, M + 112, p.y, W - 112, 26, i ? 11 : 14, { bold: true, align: "right" }); p.y += 26; p.line(M, p.y, M + W, p.y); });
  p.text(`일한 사람이 직접 적은 시간으로 계산한 기록이에요.${recs.some((q) => q[4] === "예정") ? ` ${dateLabel(now)}에 만들었고, 예정으로 표시한 날까지 더한 금액이에요.` : ""}`, M, p.y + 14, 8.5, { color: SUB });
  return p.done();
}
