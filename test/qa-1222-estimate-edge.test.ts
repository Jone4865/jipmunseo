// 2026-12-22 시험 보강: 견적서 · 거래명세서 경계 · 빈 값 · 큰 값 · 저장 데이터 깨진/빠진 칸
import { describe, it, expect } from "vitest";
import { lineOf, sumOf, koreanNumber, qtyText, priceText, commas, won, bizNoText, bizNoOk, readEst, readSaved, nextNo, wrapText, layoutEst, emptyItem, emptyBuyer, emptySupplier, dateLabel, MAX_ITEMS, type Est, type Item, type Op } from "../src/estimate-lib.js";

const item = (o: Partial<Item>): Item => ({ ...emptyItem(), name: "품목", ...o });
const est = (o: Partial<Est> = {}): Est => ({ id: "a", type: "quote", no: "20261222-1", date: "2026-12-22", valid: "", subject: "", me: { ...emptySupplier(), name: "가나디자인" }, to: { ...emptyBuyer(), name: "한빛상사" }, items: [item({ price: "1000" })], vat: "add", memo: "", ...o });
const measure = (s: string, size: number) => [...s].reduce((a, c) => a + (c > "~" ? size * 0.9 : size * 0.55), 0);
const texts = (pages: Op[][]) => pages.flatMap((p) => p.flatMap((o) => (o.t === "text" ? [o.s] : [])));

describe("금액 경계", () => {
  it("수량 0 · 단가 0 · 1원 단위 반올림(0.5 올림)", () => {
    expect(lineOf(item({ qty: "0", price: "99999" }), "add")).toEqual({ supply: 0, tax: 0, total: 0 });
    expect(lineOf(item({ qty: "1", price: "0" }), "incl")).toEqual({ supply: 0, tax: 0, total: 0 });
    expect(lineOf(item({ qty: "0.001", price: "500" }), "none").total).toBe(1); // 0.5 → 1
    expect(lineOf(item({ qty: "0.001", price: "499" }), "none").total).toBe(0);
  });
  it("별도 세액은 반올림(5원 경계), 포함은 공급가 + 세액이 늘 총액", () => {
    expect(lineOf(item({ price: "15" }), "add").tax).toBe(2); // 1.5 → 2
    expect(lineOf(item({ price: "14" }), "add").tax).toBe(1);
    for (const p of [1, 2, 3, 10, 11, 99, 100, 1001, 123457, 9999999999]) {
      const l = lineOf(item({ price: String(p) }), "incl");
      expect(l.supply + l.tax).toBe(l.total);
      expect(l.total).toBe(p);
    }
  });
  it("할인 줄: 부호만 바뀌고, 할인이 더 크면 합계가 음수가 돼도 계산이 이어져요(-0 이 나오지 않아요)", () => {
    const l = lineOf(item({ off: true, price: "0" }), "add");
    expect(Object.is(l.supply, -0) || Object.is(l.tax, -0) || Object.is(l.total, -0)).toBe(false);
    const s = sumOf([item({ price: "1000" }), item({ off: true, price: "5000" })], "add");
    expect(s).toEqual({ supply: -4000, tax: -400, total: -4400 });
    expect(won(s.total)).toBe("-4,400");
    expect(koreanNumber(s.total)).toBe("마이너스 사천사백");
  });
  it("품목 100개 · 아주 큰 값을 더해도 숫자가 깨지지 않아요(NaN · Infinity 없음)", () => {
    const items = Array.from({ length: MAX_ITEMS }, () => item({ qty: "99999999", price: "9999999999" }));
    const s = sumOf(items, "add");
    expect(Number.isFinite(s.total)).toBe(true);
    expect(s.total).toBeGreaterThan(0);
    expect(() => koreanNumber(s.total)).not.toThrow();
  });
  it("한글 금액: 만 단위 건너뛴 자리 · 억 · 조 · 천 단위 경계", () => {
    expect(koreanNumber(1)).toBe("일");
    expect(koreanNumber(9999)).toBe("구천구백구십구");
    expect(koreanNumber(10001)).toBe("일만일");
    expect(koreanNumber(100000000)).toBe("일억");
    expect(koreanNumber(1000000000000)).toBe("일조");
    expect(koreanNumber(1000000100000000)).toBe("일천조일억");
    expect(koreanNumber(10000000000000000)).toBe("일경");
  });
  it("한글 금액: 경 단위를 넘는 큰 값도 글자 'undefined' 가 나오지 않아요", () => {
    for (const n of [1e17, 1e18, 123456789012345678, 1e20]) {
      const k = koreanNumber(n);
      expect(k, String(n)).not.toMatch(/undefined|NaN/);
    }
  });
});

describe("칸에 적은 글자 경계", () => {
  it("수량: 자릿수 자르기 · 점이 둘 · 부호 · 문자", () => {
    expect(qtyText("123456789")).toBe("12345678");
    expect(qtyText("1.23456")).toBe("1.234");
    expect(qtyText("1.2.3")).toBe("1.2");
    expect(qtyText("-5")).toBe("5");
    expect(qtyText("abc")).toBe("");
    expect(qtyText(".")).toBe("");
    expect(qtyText("0000")).toBe("0");
    expect(qtyText("００１．５")).toBe("1.5");
  });
  it("단가: 10자리 · 음수 · 소수 앞 점 · 0 이 앞에 붙은 값", () => {
    expect(priceText("12345678901234")).toBe("1234567890");
    expect(priceText("-100")).toBe("100");
    expect(priceText(".5")).toBe("");
    expect(priceText("000123")).toBe("123");
    expect(priceText("0")).toBe("0");
    expect(priceText("0000")).toBe("0");
  });
  it("commas · won: 0 · 음수 · 소수 · 한 자리", () => {
    expect(commas(0)).toBe("0");
    expect(commas("999")).toBe("999");
    expect(commas("1000")).toBe("1,000");
    expect(won(0)).toBe("0");
    expect(won(-1234567)).toBe("-1,234,567");
  });
  it("사업자등록번호: 자리가 넘치거나 모자라거나 글자가 섞인 값", () => {
    expect(bizNoText("12481009981234")).toBe("124-81-00998");
    expect(bizNoText("abc")).toBe("");
    expect(bizNoText("1")).toBe("1");
    expect(bizNoOk("124810099")).toBe(false);
    expect(bizNoOk("12481009981")).toBe(false);
    expect(bizNoOk("   ")).toBe(true);
    expect(bizNoOk("124 81 00998")).toBe(true);
  });
  it("날짜 글: 모양이 틀리면 빈 글, 한 자리 달은 숫자로", () => {
    expect(dateLabel("")).toBe("");
    expect(dateLabel("2026-1-5")).toBe("");
    expect(dateLabel("2026-01-05")).toBe("2026년 1월 5일");
  });
});

describe("저장한 것 읽기 — 깨진 · 빠진 칸", () => {
  it("문서가 아닌 값은 모두 null(번호 없음 · 빈 번호 · 품목이 배열이 아님)", () => {
    for (const bad of [null, undefined, 0, "x", [], {}, { id: "", items: [] }, { id: 5, items: [] }, { id: "a" }, { id: "a", items: "x" }, { id: "a", items: {} }]) expect(readEst(bad), JSON.stringify(bad)).toBeNull();
  });
  it("품목이 비어 있으면 빈 줄 하나, 100개를 넘으면 100개만, 품목 안의 깨진 값은 빈 값", () => {
    expect(readEst({ id: "a", items: [] })!.items).toHaveLength(1);
    expect(readEst({ id: "a", items: Array.from({ length: 5000 }, () => ({ name: "x" })) })!.items).toHaveLength(MAX_ITEMS);
    const e = readEst({ id: "a", items: [null, 5, "x", [], { name: 3, price: {}, qty: [], off: "true" }] })!;
    expect(e.items).toHaveLength(5);
    expect(e.items.every((i) => i.name === "" && i.price === "" && i.off === false)).toBe(true);
  });
  it("글이 너무 긴 칸은 한도에서 잘라요(품목 이름 100 · 규격 50 · 메모 1000 · 건명 80)", () => {
    const long = "가".repeat(5000);
    const e = readEst({ id: "a", items: [{ name: long, spec: long, note: long }], memo: long, subject: long, no: long, valid: long, to: { name: long }, me: { name: long } })!;
    expect(e.items[0].name).toHaveLength(100);
    expect(e.items[0].spec).toHaveLength(50);
    expect(e.items[0].note).toHaveLength(50);
    expect(e.memo).toHaveLength(1000);
    expect(e.subject).toHaveLength(80);
    expect(e.no).toHaveLength(40);
    expect(e.to.name).toHaveLength(200);
    expect(e.me.name).toHaveLength(200);
  });
  it("내용(수량 · 단가)이 숫자 형식이 아니면 정리해서 읽어요", () => {
    const e = readEst({ id: "a", items: [{ qty: "1,5abc", price: "￥12,000원" }] })!;
    expect(e.items[0].qty).toBe("15");
    expect(e.items[0].price).toBe("12000");
  });
  it("종류 · 부가세 · 날짜의 모르는 값은 기본값(견적서 · 별도 · 날짜 없음)", () => {
    const e = readEst({ id: "a", items: [], type: "invoice", vat: 5, date: "오늘" })!;
    expect(e).toMatchObject({ type: "quote", vat: "add", date: "" });
    expect(readEst({ id: "a", items: [], type: "statement", vat: "none", date: "2026-12-22" })).toMatchObject({ type: "statement", vat: "none", date: "2026-12-22" });
  });
  it("공급자 · 받는이 칸이 없거나 문자열 · 배열이어도 빈 칸으로 열려요", () => {
    for (const me of [undefined, null, "x", [], 5]) {
      const e = readEst({ id: "a", items: [], me, to: me })!;
      expect(e.me.name).toBe("");
      expect(e.to.person).toBe("");
    }
  });
  it("읽기 → 다시 저장 → 읽기가 같아요(멱등)", () => {
    const once = readEst({ id: "a", items: [{ name: "x", qty: "01.50", price: "1,000" }], type: "statement", vat: "incl" })!;
    expect(readEst(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
  it("readSaved: null · 빈 글 · 배열 아님 · at 이 이상한 값도 오류 없이", () => {
    expect(readSaved(null)).toEqual([]);
    expect(readSaved("")).toEqual([]);
    expect(readSaved("null")).toEqual([]);
    expect(readSaved("{}")).toEqual([]);
    expect(readSaved('"x"')).toEqual([]);
    const r = readSaved(JSON.stringify([{ est: { id: "a", items: [] }, at: "abc" }, { est: { id: "b", items: [] } }]));
    expect(r.map((x) => x.at)).toEqual([0, 0]);
  });
  it("저장한 문서 2000개도 빨리 읽어요", () => {
    const arr = Array.from({ length: 2000 }, (_, i) => ({ est: { id: "d" + i, items: [{ name: "x", qty: "1", price: "1000" }] }, at: i }));
    const t0 = Date.now();
    expect(readSaved(JSON.stringify(arr))).toHaveLength(2000);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe("문서번호 경계", () => {
  it("빈 목록 · 다른 날만 있는 목록은 -1, 1 번이 빠진 목록은 1 번부터 채워요", () => {
    expect(nextNo("2026-12-22", [])).toBe("20261222-1");
    expect(nextNo("2026-12-22", ["20261221-1"])).toBe("20261222-1");
    expect(nextNo("2026-12-22", ["20261222-2", "20261222-3"])).toBe("20261222-1");
  });
  it("같은 날 1000개를 저장했어도 다음 번호가 나와요", () => {
    const used = Array.from({ length: 1000 }, (_, i) => `20261222-${i + 1}`);
    expect(nextNo("2026-12-22", used)).toBe("20261222-1001");
  });
});

describe("쪽 배치 경계", () => {
  it("아무것도 안 적은 문서도 한 쪽이 나오고 'NaN' · 'undefined' 글이 없어요", () => {
    const pages = layoutEst(est({ to: emptyBuyer(), items: [emptyItem()], no: "", date: "" }), measure);
    expect(pages).toHaveLength(1);
    const all = texts(pages).join("|");
    expect(all).not.toMatch(/NaN|undefined|null/);
    expect(all).toContain("견  적  서");
  });
  it("공백 없는 아주 긴 낱말 · 줄바꿈이 많은 메모도 쪽 안에서 끝나요(멈추지 않아요)", () => {
    const t0 = Date.now();
    const pages = layoutEst(est({ items: [item({ name: "가".repeat(3000), spec: "나".repeat(500), note: "다".repeat(500), price: "1" })], memo: "라".repeat(8000) + "\n".repeat(300) }), measure);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(pages.length).toBeGreaterThanOrEqual(1);
    expect(texts(pages).join("")).not.toMatch(/NaN/);
  });
  it("글 폭 재기가 0 이거나 아주 커도 끝나요", () => {
    expect(layoutEst(est(), () => 0)).toHaveLength(1);
    expect(layoutEst(est(), (s) => s.length * 1000).length).toBeGreaterThanOrEqual(1);
  });
  it("할인 줄만 있는 문서 · 합계가 음수인 문서도 그려져요", () => {
    const pages = layoutEst(est({ items: [item({ price: "1000" }), item({ off: true, name: "할인", price: "5000" })] }), measure);
    expect(texts(pages).join("|")).toContain("마이너스");
  });
  it("모든 쪽 아래에 '쪽/전체' 가 있고, 한 쪽짜리에는 없어요", () => {
    expect(texts(layoutEst(est(), measure)).some((s) => / \/ /.test(s))).toBe(false);
    const many = layoutEst(est({ items: Array.from({ length: 60 }, (_, i) => item({ name: "품목" + i, price: "10" })) }), measure);
    expect(many.length).toBeGreaterThan(1);
    many.forEach((p, i) => expect(texts([p])).toContain(`${i + 1} / ${many.length}`));
  });
  it("줄바꿈: 폭이 한 글자보다 좁아도 끝나고 글자를 잃지 않아요", () => {
    const out = wrapText("가나다라", 0, (s) => s.length);
    expect(out.join("")).toBe("가나다라");
    expect(wrapText("", 5, (s) => s.length)).toEqual([""]);
  });
});
