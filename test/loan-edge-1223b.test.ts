// 차용증 경계값 12-23(키보드 · 화면 읽기 점검 차수): 0원 · 윤년 · 자정(한국 시각) · 빈 값 · 아주 큰 값 · 소수점
import fs from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { emptyLoan, interestOf, loanOf, rateOf, rateText, spanOf, giftGap, type Loan } from "../src/loan-lib.js";
import { kstDateLabel } from "../src/lib.js";

const mk = (o: Partial<Loan> = {}): Loan => ({ ...emptyLoan("a", "2026-12-23"), amt: "1000000", date: "2027-01-10", rate: "4.6", first: "2028-01-10", n: "1", way: "once", ...o });
afterEach(() => vi.useRealTimers());

describe("0원 · 빈 값", () => {
  it("0원 · 0% 는 계산하지 않고 안내해요", () => {
    expect(loanOf(mk({ amt: "0" })).bad[0]).toContain("금액");
    expect(loanOf(mk({ rate: "0" })).bad.join()).toContain("이율");
    expect(loanOf(mk({ rate: "0.00" })).turns).toEqual([]);
    expect(loanOf(mk({ rate: "0", free: true })).turns[0].pay).toBe(1_000_000);
  });
  it("0원이어도 원 아래 버림은 음수 · NaN 이 나오지 않아요", () => {
    expect(interestOf(0, 460, { months: 12, days: 0 })).toBe(0);
    expect(interestOf(1, 2000, { months: 0, days: 1 })).toBe(0);
    expect(giftGap(0, 0)).toBeNull();
  });
});
describe("윤년", () => {
  it("2월 29일에 빌려 평년 2월 28일에 갚으면 꼭 1년", () => {
    expect(spanOf("2028-02-29", "2029-02-28")).toEqual({ months: 12, days: 0 });
    expect(loanOf(mk({ date: "2028-02-29", first: "2029-02-28", rate: "5" })).interest).toBe(50_000);
  });
  it("2월 29일에 갚기로 한 매달 상환은 평년 2월에 28일", () => {
    expect(loanOf(mk({ way: "principal", date: "2027-12-01", first: "2028-01-29", n: "3" })).turns.map((t) => t.date)).toEqual(["2028-01-29", "2028-02-29", "2028-03-29"]);
    expect(loanOf(mk({ way: "principal", date: "2028-12-01", first: "2029-01-29", n: "2" })).turns.map((t) => t.date)).toEqual(["2029-01-29", "2029-02-28"]);
  });
});
describe("자정 · 시간대", () => {
  it("오늘은 한국 날짜예요 — UTC 로는 아직 전날이어도, 자정 직전은 그날", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T15:00:00Z")); expect(kstDateLabel()).toBe("2026.12.24");
    vi.setSystemTime(new Date("2026-12-23T14:59:59Z")); expect(kstDateLabel()).toBe("2026.12.23");
    vi.setSystemTime(new Date("2028-02-28T15:00:00Z")); expect(kstDateLabel()).toBe("2028.02.29");
    vi.setSystemTime(new Date("2026-12-31T15:00:00Z")); expect(kstDateLabel()).toBe("2027.01.01");
  });
  it("돈을 건넨 날과 같은 날 갚으면 안 돼요(자정 넘기기 전)", () => {
    expect(loanOf(mk({ first: "2027-01-10" })).bad.join()).toContain("뒤여야");
    expect(loanOf(mk({ first: "2027-01-11", rate: "20" })).turns[0].interest).toBe(547); // 하루
  });
});
describe("아주 큰 값 · 소수점", () => {
  it("99억 · 연 20% · 360번도 합이 맞아요", () => {
    const s = loanOf(mk({ amt: "9999999999", rate: "20", way: "annuity", n: "360", first: "2027-02-10" }));
    expect(s.bad).toEqual([]); expect(s.turns.reduce((a, t) => a + t.principal, 0)).toBe(9_999_999_999); expect(Number.isSafeInteger(s.total)).toBe(true);
  });
  it("이율 소수점 둘째 자리까지, 셋째 자리는 버려요", () => {
    expect(rateOf(rateText("4.999"))).toBe(499); expect(rateOf("0.01")).toBe(1); expect(rateText("20.5")).toBe("20.5");
    expect(loanOf(mk({ rate: "20.01" })).bad.join()).toContain("연 20%"); expect(loanOf(mk({ rate: "19.99" })).bad).toEqual([]);
  });
});
describe("키보드 · 화면 읽기", () => {
  const src = fs.readFileSync("src/tools-loan.ts", "utf8");
  it("스크롤되는 미리보기 칸은 키보드로 초점을 받고 이름이 있어요", () => {
    expect(src).toMatch(/class: "est-side", tabindex: "0", role: "region", "aria-label": "미리보기/);
  });
  it("두 번 눌러야 하는 지우기는 물음을 화면 읽기에 알려요", () => { expect(src).toMatch(/b\.classList\.add\("est-sure"\); say\(ask\)/); });
});
