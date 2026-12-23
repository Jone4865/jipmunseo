// 차용증: 회차 날짜 · 이자(민법 제600조 · 이자제한법) · 원금이 1원까지 맞는지 · 증여 기준 경계 · 갚은 기록 · 쪽 배치
import fs from "node:fs";
import { describe, it, expect } from "vitest";
import {
  LOAN_LAW, LOAN_WAYS, MAX_TIMES, emptyLoan, giftGap, interestOf, layoutLoan, layoutPaid, loanFilled, loanName, loanOf, mergeLoans, paidOf, paidRows, rateOf, rateText, readLoans, ruleText, spanOf, timesText, wayText, type Loan,
} from "../src/loan-lib.js";
import { PAGE_H, PAGE_W, type Op } from "../src/estimate-lib.js";

const read = (f: string) => fs.readFileSync(f, "utf8");
const measure = (s: string, size: number) => [...s].reduce((a, c) => a + (c > "~" ? size * 0.9 : size * 0.55), 0);
const texts = (p: Op[][]) => p.flat().flatMap((o) => (o.t === "text" ? [o.s] : []));
const mk = (o: Partial<Loan> = {}): Loan => ({ ...emptyLoan("a", "2026-12-23"), amt: "12000000", date: "2027-01-10", rate: "4.6", first: "2027-02-10", n: "12", way: "annuity", ...o });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("날짜", () => {
  it("회차 날짜는 첫 날짜에서 세요 — 없는 날만 말일로, 다음 달엔 제자리로", () => {
    const days = (first: string, n = 4) => loanOf(mk({ date: "2026-12-01", first, n: String(n) })).turns.map((t) => t.date);
    expect(days("2027-01-31")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(days("2028-01-31", 3)).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
    expect(days("2027-01-30", 3)).toEqual(["2027-01-30", "2027-02-28", "2027-03-30"]);
    expect(days("2028-01-29", 3)).toEqual(["2028-01-29", "2028-02-29", "2028-03-29"]);
    expect(days("2027-01-29", 3)).toEqual(["2027-01-29", "2027-02-28", "2027-03-29"]);
    expect(days("2027-02-28", 3)).toEqual(["2027-02-28", "2027-03-28", "2027-04-28"]); // 28일로 정했으면 말일로 바뀌지 않아요
    expect(days("2027-12-15", 2)).toEqual(["2027-12-15", "2028-01-15"]);
  });
  it("꽉 찬 달과 남는 날", () => {
    for (const [a, b, months, days] of [
      ["2027-01-10", "2027-02-10", 1, 0], ["2027-01-10", "2027-02-09", 0, 30], ["2027-01-10", "2027-02-25", 1, 15], ["2027-01-31", "2027-02-28", 1, 0], ["2028-01-31", "2028-02-28", 0, 28], ["2028-01-31", "2028-02-29", 1, 0],
      ["2028-02-28", "2028-03-01", 0, 2], ["2027-02-28", "2027-03-01", 0, 1], ["2028-02-29", "2029-02-28", 12, 0], ["2027-12-23", "2028-12-23", 12, 0], ["2028-01-01", "2028-12-31", 11, 30], ["2027-01-10", "2027-01-11", 0, 1],
    ] as [string, string, number, number][]) expect(spanOf(a, b), `${a}~${b}`).toEqual({ months, days });
  });
});

describe("이자", () => {
  it("1년 이자는 윤년에도 원금 × 이율이고, 원 아래는 버려요", () => {
    expect(interestOf(100_000_000, 460, { months: 12, days: 0 })).toBe(4_600_000);
    expect(interestOf(1_000_000, 500, { months: 1, days: 0 })).toBe(4166); // 4,166.67
    expect(interestOf(1_000_000, 500, { months: 0, days: 10 })).toBe(1369); // 1,369.86
    expect(interestOf(1_000_000, 500, { months: 1, days: 10 })).toBe(5536); // 더한 뒤에 버려요
    expect(interestOf(9_999_999_999, 2000, { months: 12, days: 0 })).toBe(1_999_999_999);
    expect(interestOf(100_000_000, 435, { months: 12, days: 0 })).toBe(4_350_000);
  });
  it("연 20%여도 1년 안의 어느 기간이든 원금의 20%를 넘지 않아요(윤년 포함)", () => {
    for (const from of ["2027-01-01", "2027-02-28", "2027-03-01", "2028-01-31", "2028-02-29"]) for (let d = 1; d <= 366; d++) {
      const to = new Date(Date.parse(`${from}T00:00:00Z`) + d * 86400_000).toISOString().slice(0, 10), s = spanOf(from, to);
      if (s.months < 12) expect(interestOf(10_000_000, 2000, s), `${from}~${to}`).toBeLessThan(2_000_000);
    }
  });
  it("한 번에 갚기: 단리로 기간만큼", () => {
    const s = loanOf(mk({ way: "once", amt: "50000000", rate: "4.6", date: "2027-01-10", first: "2029-01-10" }));
    expect(s.turns).toEqual([{ no: 1, date: "2029-01-10", principal: 50_000_000, interest: 4_600_000, pay: 54_600_000, left: 0 }]);
    expect(loanOf(mk({ way: "once", n: "" })).bad).toEqual([]);
  });
  it("이자만 매달: 원금은 마지막에", () => {
    const s = loanOf(mk({ way: "interest", amt: "12000000", rate: "5", n: "3" }));
    expect(s.turns.map((t) => [t.principal, t.interest, t.left])).toEqual([[0, 50000, 12_000_000], [0, 50000, 12_000_000], [12_000_000, 50000, 0]]);
  });
  it("원금균등: 나누어떨어지지 않는 돈은 마지막에", () => {
    const s = loanOf(mk({ way: "principal", amt: "10000000", rate: "6", n: "3" }));
    expect(s.turns.map((t) => [t.principal, t.interest, t.left])).toEqual([[3_333_333, 50_000, 6_666_667], [3_333_333, 33_333, 3_333_334], [3_333_334, 16_666, 0]]);
  });
  it("원리금균등: 알려진 값(1억 · 연 5% · 12번 → 매달 8,560,748원)", () => {
    const s = loanOf(mk({ amt: "100000000", rate: "5", n: "12" })), pays = s.turns.map((t) => t.pay);
    expect(new Set(pays.slice(0, -1))).toEqual(new Set([8_560_748])); expect(Math.abs(pays[11] - 8_560_748)).toBeLessThan(12); expect(s.interest).toBeGreaterThan(2_728_900); expect(s.interest).toBeLessThan(2_729_100);
  });
  it("첫 기간이 한 달보다 길거나 짧아도 두 번째부터 같은 금액이에요", () => {
    const base = loanOf(mk()).turns, long = loanOf(mk({ date: "2026-12-26" })), short = loanOf(mk({ date: "2027-01-25" }));
    expect(long.span).toEqual({ months: 1, days: 15 }); expect(short.span).toEqual({ months: 0, days: 16 });
    for (const s of [long, short]) { expect(s.turns.slice(1)).toEqual(base.slice(1)); expect(s.turns[0].principal).toBe(base[0].principal); }
    expect(long.turns[0].interest).toBeGreaterThan(base[0].interest); expect(short.turns[0].interest).toBeLessThan(base[0].interest);
  });
  it("어떤 조건이든 원금 합은 빌린 돈과 같고 음수가 없어요", () => {
    for (const [way] of LOAN_WAYS) for (const amt of ["360", "100001", "9999999", "217391305", "9999999999"]) for (const n of ["1", "7", "36", String(MAX_TIMES)]) for (const rate of ["0.01", "4.6", "20"]) {
      const s = loanOf(mk({ way, amt, n, rate }));
      expect(s.bad).toEqual([]); expect(sum(s.turns.map((t) => t.principal))).toBe(Number(amt)); expect(s.turns.at(-1)!.left).toBe(0);
      expect(s.turns.every((t) => t.principal >= 0 && t.interest >= 0 && t.left >= 0 && t.pay === t.principal + t.interest)).toBe(true); expect(sum(s.turns.map((t) => t.pay))).toBe(s.total);
    }
  });
  it("이자 없음", () => {
    const s = loanOf(mk({ free: true, rate: "4.6", n: "7", amt: "1000000" })); expect(s.interest).toBe(0); expect(s.turns[0].pay).toBe(142_857); expect(s.turns[6].pay).toBe(142_858);
    expect(loanOf(mk({ free: true, way: "interest" })).bad[0]).toContain("다른 갚는 방법");
  });
});

describe("못 받는 값", () => {
  it("이율은 20%까지", () => {
    expect(LOAN_LAW.maxRate).toBe(2000); expect(loanOf(mk({ rate: "20" })).bad).toEqual([]); expect(loanOf(mk({ rate: "20.00" })).bad).toEqual([]);
    expect(loanOf(mk({ rate: "20.01" })).bad[0]).toContain("연 20%"); expect(loanOf(mk({ late: "20.01" })).bad[0]).toContain("늦게 갚을 때"); expect(loanOf(mk({ late: "20" })).bad).toEqual([]);
    expect(loanOf(mk({ free: true, rate: "30" })).bad).toEqual([]);
  });
  it("비었거나 앞뒤가 바뀐 칸", () => {
    expect(loanOf(emptyLoan("x", "2026-12-23")).bad).toHaveLength(3);
    for (const [o, t] of [[{ first: "2027-01-10" }, "뒤여야"], [{ first: "2026-01-10" }, "뒤여야"], [{ n: "0" }, "횟수"], [{ n: "" }, "횟수"], [{ n: "361" }, "360번"], [{ amt: "11" }, "횟수가 많아요"], [{ rate: "" }, "이율"], [{ rate: "0" }, "이자 없음"], [{ date: "" }, "건넨 날"], [{ amt: "0" }, "금액"]] as [Partial<Loan>, string][]) {
      const s = loanOf(mk(o)); expect(s.bad.join(), JSON.stringify(o)).toContain(t); expect(s.turns).toEqual([]);
    }
  });
  it("칸 글자", () => {
    for (const [a, b] of [["4.6%", "4.6"], ["４．６", "4.6"], ["4,6", "4.6"], ["004.655", "4.65"], [".5", "0.5"], ["", ""], ["abc", ""], ["4.", "4."], ["123", "12"]]) expect(rateText(a), a).toBe(b);
    expect([rateOf("4.6"), rateOf("4."), rateOf("0.05"), rateOf("19.99"), rateOf("")]).toEqual([460, 400, 5, 1999, 0]); expect(timesText("012번")).toBe("12");
  });
});

describe("증여 기준(상증세법 제41조의4)", () => {
  it("1년 차이가 1천만 원 '미만'인지 1원 단위로", () => {
    expect(giftGap(217_391_304, 0)).toEqual({ gap: 9_999_999, over: false }); expect(giftGap(217_391_305, 0)).toEqual({ gap: 10_000_000, over: true });
    expect(giftGap(1_000_000_000, 360)).toEqual({ gap: 10_000_000, over: true }); expect(giftGap(1_000_000_000, 361)).toEqual({ gap: 9_900_000, over: false });
    expect(giftGap(1_000_000_000, 460)).toBeNull(); expect(giftGap(0, 0)).toBeNull();
  });
  it("안내 페이지의 값이 코드와 같아요", () => {
    const html = read("public/loan.html"); expect(html).toContain(`연 ${LOAN_LAW.maxRate / 100}%`); expect(html).toContain(`연 ${LOAN_LAW.fairRate / 100}%`); expect(html).toContain("1,000만 원 이상");
    for (const law of ["이자제한법", "제41조의4", "제43조", "민법 제600조"]) expect(html).toContain(law);
  });
});

describe("갚은 기록", () => {
  const l = mk({ free: true, amt: "1200000", paid: [{ id: "2", date: "2027-03-12", amt: "150000" }, { id: "1", date: "2027-02-10", amt: "100000" }, { id: "3", date: "", amt: "5" }, { id: "4", date: "2027-04-01", amt: "" }] });
  it("날짜 차례로 더하고, 덜 적은 줄은 세지 않아요", () => { expect(paidRows(l).map((r) => [r.id, r.sum])).toEqual([["1", 100_000], ["2", 250_000]]); });
  it("오늘까지 갚기로 한 돈, 남은 돈, 다음 회차", () => {
    const s = loanOf(l); expect(paidOf(l, s, "2027-03-09")).toMatchObject({ paid: 250_000, due: 100_000 });
    expect(paidOf(l, s, "2027-04-10")).toEqual({ paid: 250_000, due: 300_000, rest: 950_000, next: { no: 3, date: "2027-04-10", amt: 50_000 } });
    expect(paidOf({ ...l, paid: [{ id: "1", date: "2027-02-01", amt: "1200000" }] }, s, "2027-04-10")).toMatchObject({ rest: 0, next: null });
    expect(paidOf({ ...l, paid: [{ id: "1", date: "2027-02-01", amt: "1300000" }] }, s, "2027-04-10").rest).toBe(-100_000);
  });
  it("조건을 고쳐도 기록은 그대로예요", () => { const m = { ...l, n: "24", first: "2027-05-01" }; expect(paidRows(m)).toEqual(paidRows(l)); });
});

describe("저장", () => {
  it("읽기 · 깨진 값", () => {
    const l = mk({ from: { name: "김하늘", birth: "1960-01-02", tel: "010", addr: "서울" }, paid: [{ id: "p", date: "2027-02-10", amt: "1000" }] }), book = { list: [l], cur: "a" };
    expect(readLoans(JSON.stringify(book))).toEqual(book);
    for (const bad of [null, "", "{", "[]", '{"list":[{}]}', '{"list":3}']) expect(readLoans(bad)).toBeNull();
    const odd = readLoans('{"list":[{"id":"a","way":"zz","date":"2027-02-30","rate":"x9","n":"-3","miss":"9","paid":[{"id":"p","amt":"1,000원"},{"id":"p"},3]},{"id":"a"}],"cur":"q"}')!;
    expect(odd.cur).toBe("a"); expect(odd.list).toHaveLength(1); expect(odd.list[0]).toMatchObject({ way: "once", date: "", rate: "9", n: "3", miss: "", paid: [{ id: "p", date: "", amt: "1000" }] });
  });
  it("백업 합치기: 지금 것을 두고 없는 기록만 더해요", () => {
    const now = { list: [mk({ memo: "지금", paid: [{ id: "p1", date: "2027-02-10", amt: "1" }] })], cur: "a" }, add = { list: [mk({ memo: "옛", paid: [{ id: "p1", date: "2027-02-10", amt: "9" }, { id: "p2", date: "2027-03-10", amt: "2" }] }), mk({ id: "b" }), emptyLoan("c", "2026-12-23")], cur: "b" };
    expect(mergeLoans(now, add)).toEqual({ loans: 1, paid: 1, left: 0 }); expect(now.list.map((x) => x.id)).toEqual(["a", "b"]); expect(now.list[0].memo).toBe("지금"); expect(now.list[0].paid.map((p) => p.amt)).toEqual(["1", "2"]);
    const none = { list: [emptyLoan("z", "2026-12-23")], cur: "z" }; mergeLoans(none, add); expect(none.list.map((x) => x.id)).toEqual(["a", "b"]); expect(none.cur).toBe("a");
    const blank = { list: [emptyLoan("z", "2026-12-23")], cur: "z" }; mergeLoans(blank, { list: [emptyLoan("y", "2026-12-23")], cur: "y" }); expect(blank.list).toHaveLength(1);
    expect(loanFilled(emptyLoan("z", "2026-12-23"))).toBe(false); expect(loanName(emptyLoan("z", ""), 1)).toBe("차용증 2");
  });
});

describe("문서", () => {
  const inPage = (p: Op[][]) => { for (const o of p.flat()) { if (o.t !== "text") continue; const w = measure(o.s, o.size), x = o.align === "center" ? o.x - w / 2 : o.align === "right" ? o.x - w : o.x; expect(x, o.s).toBeGreaterThan(20); expect(x + w, o.s).toBeLessThan(PAGE_W - 20); expect(o.y, o.s).toBeLessThan(PAGE_H - 10); } };
  const who = { name: "김하늘", birth: "1960-03-05", tel: "010-1234-5678", addr: "서울특별시 마포구 월드컵로 1" };
  it("나눠 갚으면 상환표가 새 쪽에 붙고 계산 방법이 적혀요", () => {
    const l = mk({ from: who, to: { ...who, name: "김바다" }, bank: "국민은행 123-45 김하늘", late: "10", miss: "2", memo: "먼저 갚아도 됨" }), p = layoutLoan(l, measure), t = texts(p).join("\n"); inPage(p); expect(p).toHaveLength(2);
    for (const s of ["일금 일천이백만원정", "₩12,000,000", "연 4.6%", "붙임  상환표", "2027.02.10 (수)", "김바다", "2번이 되면", "지연손해금", "먼저 갚아도 됨"]) expect(t).toContain(s);
    expect(texts([p[1]]).filter((s) => /^\d{4}\.\d\d\.\d\d/.test(s))).toHaveLength(12); expect(ruleText(l, loanOf(l))).toContain("365");
  });
  it("한 번에 갚으면 한 쪽이고, 무이자면 '없음(무이자)'이라고 적어요", () => {
    const p = layoutLoan(mk({ way: "once", free: true, miss: "2" }), measure), t = texts(p).join("\n"); inPage(p); expect(p).toHaveLength(1); expect(t).toContain("없음(무이자)"); expect(t).not.toMatch(/상환표|요구할 수|지연손해금|%/);
    expect(wayText(mk({ way: "once" }), loanOf(mk({ way: "once" })))[1]).toBe("원금 12,000,000원 + 이자 46,000원 = 12,046,000원");
    expect(layoutLoan(mk({ n: "1" }), measure)).toHaveLength(1);
  });
  it("360번 · 긴 글도 쪽을 넘지 않고, 쪽마다 표 머리가 있어요", () => {
    const long = { name: "가".repeat(40), birth: "1960-03-05", tel: "0".repeat(30), addr: "나".repeat(100) };
    const l = mk({ amt: "9999999999", n: "360", rate: "20", late: "20", miss: "3", from: long, to: long, bank: "다".repeat(60), memo: "라 ".repeat(250) }), p = layoutLoan(l, measure); inPage(p);
    const heads = p.filter((q) => texts([q]).some((s) => /^\d{4}\.\d\d\.\d\d/.test(s))); expect(heads.length).toBeGreaterThan(8); for (const q of heads) expect(texts([q])).toContain("갚는 날");
    const many = { ...l, paid: Array.from({ length: 120 }, (_, i) => ({ id: `p${i}`, date: "2027-02-10", amt: "9999999999" })) }; inPage(layoutPaid(many, "2027-02-10", measure));
  });
  it("갚은 기록", () => {
    const l = mk({ from: who, paid: [{ id: "1", date: "2027-02-10", amt: "1025000" }] }), t = texts(layoutPaid(l, "2027-02-11", measure)).join("\n");
    for (const s of ["2027.02.10 (수)", "1,025,000", "받았음을 확인합니다", "2027년 2월 11일"]) expect(t).toContain(s);
  });
});

describe("연결", () => {
  it("안내 페이지 · 서비스 워커 · 사이트맵 · 처리방침", () => {
    expect(read("public/loan.html")).toContain('href="/#loan"'); expect(read("config/sw.js")).toContain("'/loan': './loan'"); expect(read("config/sw-plugin.ts")).toContain('"loan.html": "./loan"');
    expect(read("public/sitemap.xml")).toContain("/loan</loc>"); expect(read("public/privacy.html")).toContain("<b>차용증</b>");
  });
  it("세금이 안 나온다고 하거나 상담처럼 쓰지 않아요", () => { for (const f of ["public/loan.html", "src/tools-loan.ts", "src/loan-lib.ts"]) expect(read(f), f).not.toMatch(/안 나와요|괜찮아요|비과세|면제|자문|안심|걱정|손쉽|한눈|주민등록번호를 적/); });
});
