// 알바 근무 기록(12-23): 임금명세서와 같은 금액 · 요일 없는 근무 · 달에 걸친 주 · 달마다 다른 시급 · 오래 쌓인 기록 · 백업 합치기 · 쪽 배치
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { emptyLabor, payOf, datesOf, dowOf, addDays, type Labor, type Day } from "../src/labor-lib.js";
import { emptyJob, emptyTerms, emptyJob as job0, fillDays, gapOf, guessTime, hoursText, hoursMin, layoutWage, mergeBook, ownTerms, readBook, termsOf, wageOf, type Job, type Terms } from "../src/wage-lib.js";
import { PAGE_W, PAGE_H, type Op } from "../src/estimate-lib.js";

const day = (s: string, e: string, b = "0", k: Day["k"] = "work"): Day => ({ k, s, e, b });
const mk = (ym: string, t: Partial<Terms>, days: Record<string, Day> = {}): Job => ({ ...job0("j"), name: "한빛분식", months: { [ym]: { ...emptyTerms(), wage: "10320", ...t } }, days });
const amt = (j: Job, ym: string, key: string, until = "") => wageOf(j, ym, until).lines.find((l) => l.key === key)?.amount ?? 0;
const measure = (s: string, size: number) => [...s].reduce((a, c) => a + (c > "~" ? size * 0.9 : size * 0.55), 0);
const texts = (p: Op[][]) => p.flat().flatMap((o) => (o.t === "text" ? [o.s] : []));

describe("임금명세서와 같은 금액", () => {
  for (const five of [false, true]) for (const [s, e, b, n] of [["10:00", "15:00", "30", 5], ["18:00", "02:00", "60", 5], ["09:00", "20:00", "60", 5], ["12:00", "18:00", "0", 3]] as const)
    for (const ded of ["none", "biz", "ins"] as const)
      it(`${five ? "5명 이상" : "5명 미만"} ${s}~${e} 주 ${n}일 ${ded}`, () => {
        const pay: Labor = { ...emptyLabor("a", "pay", "2026-12-22"), wage: "10320", month: "2026-12", five, ded };
        for (let i = 1; i <= n; i++) pay.sched[i] = { on: true, s, e, b };
        const j = mk("2026-12", { five, ded });
        for (let d = "2026-11-23"; d <= "2027-01-09"; d = addDays(d, 1)) if (dowOf(d) >= 1 && dowOf(d) <= n) j.days[d] = day(s, e, b);
        const a = payOf(pay); j.months["2026-12"].week = String(a.week / 60);
        const w = wageOf(j, "2026-12");
        expect([w.lines, w.gross, w.net]).toEqual([a.lines, a.gross, a.net]);
      });
});

describe("요일이 정해지지 않은 알바", () => {
  const days = { "2026-12-08": day("10:00", "15:00"), "2026-12-11": day("10:00", "20:00") };
  it("1주 15시간부터 주휴가 붙고, 적지 않으면 0이에요", () => {
    expect(amt(mk("2026-12", { week: "15" }, days), "2026-12", "rest")).toBe(30960);
    expect(amt(mk("2026-12", { week: "14.98" }, days), "2026-12", "rest")).toBe(0);
    expect(amt(mk("2026-12", {}, days), "2026-12", "rest")).toBe(0);
  });
  it("5명 이상이어도 정한 시간 안은 연장으로 잡지 않고, 하루 8시간 · 1주 정한 시간을 넘긴 만큼만 연장이에요", () => {
    expect(wageOf(mk("2026-12", { week: "20", five: true }, days), "2026-12").over).toBe(120);
    expect(wageOf(mk("2026-12", { week: "10", five: true }, days), "2026-12").over).toBe(300);
    expect(wageOf(mk("2026-12", { week: "20" }, days), "2026-12").over).toBe(0);
  });
  it("유급휴가는 그날 적은 시간만큼(8시간까지)", () => { expect(amt(mk("2026-12", {}, { "2026-12-08": day("09:00", "21:00", "60", "paid") }), "2026-12", "paid")).toBe(82560); });
  it("일하지 않은 주와 결근한 주에는 주휴가 없고, 켜고 끌 수 있어요", () => {
    const j = mk("2026-12", { week: "20" }, { ...days, "2026-12-15": day("10:00", "15:00"), "2026-12-17": day("", "", "0", "absent") });
    expect(wageOf(j, "2026-12").weeks.filter((w) => w.on).map((w) => w.key)).toEqual(["2026-12-07"]);
    j.weeks = { "2026-12-07": false, "2026-12-14": true }; expect(wageOf(j, "2026-12").weeks.filter((w) => w.on).map((w) => w.key)).toEqual(["2026-12-14"]);
  });
});

describe("달에 걸친 주 · 달마다 다른 조건", () => {
  it("지난달 끝에 결근했으면 이번 달 첫 주 주휴가 빠지고, 지난달에만 일했어도 주휴는 이번 달에 들어가요", () => {
    const on = { "2026-12-30": day("10:00", "18:00") };
    expect(amt(mk("2027-01", { week: "20" }, on), "2027-01", "rest")).toBe(41280); expect(amt(mk("2027-01", { week: "20" }, on), "2027-01", "base")).toBe(0);
    expect(amt(mk("2027-01", { week: "20" }, { ...on, "2026-12-29": day("", "", "0", "absent") }), "2027-01", "rest")).toBe(0);
  });
  it("1월 시급을 고쳐도 12월은 그대로. 받은 돈 · 고친 공제는 이어받지 않아요", () => {
    const j = mk("2026-12", { week: "20", got: "500000", extra: "10000" }, { "2026-12-08": day("10:00", "15:00") }); j.months["2026-12"].ovr.np = "1";
    const before = wageOf(j, "2026-12"), t = ownTerms(j, "2027-01");
    expect(t).toMatchObject({ wage: "10320", week: "20", got: "", extra: "" }); expect(t.ovr.np).toBe("");
    t.wage = "10700"; t.ins.np = false; expect(wageOf(j, "2026-12")).toEqual(before); expect(termsOf(j, "2027-03").wage).toBe("10700"); expect(termsOf(j, "2026-10").wage).toBe("10320");
  });
  it("오늘까지는 앞으로의 근무와 아직 오지 않은 주휴일을 빼요", () => {
    const j = mk("2026-12", { week: "20" }); fillDays(j, "2026-12", [1, 2, 3, 4], { s: "10:00", e: "15:00", b: "0" });
    expect(amt(j, "2026-12", "base", "2026-12-09")).toBe(10320 * 5 * 6); expect(amt(j, "2026-12", "rest", "2026-12-09")).toBe(41280);
    expect(amt(j, "2026-12", "rest", "2026-12-13")).toBe(41280 * 2); expect(amt(j, "2026-12", "base")).toBe(10320 * 5 * 19);
  });
});

describe("받는 날과 원천징수 비율", () => {
  const net = (ym: string, payDate: string) => { const j = mk(ym, { ded: "biz", extra: "1000000", payDate }); return wageOf(j, ym).net; };
  it("12월분을 1월에 받으면 2.2%, 적지 않으면 그달 말일로 봐요", () => {
    expect([net("2026-12", ""), net("2026-12", "2026-12-31"), net("2026-12", "2027-01-01"), net("2027-01", ""), net("2027-01", "2026-12-31")]).toEqual([967000, 967000, 978000, 978000, 967000]);
  });
  it("받는 날은 다음 달로 이어받지 않고, 없던 옛 기록 · 깨진 날짜는 빈칸으로 읽어요", () => {
    const j = mk("2026-12", { ded: "biz", payDate: "2026-12-31" }); expect(termsOf(j, "2027-01").payDate).toBe(""); expect(termsOf(j, "2027-01").ded).toBe("biz");
    const read = (t: object) => readBook(JSON.stringify({ jobs: [{ id: "a", months: { "2026-12": t } }], cur: "a" }))!.jobs[0].months["2026-12"].payDate;
    expect([read({ ded: "biz" }), read({ payDate: "2027-02-30" }), read({ payDate: 3 }), read({ payDate: "2027-01-10" })]).toEqual(["", "", "", "2027-01-10"]);
  });
  it("같은 지급일이면 임금명세서와 같은 금액", () => {
    for (const payDate of ["2026-12-31", "2027-01-10", ""]) {
      const p = payOf({ ...emptyLabor("a", "pay", "2026-12-22"), month: "2026-12", ded: "biz", payDate, extras: [{ name: "", amt: "1234567", free: false }] }), q = wageOf(mk("2026-12", { ded: "biz", payDate, extra: "1234567" }), "2026-12");
      expect(q.cuts).toEqual(p.cuts);
    }
  });
});

describe("받은 돈과 차이", () => {
  const j = mk("2026-12", { week: "20" }, { "2026-12-08": day("10:00", "15:00") }), net = 10320 * 5 + 41280;
  const gap = (got: number | string) => gapOf({ ...j.months["2026-12"], got: String(got) }, wageOf(j, "2026-12"));
  it("같음 · 주휴만큼 적음 · 많음 · 빈칸", () => { expect(gap(net)).toEqual({ gap: 0, same: "" }); expect(gap(net - 41280)).toEqual({ gap: -41280, same: "주휴수당" }); expect(gap(net + 1)).toEqual({ gap: 1, same: "" }); expect(gap("")).toBeNull(); });
  it("모르는 보험료율이 있으면 차이를 내지 않아요(2027년 고용보험)", () => {
    const k = mk("2027-01", { ded: "ins", got: "1" }, { "2027-01-05": day("10:00", "15:00") }); expect(wageOf(k, "2027-01").missing).toEqual(["고용보험"]); expect(gapOf(k.months["2027-01"], wageOf(k, "2027-01"))).toBeNull();
    k.months["2027-01"].ovr.ei = "400"; expect(wageOf(k, "2027-01").missing).toEqual([]);
  });
});

describe("채우기 · 저장", () => {
  it("빈 날만 채우고, 새 날에는 같은 요일의 지난 시간을 넣어요", () => {
    const j = mk("2026-12", {}, { "2026-12-01": day("09:00", "12:00"), "2026-12-07": day("18:00", "22:00") });
    expect(fillDays(j, "2026-12", [2], { s: "10:00", e: "15:00", b: "30" })).toEqual(["2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]); expect(j.days["2026-12-01"].s).toBe("09:00");
    expect(guessTime(j, "2026-12-14").s).toBe("18:00"); expect(guessTime(j, "2026-12-09").s).toBe("10:00"); expect(guessTime(emptyJob("x"), "2026-12-09").s).toBe("10:00");
  });
  it("시간 칸", () => { expect(["20", "17.5", "017.555", ".5", "1a2", "400", "", "２０", "1.2.3"].map(hoursText)).toEqual(["20", "17.5", "17.55", "0.5", "12", "40", "", "20", "1.23"]); expect(hoursMin("17.5")).toBe(1050); });
  it("2년치를 저장해도 되읽어요. 깨진 것은 빼요", () => {
    const j = mk("2026-12", { week: "17.5", ded: "ins" }); for (let d = "2025-01-01"; d < "2027-01-01"; d = addDays(d, 1)) j.days[d] = day("10:00", "15:00", "30");
    const b = { jobs: [j], cur: "j" }; expect(readBook(JSON.stringify(b))).toEqual(b); expect(Object.keys(j.days)).toHaveLength(730);
    for (const bad of [null, "", "깨짐", "{}", '{"jobs":[]}', '{"jobs":[null,{"id":1}]}', "[]"]) expect(readBook(bad)).toBeNull();
    expect(readBook('{"jobs":[{"id":"a","days":{"x":1,"2026-02-31":{"k":"work"},"2026-12-01":{"k":"work","s":"99:00","e":"10:00"}},"months":{"bad":{}},"weeks":{"a":true}}],"cur":"zz"}')).toEqual({ cur: "a", jobs: [{ ...emptyJob("a"), days: { "2026-12-01": day("", "10:00") } }] });
  });
  it("백업을 더하면 있는 기록은 두고 없는 것만 넣어요", () => {
    const now = { cur: "j", jobs: [mk("2026-12", { wage: "11000" }, { "2026-12-01": day("09:00", "12:00") })] }, add = { cur: "k", jobs: [mk("2026-12", {}, { "2026-12-01": day("01:00", "02:00"), "2026-11-01": day("10:00", "11:00") }), { ...emptyJob("k"), days: { "2026-12-03": day("10:00", "11:00") } }] };
    expect(mergeBook(now, add)).toEqual({ days: 2, left: 0 }); expect(now.jobs[0].days["2026-12-01"].s).toBe("09:00"); expect(now.jobs[0].months["2026-12"].wage).toBe("11000"); expect(now.jobs).toHaveLength(2);
    const blank = { cur: "z", jobs: [emptyJob("z")] }; mergeBook(blank, add); expect(blank.jobs.map((x) => x.id)).toEqual(["j", "k"]); expect(blank.cur).toBe("j");
  });
});

describe("쪽 배치", () => {
  it("31일을 다 적어도 쪽 안에 들고, 직접 적은 기록이라고 써요", () => {
    const long = "아주긴가게이름".repeat(5), j = { ...mk("2026-12", { week: "40", five: true, ded: "ins", got: "3000000", extra: "50000" }), name: long };
    for (const d of datesOf("2026-12")) j.days[d] = day("18:00", "04:30", "60", dowOf(d) ? "work" : "holiday");
    const p = layoutWage(j, "2026-12", measure), t = texts(p).join("\n");
    for (const o of p.flat()) { if (o.t !== "text") continue; const w = measure(o.s, o.size), x = o.align === "center" ? o.x - w / 2 : o.align === "right" ? o.x - w : o.x; expect(x, o.s).toBeGreaterThan(20); expect(x + w, o.s).toBeLessThan(PAGE_W - 20); expect(o.y, o.s).toBeLessThan(PAGE_H - 10); }
    for (const s of ["날짜별 시간", "12.31 (목)", "받은 금액", "차이", "일한 사람이 직접 적은"]) expect(t).toContain(s);
    expect(t).not.toContain("예정"); const mid = texts(layoutWage(j, "2026-12", measure, "2026-12-23")); expect(mid.filter((s) => s === "예정")).toHaveLength(8); expect(mid.join()).toContain("2026년 12월 23일에 만들었고");
    expect(t).not.toMatch(/임금명세서|체불|신고/);
    expect(layoutWage(mk("2026-12", { week: "20" }, { "2026-12-08": day("10:00", "15:00") }), "2026-12", measure)).toHaveLength(1);
  });
});

describe("이어진 곳", () => {
  const read = (f: string) => fs.readFileSync(f, "utf8");
  it("안내 페이지 · 서비스 워커 · 사이트맵 · 처리방침", () => {
    expect(read("public/wage.html")).toContain('href="/#wage"'); expect(read("config/sw.js")).toContain("'/wage': './wage'"); expect(read("config/sw-plugin.ts")).toContain('"wage.html": "./wage"');
    expect(read("public/sitemap.xml")).toContain("/wage</loc>"); expect(read("index.html")).toContain('href="/wage"'); expect(read("public/privacy.html")).toContain("알바 근무 기록"); expect(read("public/labor.html")).toContain('href="/wage"');
  });
  it("자문처럼 보이는 말과 법정 값 숫자를 코드에 두지 않아요", () => {
    for (const f of ["public/wage.html", "src/tools-wage.ts", "src/wage-lib.ts"]) expect(read(f), f).not.toMatch(/법적 효력|위법|불법|자문|상담|안심|걱정|체불|신고하/);
    for (const f of ["src/tools-wage.ts", "src/wage-lib.ts"]) expect(read(f), f).not.toMatch(/10[,_]?320|10[,_]?700|7\.19|13\.14/);
  });
});
