// 근로계약서 · 임금명세서(12-22): 주휴 · 가산 · 최저임금 · 공제 계산의 경계, 저장한 것 읽기, 쪽 배치, 안내 페이지
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import {
  spanOf, hm, weekMin, restMin, belowMin, payOf, insOf, bizNote, bizPct, paidOn, careRatio, isMinor, shiftMonth, moveMonthDay, mondayOf, datesOf, readLabor, readSaved, emptyLabor, laborFilled, payStartFrom, layoutContract, layoutPay,
  type Labor, type Shift,
} from "../src/labor-lib.js";
import { RATES, PENSION_BOUNDS, ratesOf, bizTaxOn } from "../src/labor-rates.js";
import { PAGE_W, PAGE_H, type Op } from "../src/estimate-lib.js";

const sh = (s: string, e: string, b = "0"): Shift => ({ on: true, s, e, b });
/** days: 요일(0=일) → 시간 */
const mk = (days: Record<number, Shift>, o: Partial<Labor> = {}): Labor => {
  const d = emptyLabor("a", "pay", "2026-12-22");
  Object.entries(days).forEach(([k, v]) => { d.sched[Number(k)] = v; });
  return { ...d, wage: "10320", month: "2026-12", w: { ...d.w, name: "김하늘" }, ...o };
};
const week5 = (s: string, e: string, b = "0") => Object.fromEntries([1, 2, 3, 4, 5].map((i) => [i, sh(s, e, b)]));
const line = (d: Labor, key: string) => payOf(d).lines.find((l) => l.key === key)?.amount ?? 0;
const cut = (d: Labor, key: string) => payOf(d).cuts.find((l) => l.key === key)?.amount;
const measure = (s: string, size: number) => [...s].reduce((a, c) => a + (c > "~" ? size * 0.9 : size * 0.55), 0);
const texts = (p: Op[]) => p.flatMap((o) => (o.t === "text" ? [o.s] : []));

describe("시간", () => {
  it("쉬는 시간 · 자정 넘김 · 야간", () => {
    expect(spanOf({ s: "10:00", e: "15:00", b: "30" })).toEqual({ work: 270, night: 0 });
    expect(spanOf({ s: "18:00", e: "02:00", b: "60" })).toEqual({ work: 420, night: 240 });
    expect(spanOf({ s: "22:00", e: "06:00", b: "60" })).toEqual({ work: 420, night: 420 });
    expect(spanOf({ s: "05:00", e: "09:00", b: "0" })).toEqual({ work: 240, night: 60 });
    expect(spanOf({ s: "", e: "09:00", b: "0" }).work).toBe(0); expect(spanOf({ s: "09:00", e: "09:00", b: "0" }).work).toBe(0);
    expect(hm(1140)).toBe("19시간"); expect(hm(95)).toBe("1시간 35분"); expect(hm(0)).toBe("0시간");
  });
  it("달 넘기기 · 월요일 · 나이", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01"); expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(moveMonthDay("2027-01-31")).toBe("2027-02-28"); expect(moveMonthDay("")).toBe("");
    expect(mondayOf("2026-12-06")).toBe("2026-11-30"); expect(datesOf("2028-02")).toHaveLength(29);
    expect(isMinor("2008-12-22", "2026-12-21")).toBe(true); expect(isMinor("2008-12-22", "2026-12-22")).toBe(false);
  });
});

describe("주휴", () => {
  it("1주 15시간 미만이면 없고, 15시간이면 3시간, 40시간 넘어도 8시간", () => {
    expect(restMin(15 * 60 - 1)).toBe(0); expect(restMin(15 * 60)).toBe(180); expect(restMin(19 * 60)).toBe(228); // 고용노동부 답변 3.8시간
    expect(restMin(44 * 60)).toBe(480);
    expect(weekMin(mk(week5("09:00", "19:00", "60"), { five: true }))).toBe(2400); expect(weekMin(mk(week5("09:00", "19:00", "60")))).toBe(2700);
  });
  it("실제로 더 일해도 정한 시간이 15시간 미만이면 없어요", () => {
    const d = mk({ 1: sh("10:00", "17:00"), 3: sh("10:00", "17:00") }, { days: { "2026-12-01": { k: "work", s: "10:00", e: "20:00", b: "0" } } });
    expect(weekMin(d)).toBe(840); expect(line(d, "rest")).toBe(0);
  });
  it("주휴일이 든 달에 넣고, 결근한 주는 빼고, 직접 켜고 끌 수 있어요", () => {
    // 2026-12: 일요일 6·13·20·27 → 네 주. 마지막 주(28~1.3)는 1월 명세서로
    const d = mk(week5("10:00", "14:00")), s = payOf(d);
    expect(s.weeks.map((w) => w.rest)).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"]);
    expect(s.weeks[0].cross).toBe(true); expect(line(d, "base")).toBe(23 * 4 * 10320); expect(line(d, "rest")).toBe(4 * 4 * 10320);
    d.days["2026-12-09"] = { k: "absent", s: "", e: "", b: "0" }; expect(line(d, "rest")).toBe(3 * 4 * 10320);
    d.weeks["2026-12-07"] = true; expect(line(d, "rest")).toBe(4 * 4 * 10320);
    d.days["2026-12-09"] = { k: "rest", s: "", e: "", b: "0" }; d.weeks = {}; expect(line(d, "rest")).toBe(4 * 4 * 10320);
  });
  it("2027년 1월: 12월에서 넘어온 첫 주(주휴일 1.3)도 들어가요. 일요일이 다섯", () => { expect(payOf(mk(week5("10:00", "14:00"), { month: "2027-01" })).weeks.filter((w) => w.on)).toHaveLength(5); });
  it("주중에 시작한 주와 한 번도 안 나온 주는 저절로 넣지 않아요", () => {
    expect(payOf(mk(week5("10:00", "14:00"), { start: "2026-12-09" })).weeks.map((w) => w.on)).toEqual([false, false, true, true]);
    const d = mk(week5("10:00", "14:00")); for (const n of [14, 15, 16, 17, 18]) d.days[`2026-12-${n}`] = { k: "rest", s: "", e: "", b: "0" };
    expect(payOf(d).weeks[2].on).toBe(false);
  });
});

describe("가산", () => {
  const extra = { days: { "2026-12-01": { k: "work" as const, s: "10:00", e: "16:00", b: "0" } } }; // 4시간 근무일에 6시간
  it("5명 미만은 가산 없이, 5명 이상은 정한 시간을 넘긴 만큼 1.5배", () => {
    expect(line(mk(week5("10:00", "14:00"), extra), "over")).toBe(0); expect(line(mk(week5("10:00", "14:00"), extra), "base")).toBe(94 * 10320);
    const five = mk(week5("10:00", "14:00"), { ...extra, five: true }); expect(line(five, "base")).toBe(92 * 10320); expect(line(five, "over")).toBe(2 * 1.5 * 10320);
  });
  it("근무일을 바꿔 나온 날은 가산하지 않고, 쉬는 날 추가 근무는 전부 연장이에요", () => {
    const base = { five: true, days: { "2026-12-02": { k: "rest" as const, s: "", e: "", b: "0" }, "2026-12-05": { k: "swap" as const, s: "10:00", e: "14:00", b: "0" } } };
    expect(line(mk(week5("10:00", "14:00"), base), "over")).toBe(0);
    expect(line(mk(week5("10:00", "14:00"), { five: true, days: { "2026-12-05": { k: "work", s: "10:00", e: "14:00", b: "0" } } }), "over")).toBe(4 * 1.5 * 10320);
  });
  it("하루 8시간 · 1주 40시간을 넘는 시간은 한 번만 세요", () => {
    const s = payOf(mk({ ...week5("09:00", "19:00", "60"), 6: sh("09:00", "13:00") }, { five: true, start: "2026-12-07", end: "2026-12-13" }));
    expect(s.work).toBe(49 * 60); expect(s.over).toBe(9 * 60); // 하루 1시간씩 5 + 토요일 4
  });
  it("달에 걸친 주는 지난달에 든 날도 1주 40시간에 세요(돈은 이 달 몫만)", () => {
    const d = mk(week5("09:00", "18:00", "60"), { five: true, days: { "2026-12-05": { k: "work", s: "09:00", e: "17:00", b: "0" } } });
    expect(payOf(d).over).toBe(480); expect(line(d, "base")).toBe(23 * 8 * 10320); // 11.30(월) 8시간 + 12.1~4 32시간 = 40
    expect(payOf({ ...d, start: "2026-12-01" }).over).toBe(0); expect(payOf({ ...d, five: false }).over).toBe(0);
  });
  it("휴일근로 8시간까지 1.5, 넘으면 2배. 야간 0.5 는 따로", () => {
    const d = mk(week5("10:00", "14:00"), { five: true, days: { "2026-12-06": { k: "holiday", s: "13:00", e: "23:00", b: "0" } } });
    expect(line(d, "hol")).toBe(8 * 1.5 * 10320); expect(line(d, "holOver")).toBe(2 * 2 * 10320); expect(line(d, "night")).toBe(0.5 * 10320); expect(line(d, "over")).toBe(0);
    expect(payOf({ ...d, five: false }).lines.map((l) => l.key)).toEqual(["base", "rest", "hol"]);
  });
  it("원 미만은 올려서, 항목 합이 지급 합계예요", () => {
    const s = payOf(mk({ 1: sh("10:00", "10:07") }, { wage: "10321" }));
    expect(s.lines[0].amount).toBe(Math.ceil((10321 * 28) / 60)); expect(s.gross).toBe(s.lines.reduce((a, l) => a + l.amount, 0));
  });
});

describe("최저임금", () => {
  it("같으면 괜찮고 1원만 낮아도 알려요. 다음 해에 걸친 계약은 그 해 값도 봐요", () => {
    expect(belowMin(10320, "2026-12-01", "2026-12-31")).toBeNull(); expect(belowMin(10319, "2026-12-01", "2026-12-31")).toEqual({ year: 2026, min: 10320 });
    expect(belowMin(10320, "2026-12-01", "2027-01-01")).toEqual({ year: 2027, min: 10700 }); expect(belowMin(10320, "2026-12-01", "")?.year).toBe(2027);
    expect(belowMin(10700, "2026-12-01", "")).toBeNull(); expect(belowMin(1, "2028-01-01", "")).toBeNull(); expect(belowMin(0, "2026-01-01", "")).toBeNull();
  });
});

describe("공제", () => {
  it("2026년 보험료: 공단 예시와 같아요", () => {
    expect(insOf("np", "2026-12", 1_060_000)).toBe(50350);
    expect(["np", "hi", "lt", "ei"].map((k) => insOf(k as "np", "2026-12", 1_000_000))).toEqual([47500, 35950, 4720, 9000]);
    expect(careRatio(9448, 71900)).toBe(1314); expect(careRatio(9994, 71900)).toBe(1390); // 복지부 발표 13.14% · 13.90%
  });
  it("국민연금 상 · 하한액은 7월에 바뀌고, 천 원 미만은 버려요", () => {
    expect(insOf("np", "2026-06", 100_000)).toBe(19000); expect(insOf("np", "2026-07", 100_000)).toBe(19470); expect(insOf("np", "2026-12", 1_060_999)).toBe(50350);
    expect(insOf("np", "2026-12", 9_000_000)).toBe(313020); expect(insOf("np", "2027-06", 1_000_000)).toBe(50000);
  });
  it("확인하지 못한 값은 0원으로 넘어가지 않아요", () => {
    expect(insOf("ei", "2027-01", 1_000_000)).toBeNull(); expect(insOf("np", "2027-07", 1_000_000)).toBeNull(); expect(insOf("hi", "2028-01", 1_000_000)).toBeNull(); expect(ratesOf("2028-01")).toBeNull();
    const d = mk(week5("10:00", "14:00"), { month: "2027-01", wage: "10700", ded: "ins" });
    expect(payOf(d).missing).toEqual(["고용보험"]);
    d.ovr.ei = "9000"; expect(payOf(d).missing).toEqual([]); expect(cut(d, "ei")).toBe(9000);
    d.ovr.ei = ""; d.ins.ei = false; expect(payOf(d).missing).toEqual([]); expect(cut(d, "ei")).toBeUndefined();
  });
  it("3.3%(2026년 지급) 는 3% 와 그 10% 로 나누고 10원 미만을 버려요", () => {
    const d = mk({}, { ded: "biz", extras: [{ name: "", amt: "1234567", free: false }] });
    expect([cut(d, "bt"), cut(d, "bl"), payOf(d).net]).toEqual([37030, 3700, 1234567 - 40730]);
  });
  it("사업소득 원천징수는 일한 달이 아니라 지급일로 갈려요(2027-01-01 부터 2.2%)", () => {
    const cutOf = (month: string, payDate: string) => { const s = payOf(mk({}, { ded: "biz", month, payDate, extras: [{ name: "", amt: "1234567", free: false }] })); return s.cuts.map((c) => c.amount); };
    const old = [37030, 3700], cur = [24690, 2460];
    expect([bizTaxOn("2026-12-31"), bizTaxOn("2027-01-01"), bizTaxOn("2020-05-01"), bizTaxOn("2030-01-01")]).toEqual([30_000, 20_000, 30_000, 20_000]);
    expect(cutOf("2026-12", "2026-12-31")).toEqual(old); expect(cutOf("2026-12", "2027-01-01")).toEqual(cur); expect(cutOf("2026-12", "2027-01-10")).toEqual(cur);
    expect(cutOf("2027-01", "2026-12-31")).toEqual(old); expect(cutOf("2027-01", "2027-01-31")).toEqual(cur);
    // 지급일이 비거나 깨졌으면 그달 말일
    expect(cutOf("2026-12", "")).toEqual(old); expect(cutOf("2027-01", "")).toEqual(cur); expect(paidOn({ month: "2028-02", payDate: "2028-02-30" })).toBe("2028-02-29");
  });
  it("원천징수 비율 이름과 안내도 지급일을 따라가고, 4대보험은 일한 달 그대로예요", () => {
    expect([bizPct("2026-12-31"), bizPct("2027-01-01")]).toEqual(["3.3%", "2.2%"]);
    const a = bizNote({ month: "2026-12", payDate: "" }, "받는 날"), b = bizNote({ month: "2026-12", payDate: "2027-01-10" }, "받는 날");
    expect(a).toContain("2026년 12월 31일 지급 기준으로 3.3%"); expect(a).toContain("말일로 계산했어요"); expect(b).toContain("2027년 1월 10일 지급 기준으로 2.2%예요(소득세 2% + 지방소득세 0.2%)"); expect(b).not.toContain("말일"); expect(b).toContain("소득세법 제129조, 2027년 1월 1일 시행");
    const ins = (payDate: string) => payOf(mk(week5("10:00", "14:00"), { ded: "ins", payDate })).cuts; expect(ins("2027-01-10")).toEqual(ins("2026-12-31"));
    expect(fs.readFileSync("src/tools-labor.ts", "utf8")).toContain("doc.month = month; doc.payDate = moveMonthDay(doc.payDate, n);"); // 달을 옮길 때 지급일도 같이
  });
  it("비과세는 보험료에서 빼고, 고쳐 적은 건강보험료로 장기요양을 계산해요. 지방소득세는 소득세의 10%", () => {
    const d = mk({}, { ded: "ins", extras: [{ name: "수당", amt: "1000000", free: false }, { name: "식대", amt: "200000", free: true }] });
    expect(cut(d, "np")).toBe(47500); d.ovr.hi = "40000"; expect(cut(d, "lt")).toBe(5250); d.ovr.it = "12340"; expect(cut(d, "lit")).toBe(1230);
    const s = payOf(d); expect(s.net).toBe(s.gross - s.cuts.reduce((a, c) => a + (c.amount ?? 0), 0)); expect(s.gross).toBe(1200000);
  });
  it("값마다 공식 출처가 적혀 있어요", () => {
    const src = fs.readFileSync("src/labor-rates.ts", "utf8");
    for (const m of ["minWage: 10320, //", "minWage: 10700, //", "employ: null, //"]) expect(src).toContain(m);
    expect(Object.keys(RATES)).toEqual(["2026", "2027"]); expect(PENSION_BOUNDS.at(-1)?.to).toBe("2027-06");
    // 법정 값은 한 파일에만(안내 페이지 글은 따로 맞춰요)
    for (const f of ["src/labor-lib.ts", "src/tools-labor.ts"]) expect(fs.readFileSync(f, "utf8")).not.toMatch(/10[,_]?320|10[,_]?700|7\.19|13\.14/);
    for (const f of ["public/labor.html", "public/wage.html"]) {
      const page = fs.readFileSync(f, "utf8");
      for (const y of Object.values(RATES)) expect(page, f).toContain(`${y.minWage.toLocaleString("en-US")}원`);
      expect(/2027년[^<]*아직 확인하지 못해서/.test(page), f).toBe(RATES[2027].employ === null);
    }
  });
});

describe("저장한 것 읽기", () => {
  it("그대로 되읽고, 깨진 값은 모양을 맞춰요", () => {
    const d = mk(week5("10:00", "14:00"), { days: { "2026-12-01": { k: "absent", s: "", e: "", b: "0" } }, weeks: { "2026-12-07": false } });
    expect(readLabor(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(readLabor({ id: "x", type: "pay", sched: [{ on: true, s: "99:99" }], month: "bad", holiday: 9, days: { x: 1, "2026-12-01": { k: "?" } } })).toMatchObject({ month: "2026-12", holiday: 0, days: {} });
    expect(readLabor({ id: "x", type: "quote", sched: [] })).toBeNull(); expect(readSaved("깨짐")).toEqual([]); expect(readSaved('[{"doc":null}]')).toEqual([]);
    expect(laborFilled(emptyLabor("a", "contract", "2026-12-22"))).toBe(false); expect(emptyLabor("a", "pay", "2027-01-10").month).toBe("2026-12"); expect(emptyLabor("a", "pay", "2026-12-22").month).toBe("2026-12");
  });
});

describe("쪽 배치", () => {
  const long = "아주 긴 이름과 주소를 적어도 칸을 넘지 않아야 해요 ".repeat(4);
  const inside = (pages: Op[][]) => { for (const o of pages.flat()) { if (o.t !== "text") continue; const w = measure(o.s, o.size), x = o.align === "center" ? o.x - w / 2 : o.align === "right" ? o.x - w : o.x; expect(x, o.s).toBeGreaterThan(20); expect(x + w, o.s).toBeLessThan(PAGE_W - 20); expect(o.y, o.s).toBeLessThan(PAGE_H - 10); } };
  it("계약서에 법에서 적으라는 항목이 다 있고 한 쪽에 들어가요", () => {
    const d = { ...mk(week5("10:00", "14:00")), type: "contract" as const, start: "2026-12-23", place: "한빛분식", job: "홀 서빙" }, p = layoutContract(d, measure), t = texts(p.flat()).join("\n");
    expect(p).toHaveLength(1); inside(p);
    for (const s of ["계약 기간", "일하는 곳", "하는 일", "근로일과 시간", "주휴일", "임금", "연차휴가", "사회보험", "계약서 교부", "1주 소정근로시간 20시간", "10,320원", "끝나는 날을 정하지 않음", "매월 10일"]) expect(t).toContain(s);
    expect(t).not.toContain("18세 미만"); expect(texts(layoutContract({ ...d, w: { ...d.w, birth: "2010-01-01" } }, measure).flat()).join()).toContain("18세 미만");
    inside(layoutContract({ ...d, me: { name: long, ceo: long, tel: long, addr: long }, w: { name: long, birth: "", tel: "", addr: long }, place: long, job: long, memo: (long + "\n").repeat(12) }, measure));
  });
  it("명세서에 시행령 제27조의2 항목이 다 있고, 31일을 다 일해도 넘치지 않아요", () => {
    const all = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [i, sh("18:00", "02:00", "60")]));
    const d = mk(all, { five: true, ded: "ins", payDate: "2027-01-10", w: { name: "김하늘", birth: "2003-05-01", tel: "", addr: "" }, memo: long, extras: [{ name: long.slice(0, 30), amt: "100000", free: true }] }), p = layoutPay(d, measure), t = texts(p.flat()).join("\n");
    inside(p); for (const s of ["김하늘", "2003년 5월 1일", "2027년 1월 10일", "지급 합계", "공제 합계", "실지급액", "기본급", "× 1.5", "× 0.5", "국민연금", "근무 기록", "12.31 (목)"]) expect(t).toContain(s);
    expect(layoutPay(mk(week5("10:00", "14:00"), { ded: "ins" }), measure)).toHaveLength(1);
  });
});

describe("이어진 곳", () => {
  it("안내 페이지 · 서비스 워커 · 사이트맵 · 처리방침", () => {
    const read = (f: string) => fs.readFileSync(f, "utf8");
    expect(read("public/labor.html")).toContain('href="/#labor"'); 
    // 견적서 안내를 본떠 만들 때 남은 글이 없는지 — 다른 도구로 가는 '같이 쓰는 도구'와 푸터는 빼고 봐요
    expect(read("public/labor.html").replace(/<section class="related-wrap"[\s\S]*?<\/section>|<footer>[\s\S]*<\/footer>/g, "")).not.toMatch(/견적|estimate/);
    expect(read("config/sw.js")).toContain("'/labor': './labor'"); expect(read("config/sw-plugin.ts")).toContain('"labor.html": "./labor"');
    expect(read("public/sitemap.xml")).toContain("/labor</loc>"); expect(read("index.html")).toContain('href="/labor"');
    expect(read("public/privacy.html")).toContain("근로계약서 · 임금명세서");
  });
  it("법률 자문으로 보이는 말을 쓰지 않아요", () => { for (const f of ["public/labor.html", "src/tools-labor.ts", "src/labor-lib.ts"]) expect(fs.readFileSync(f, "utf8")).not.toMatch(/법적 효력|위법|불법|자문|상담|안심|걱정/); });
});

describe("계약서에서 명세서로 넘길 때 시작일", () => {
  it("계약서 쓴 날이 그대로 들어간 시작일은 비워서, 이달 1일부터 쉬는 날로 채워지지 않아요", () => {
    const c = { ...emptyLabor("c", "contract", "2026-12-22"), wage: "10320", month: "2026-12" };
    c.sched[1] = sh("09:00", "13:00"); c.sched[3] = sh("09:00", "13:00");
    expect(c.start).toBe("2026-12-22");
    expect(payStartFrom(c)).toBe("");
    const before = payOf({ ...c, type: "pay", start: c.start });
    const after = payOf({ ...c, type: "pay", start: payStartFrom(c) });
    expect(after.work).toBeGreaterThan(before.work); // 1~21일도 근무일로 셈
    expect(payOf({ ...c, type: "pay", start: "2026-12-10" }).work).toBeGreaterThan(before.work);
  });
  it("계약서 쓴 날과 다르게 정한 시작일은 그대로 넘겨요", () => {
    expect(payStartFrom({ start: "2026-12-10", sign: "2026-12-22" })).toBe("2026-12-10");
    expect(payStartFrom({ start: "2027-01-05", sign: "2026-12-22" })).toBe("2027-01-05");
    expect(payStartFrom({ start: "", sign: "2026-12-22" })).toBe("");
  });
});
