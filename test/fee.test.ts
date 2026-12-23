// 관리비 나누기: 총액과 1원까지 맞는지 · 검침 이어받기 · 달마다 따로 · 쪽 배치
import fs from "node:fs";
import { describe, it, expect } from "vitest";
import {
  share, feeOf, monthOf, ownMonth, seedReads, lastRead, oldReads, usedOf, usedText, moveDate, splitNames, unitLabel, readFee, mergeFee, chatText, layoutTable, layoutBills, emptyBldg, emptyMonth, newItem, newUnit,
  MAX_FEE_ITEMS, MAX_UNITS, type Bldg, type FeeItem, type Month, type Way,
} from "../src/fee-lib.js";
import { PAGE_H, PAGE_W, type Op } from "../src/estimate-lib.js";

const read = (f: string) => fs.readFileSync(f, "utf8");
const measure = (s: string, size: number) => [...s].reduce((a, c) => a + (c > "~" ? size * 0.9 : size * 0.55), 0);
const units = (...ppl: number[]) => ppl.map((n, i) => ({ ...newUnit(`u${i}`, String(101 + i)), people: String(n) }));
const item = (way: Way, amt: number | "", o: Partial<FeeItem> = {}): FeeItem => ({ ...newItem(`i-${way}`, way, way), amt: String(amt), ...o });
const month = (us: Month["units"], items: FeeItem[], o: Partial<Month> = {}): Month => ({ ...emptyMonth(), units: us, items, ...o });
const pays = (m: Month) => feeOf(m).rows.map((r) => r.pay);
const rd = (a: string, b: string, u = "") => ({ a, b, u });
const texts = (p: Op[][]) => p.flat().flatMap((o) => (o.t === "text" ? [o.s] : []));

describe("나누기", () => {
  it("더하면 총액과 1원까지 같아요", () => {
    expect(share(100, [1n, 1n, 1n])).toEqual([34, 33, 33]);
    expect(share(10, [0n, 5n])).toEqual([0, 10]);
    expect(share(10, [0n, 0n])).toBeNull(); expect(share(10, [])).toBeNull();
    for (let t = 1; t < 4000; t += 7) for (const w of [[1n, 1n, 1n, 1n, 1n, 1n, 1n], [3n, 1n, 4n, 0n, 5n], [12345n, 1n, 99999999999n]]) {
      const s = share(t, w)!; expect(s.reduce((a, b) => a + b, 0)).toBe(t); expect(s.every((x) => x >= 0)).toBe(true);
    }
    expect(share(9_999_999_999, [99_999_999_999n, 99_999_999_998n])!.reduce((a, b) => a + b, 0)).toBe(9_999_999_999);
  });
  it("똑같이 · 사람 수 · 정해진 금액 · 직접 적기", () => {
    const us = units(1, 2, 3);
    expect(pays(month(us, [item("same", 30000)]))).toEqual([10000, 10000, 10000]);
    expect(pays(month(us, [item("people", 60000)]))).toEqual([10000, 20000, 30000]);
    expect(pays(month(us, [item("each", 20000)]))).toEqual([20000, 20000, 20000]);
    const s = feeOf(month(us, [item("own", "", { own: { u0: "5000", u2: "7000" } })])); expect(s.rows.map((r) => r.pay)).toEqual([5000, 0, 7000]); expect(s.total).toBe(12000);
  });
  it("항목에서 뺀 세대와 이달 쉬는 세대", () => {
    const us = units(1, 2, 3); us[2].skip = true;
    const s = feeOf(month(us, [item("same", 30000), item("each", 1000, { off: ["u0"] })]));
    expect(s.rows.map((r) => [r.label, r.pay])).toEqual([["101호", 15000], ["102호", 16000]]);
    expect(feeOf(month(units(1), [item("same", 100, { off: ["u0"] })])).bad[0].text).toContain("낼 세대가 없어요");
  });
  it("계량기: 소수 사용량, 모자란 값, 거꾸로 간 값", () => {
    const us = units(1, 1), mk = (meter: FeeItem["meter"]) => feeOf(month(us, [item("meter", 40000, { meter })]));
    expect(mk({ u0: rd("100", "112.5"), u1: rd("50.25", "87.75") }).rows.map((r) => r.pay)).toEqual([10000, 30000]);
    expect(mk({ u0: rd("100", "112.5") }).bad[0].text).toContain("102호의 검침 값");
    expect(mk({ u0: rd("100", "90"), u1: rd("0", "10") }).bad[0].text).toContain("이번 검침이 지난 검침보다 작아요");
    expect(mk({ u0: rd("100", "3", "30"), u1: rd("0", "10") }).rows.map((r) => r.pay)).toEqual([30000, 10000]);
    expect(mk({ u0: rd("5", "5"), u1: rd("7", "7") }).bad[0].text).toContain("모두 0");
    expect(usedOf(rd("0", "0"))).toBe(0n); expect(usedText(rd("1.5", "11.5"))).toBe("10"); expect(usedText(rd("0", "0.125"))).toBe("0.125"); expect(usedText(rd("0", "100"))).toBe("100");
  });
  it("사람 수가 비었거나 모두 0이면 알려요", () => {
    const us = units(1, 2); us[1].people = "";
    expect(feeOf(month(us, [item("people", 100)])).bad[0].text).toContain("102호의 사람 수");
    expect(feeOf(month(units(0, 0), [item("people", 100)])).bad[0].text).toContain("모두 0");
  });
  it("총액이 빈 항목은 그달에서 빠지고, 끝수를 올리면 더 걷히는 돈을 알려요", () => {
    const us = units(1, 1, 1), s = feeOf(month(us, [item("same", 10000), item("meter", "")], { round: 10 }));
    expect(s.items).toHaveLength(1); expect(s.bad).toEqual([]); expect(s.rows.map((r) => r.pay)).toEqual([3340, 3340, 3340]); expect([s.total, s.collect, s.over]).toEqual([10000, 10020, 20]);
    expect(feeOf(month(us, [item("same", 10000)], { round: 100 })).collect).toBe(10200);
  });
});

describe("달 넘기기", () => {
  const mk = (): Bldg => {
    const b = { ...emptyBldg("b"), name: "한빛빌라", bank: "국민 123 김하늘" };
    b.months["2026-10"] = month(units(1, 2), [item("meter", 40000, { name: "수도요금", meter: { u0: rd("100", "110"), u1: rd("200", "230") } }), item("each", 20000), item("own", "", { own: { u0: "3000" } })], { paid: ["u0"], due: "2026-10-31", memo: "이달만", round: 10 });
    return b;
  };
  it("세대와 정해진 금액은 이어받고 총액 · 입금 · 메모는 비워요", () => {
    const m = monthOf(mk(), "2026-11");
    expect(m.units).toHaveLength(2); expect(m.items.map((x) => x.amt)).toEqual(["", "20000", ""]); expect(m.items[2].own.u0).toBe("3000");
    expect(m.paid).toEqual([]); expect(m.memo).toBe(""); expect(m.due).toBe("2026-11-30"); expect(m.round).toBe(10);
    expect(m.items[0].meter.u1).toEqual(rd("230", ""));
  });
  it("두 달에 한 번 오는 수도: 건너뛴 달이 아니라 마지막으로 나눈 달의 검침부터", () => {
    const b = mk(), nov = ownMonth(b, "2026-11");
    nov.items[0].meter.u0.b = "115"; // 고지서가 없는 달에 검침만 적음
    expect(monthOf(b, "2026-12").items[0].meter.u0.a).toBe("110"); expect(monthOf(b, "2026-12").items[0].meter.u1.a).toBe("230");
    nov.items.splice(0, 1); // 그달에 항목을 지웠다가 다음 달에 같은 이름으로 다시 만들어도
    const dec = ownMonth(b, "2026-12"); dec.items.push(newItem("new", "수도요금", "meter")); seedReads(b, "2026-12", dec);
    expect(dec.items.at(-1)!.meter.u0.a).toBe("110");
  });
  it("계량기를 바꿔 사용량만 적은 달 뒤에는 그 앞의 검침을 쓰지 않아요", () => {
    const b = mk(), nov = ownMonth(b, "2026-11"); nov.items[0].amt = "100"; nov.items[0].meter = { u0: rd("110", "", "4"), u1: rd("230", "5", "9") };
    expect(lastRead(b, "2026-12", nov.items[0], nov.units[0])).toBe(""); expect(lastRead(b, "2026-12", nov.items[0], nov.units[1])).toBe("5");
  });
  it("지난달을 고쳐도 적어 둔 달은 그대로예요", () => {
    const b = mk(), nov = ownMonth(b, "2026-11"), was = JSON.stringify(nov);
    b.months["2026-10"].units.push(newUnit("u9", "301")); b.months["2026-10"].items[0].meter.u0.b = "111";
    expect(JSON.stringify(monthOf(b, "2026-11"))).toBe(was);
  });
  it("'이달 빼기'는 그달에만", () => { const b = mk(); b.months["2026-10"].units[1].skip = true; expect(monthOf(b, "2026-11").units.map((u) => u.skip)).toEqual([false, false]); expect(b.months["2026-10"].units[1].skip).toBe(true); });
  it("먼저 적어 둔 달의 지난 검침이 앞 달 기록과 달라지면 알리고 값은 두어요", () => {
    const b = mk(), nov = ownMonth(b, "2026-11"), x = nov.items[0]; expect(oldReads(b, "2026-11", nov, x)).toEqual([]);
    b.months["2026-10"].items[0].meter.u0.b = "113"; expect(oldReads(b, "2026-11", nov, x)).toEqual([{ label: "101호", last: "113" }]); expect(x.meter.u0.a).toBe("110");
    x.meter.u0.u = "5"; expect(oldReads(b, "2026-11", nov, x)).toEqual([]);
  });
  it("앞 달이 없으면 뒤 달의 세대를 가져오고 검침은 비워요", () => { const m = monthOf(mk(), "2026-09"); expect(m.units).toHaveLength(2); expect(m.items[0].meter).toEqual({}); expect(m.due).toBe("2026-09-30"); });
  it("날짜 옮기기", () => { expect(moveDate("2026-12-31", 2)).toBe("2027-02-28"); expect(moveDate("2027-01-10", -1)).toBe("2026-12-10"); expect(moveDate("", 1)).toBe(""); expect(moveDate("2027-02-28", 1)).toBe("2027-03-31"); expect(moveDate("2027-01-25", 1)).toBe("2027-02-25"); expect(moveDate("2027-01-30", 1)).toBe("2027-02-28"); });
  it("호수를 한 번에 적기", () => {
    expect(splitNames("101, 102  201호\n202,102,", [newUnit("x", "101")])).toEqual(["102", "201호", "202"]);
    expect(splitNames("201호 201", [])).toEqual(["201호"]); expect(unitLabel(newUnit("x", "반지하"))).toBe("반지하"); expect(unitLabel(newUnit("x"), 2)).toBe("3번째 세대");
  });
  it("저장한 것 읽기 · 백업 합치기", () => {
    const b = mk(), book = { list: [b], cur: "b" }; expect(readFee(JSON.stringify(book))).toEqual(book);
    for (const bad of [null, "", "{", "[]", '{"list":[{}]}', '{"list":3}']) expect(readFee(bad)).toBeNull();
    const odd = readFee('{"list":[{"id":"a","months":{"2026-13":{},"2026-12":{"units":[{"id":"u","people":"x3"},{"id":"u"}],"items":[{"id":"i","way":"zz","off":["none","u","u"],"meter":{"none":{}}}],"round":7}}}],"cur":"z"}')!;
    expect(odd.cur).toBe("a"); expect(Object.keys(odd.list[0].months)).toEqual(["2026-12"]); expect(odd.list[0].months["2026-12"]).toMatchObject({ round: 1, items: [{ way: "same", off: ["u"], meter: {} }] }); expect(odd.list[0].months["2026-12"].units).toHaveLength(1);
    const now = readFee(JSON.stringify(book))!; now.list[0].months["2026-10"].memo = "지금 것"; const add = readFee(JSON.stringify(book))!; ownMonth(add.list[0], "2026-11");
    expect(mergeFee(now, add)).toEqual({ months: 1, left: 0 }); expect(now.list[0].months["2026-10"].memo).toBe("지금 것");
    const none = { list: [emptyBldg("z")], cur: "z" }; mergeFee(none, add); expect(none.list.map((x) => x.id)).toEqual(["b"]); expect(none.cur).toBe("b");
  });
});

describe("문서", () => {
  const b = { ...emptyBldg("b"), name: "한빛빌라", bank: "국민은행 123456-78-901234 김하늘(총무)" };
  const inPage = (p: Op[][]) => { for (const o of p.flat()) { if (o.t !== "text") continue; const w = measure(o.s, o.size), x = o.align === "center" ? o.x - w / 2 : o.align === "right" ? o.x - w : o.x; expect(x, o.s).toBeGreaterThan(20); expect(x + w, o.s).toBeLessThan(PAGE_W - 20); expect(o.y, o.s).toBeLessThan(PAGE_H - 10); } };
  const m = month(units(1, 2, 3, 1, 2), [item("meter", 98760, { name: "수도요금", meter: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`u${i}`, rd("100", String(110 + i))])) }), item("same", 41230, { name: "공용 전기" }), item("each", 20000, { name: "청소비", off: ["u0"] })], { due: "2026-12-31", memo: "계단에 물건을 두지 말아 주세요.", paid: ["u1"], round: 10 });
  it("전체 표에 총액 · 방법 · 세대별 금액 · 검침이 들어가고 누가 냈는지는 없어요", () => {
    const p = layoutTable(b, "2026-12", m, measure), t = texts(p).join("\n"); inPage(p); expect(p).toHaveLength(1);
    for (const s of ["한빛빌라 12월분 관리비", "98,760", "수도요금 검침", "105호", "2026년 12월 31일", "10원 단위로 올려서"]) expect(t).toContain(s);
    expect(t + chatText(b, "2026-12", m)).not.toMatch(/냈|미납|입금 확인/);
  });
  it("고지서는 한 쪽에 두 세대, 낼 금액이 표와 같아요", () => {
    const p = layoutBills(b, "2026-12", m, measure), s = feeOf(m), t = texts(p); inPage(p); expect(p).toHaveLength(3);
    for (const r of s.rows) { expect(t).toContain(r.label); expect(t).toContain(`${r.pay.toLocaleString("en-US")}원`); }
  });
  it("항목과 세대를 꽉 채워도 쪽을 넘지 않고 반쪽 안에 들어가요", () => {
    const us = Array.from({ length: MAX_UNITS }, (_, i) => ({ ...newUnit(`u${i}`, "가나다라마바사아자차카타"), people: "3" }));
    const big = month(us, Array.from({ length: MAX_FEE_ITEMS }, (_, i) => ({ ...item(i % 2 ? "meter" : "people", 9_999_999_999), id: `i${i}`, name: "가나다라마바사아자차카타파하가나다라마바", meter: Object.fromEntries(us.map((u) => [u.id, rd("12345678.123", "99345678.999")])) })), { due: "2026-12-31", memo: "가나다라마바 ".repeat(17), round: 100 });
    inPage(layoutTable(b, "2026-12", big, measure));
    const p = layoutBills({ ...b, name: "가".repeat(40), bank: "나".repeat(60) }, "2026-12", big, measure); inPage(p); expect(p).toHaveLength(30);
    for (const o of p[0]) if (o.t === "text") expect(o.y < PAGE_H / 2 - 8 || o.y > PAGE_H / 2 + 8, o.s).toBe(true);
    const seven = texts([p[0]]).filter((s) => s === "101호"); expect(seven).toHaveLength(0);
  });
  it("단톡방 글", () => {
    expect(chatText(b, "2026-12", m).split("\n")).toEqual(["[한빛빌라 12월분 관리비]", "", "수도요금 98,760원 · 계량기 사용량대로(모두 60)", "공용 전기 41,230원 · 세대 수로 똑같이(5세대)", "청소비 80,000원 · 한 세대 20,000원, 4세대", "", "101호 24,710원", "102호 46,360원", "103호 48,000원", "104호 49,650원", "105호 51,290원", "", "합계 220,010원", "세대마다 10원 단위로 올려서 고지서 합계보다 20원 많아요.", "2026년 12월 31일까지", "입금 국민은행 123456-78-901234 김하늘(총무)", "계단에 물건을 두지 말아 주세요."]);
    expect(chatText(emptyBldg("z"), "2026-01", month(units(1), [item("same", 1000)]))).toBe("[1월분 관리비]\n\nsame 1,000원 · 세대 수로 똑같이(1세대)\n\n101호 1,000원\n\n합계 1,000원");
  });
});

describe("연결", () => {
  it("안내 페이지 · 서비스 워커 · 사이트맵 · 처리방침", () => {
    expect(read("public/fee.html")).toContain('href="/#fee"'); expect(read("config/sw.js")).toContain("'/fee': './fee'"); expect(read("config/sw-plugin.ts")).toContain('"fee.html": "./fee"');
    expect(read("public/sitemap.xml")).toContain("/fee</loc>"); expect(read("index.html")).toContain('href="/fee"'); expect(read("public/privacy.html")).toContain("관리비 나누기");
  });
  it("법으로 정해진 기준처럼 쓰지 않아요", () => { for (const f of ["public/fee.html", "src/tools-fee.ts", "src/fee-lib.ts"]) expect(read(f), f).not.toMatch(/법적|위법|불법|자문|상담|안심|걱정|손쉽|한눈/); });
});
