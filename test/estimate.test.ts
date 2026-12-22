// 견적서 · 거래명세서(12-22): 부가세 계산 · 한글 금액 · 쪽 나누기 · 저장한 것 읽기 · 안내 페이지
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { estFilled, lineOf, sumOf, koreanNumber, qtyText, priceText, commas, bizNoText, bizNoOk, readEst, readSaved, mergeSupplier, nextNo, wrapText, layoutEst, emptyItem, emptyBuyer, emptySupplier, PAGE_W, PAGE_H, type Est, type Item, type Op } from "../src/estimate-lib.js";
import { nextToolsFor } from "../src/lib.js";

const item = (o: Partial<Item>): Item => ({ ...emptyItem(), name: "품목", ...o });
const est = (o: Partial<Est> = {}): Est => ({ id: "a", type: "quote", no: "20261222-1", date: "2026-12-22", valid: "견적일부터 30일", subject: "", me: { ...emptySupplier(), name: "가나디자인" }, to: { ...emptyBuyer(), name: "한빛상사" }, items: [item({ price: "1000" })], vat: "add", memo: "", ...o });
const measure = (s: string, size: number) => [...s].reduce((a, c) => a + (c > "~" ? size * 0.9 : size * 0.55), 0);
const texts = (p: Op[]) => p.flatMap((o) => (o.t === "text" ? [o.s] : []));

describe("내 정보", () => {
  it("옛 문서에서 고친 칸만 옮기고 나머지는 지금 값 그대로", () => {
    const now = { ...emptySupplier(), name: "새상호", addr: "새주소", bank: "새계좌" }, old = { ...emptySupplier(), name: "옛상호", addr: "옛주소", bank: "옛계좌", biz: "서비스" };
    expect(mergeSupplier(now, old, ["biz"])).toEqual({ ...now, biz: "서비스" });
    expect(mergeSupplier(now, emptySupplier(), Object.keys(now) as (keyof typeof now)[])).toEqual(emptySupplier());
  });
});

describe("금액", () => {
  it("별도 · 포함 · 없음", () => {
    expect(lineOf(item({ qty: "3", price: "50000" }), "add")).toEqual({ supply: 150000, tax: 15000, total: 165000 });
    expect(lineOf(item({ price: "110000" }), "incl")).toEqual({ supply: 100000, tax: 10000, total: 110000 });
    expect(lineOf(item({ price: "10000" }), "incl")).toEqual({ supply: 9091, tax: 909, total: 10000 });
    expect(lineOf(item({ price: "777" }), "none")).toEqual({ supply: 777, tax: 0, total: 777 });
  });
  it("소수 수량은 원 단위로, 빈칸은 0, 할인 줄은 빼요", () => {
    expect(lineOf(item({ qty: "1.005", price: "1000" }), "none").total).toBe(1005);
    expect(lineOf(item({ qty: "2.5", price: "333" }), "none").total).toBe(833);
    expect(lineOf(item({ qty: "", price: "" }), "add")).toEqual({ supply: 0, tax: 0, total: 0 });
    expect(sumOf([item({ price: "100000" }), item({ off: true, price: "10000" })], "add")).toEqual({ supply: 90000, tax: 9000, total: 99000 });
  });
  it("큰 금액도 원 단위까지 맞고, 줄의 합이 합계예요", () => {
    expect(lineOf(item({ qty: "99999.999", price: "9999999999" }), "none").total).toBe(999999989900000);
    const items = [3, 7, 11, 19].map((n) => item({ qty: String(n), price: "3333" })), s = sumOf(items, "incl");
    expect(s.supply + s.tax).toBe(s.total); expect(s.total).toBe(40 * 3333);
  });
  it("한글 금액", () => {
    expect([0, 10, 10000, 100000, 1234567, 100000000, 100010000, 495000].map(koreanNumber)).toEqual(["영", "일십", "일만", "일십만", "일백이십삼만사천오백육십칠", "일억", "일억일만", "사십구만오천"]);
    expect(koreanNumber(-5000)).toBe("마이너스 오천");
  });
});

describe("칸에 적은 글자", () => {
  it("쉼표 · '원' · 전각 숫자 · 소수", () => {
    expect(priceText("12,000원")).toBe("12000"); expect(priceText("１２００")).toBe("1200"); expect(priceText("1500.75")).toBe("1500"); expect(priceText("원")).toBe("");
    expect(qtyText("1,200")).toBe("1200"); expect(qtyText("02.50")).toBe("2.50"); expect(qtyText(".5")).toBe("0.5"); expect(qtyText("3.")).toBe("3"); expect(qtyText("")).toBe("");
    expect(commas("1234567.5")).toBe("1,234,567.5");
  });
  it("사업자등록번호", () => {
    expect(bizNoText("1248100998")).toBe("124-81-00998"); expect(bizNoText("12481")).toBe("124-81");
    expect(bizNoOk("124-81-00998")).toBe(true); expect(bizNoOk("124-81-00997")).toBe(false); expect(bizNoOk("")).toBe(true);
  });
});

describe("쪽 배치", () => {
  it("한 쪽: 제목 · 귀하 · 한글 금액 · 세액", () => {
    const p = layoutEst(est(), measure);
    expect(p).toHaveLength(1);
    for (const s of ["견  적  서", "한빛상사 귀하", "일금 일천일백원정", "₩1,100", "세액", "20261222-1"]) expect(texts(p[0]).join("|")).toContain(s);
    expect(texts(layoutEst(est({ vat: "none" }), measure)[0])).not.toContain("세액");
  });
  it("거래명세서: 공급받는자 표와 인수자, 유효기간은 없음", () => {
    const t = texts(layoutEst(est({ type: "statement" }), measure)[0]);
    expect(t).toContain("인수자"); expect(t.filter((x) => x === "등록번호")).toHaveLength(2); expect(t).not.toContain("견적일부터 30일");
  });
  it("품목이 많으면 쪽을 넘기고 표 머리를 되풀이, 합계는 마지막 쪽에만, 쪽 밖으로 나가지 않아요", () => {
    for (const type of ["quote", "statement"] as const) for (const n of [18, 19, 20, 21, 22, 23, 24, 35, 100]) {
      const items = Array.from({ length: n }, (_, i) => item({ name: i % 7 ? `품목 ${i}` : "아주 긴 품목 이름 ".repeat(5), price: "12345", spec: i % 9 ? "" : "가로1200세로2400두께18밀리미터" }));
      const pages = layoutEst(est({ type, items, memo: "비고 줄\n".repeat(12) }), measure);
      expect(pages.filter((p) => texts(p).includes("합계"))).toHaveLength(1);
      expect(pages.flatMap(texts).filter((s) => /^\d+$/.test(s) && Number(s) === n).length).toBeGreaterThan(0);
      for (const p of pages) for (const o of p) {
        const ys = o.t === "line" ? [o.y1, o.y2] : o.t === "fill" ? [o.y, o.y + o.h] : [o.y], xs = o.t === "line" ? [o.x1, o.x2] : [o.x];
        for (const y of ys) { expect(y).toBeGreaterThan(20); expect(y).toBeLessThan(PAGE_H - 15); }
        for (const x of xs) { expect(x).toBeGreaterThan(20); expect(x).toBeLessThan(PAGE_W - 20); }
      }
    }
  });
  it("줄바꿈: 띄어쓰기 먼저, 긴 낱말은 글자에서", () => {
    const f = (s: string) => s.length;
    expect(wrapText("가나 다라마 바", 6, f)).toEqual(["가나 다라마".slice(0, 6), "바"]);
    expect(wrapText("가나다라마바사", 3, f)).toEqual(["가나다", "라마바", "사"]);
    expect(wrapText("한\n\n둘", 3, f)).toEqual(["한", "", "둘"]);
  });
});

describe("저장", () => {
  it("저장했다 읽으면 그대로, 깨진 값은 버려요", () => {
    const e = est();
    expect(readEst(JSON.parse(JSON.stringify(e)))).toEqual(e);
    expect(readSaved("{oops")).toEqual([]); expect(readSaved('[{"est":{}},null,3]')).toEqual([]);
    expect(readEst({ id: "x", items: [{ price: 5 }], vat: "?" })).toMatchObject({ type: "quote", vat: "add", items: [{ price: "", off: false }] });
  });
  it("열어 보기만 한 문서는 빈 것으로 봐요(다음에 그날 날짜로 시작)", () => {
    const blank = est({ to: emptyBuyer(), items: [emptyItem()] });
    expect(estFilled(blank)).toBe(false);
    expect(estFilled({ ...blank, to: { ...emptyBuyer(), tel: "02-000-0000" } })).toBe(true);
    expect(estFilled({ ...blank, items: [item({})] })).toBe(true);
  });
  it("문서번호는 그날의 다음 번호", () => { expect(nextNo("2026-12-22", ["20261222-1", "20261221-2"])).toBe("20261222-2"); });
  it("이어서 쓸 도구", () => { expect(nextToolsFor({ name: "견적서.pdf", type: "application/pdf" }, "estimate")).toEqual(["pdf-merge", "pdf-to-img"]); });
});

describe("안내 페이지 /estimate", () => {
  const read = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  it("대표 주소 · 구조화 데이터 · 사이트맵 · 서비스 워커", () => {
    const html = read("public/estimate.html");
    expect(html).toContain('<link rel="canonical" href="https://jipmunseo.pages.dev/estimate">');
    const ld = JSON.parse(/ld\+json">(.*?)<\/script>/.exec(html)![1]);
    expect(ld.itemListElement[1].item).toBe("https://jipmunseo.pages.dev/estimate");
    expect(html).not.toMatch(/guide-page\.js"|data-pick/);
    expect(html.match(/href="\/#estimate"/g)).toHaveLength(2);
    expect(read("public/sitemap.xml")).toContain("<loc>https://jipmunseo.pages.dev/estimate</loc>");
    expect(read("config/sw.js")).toContain("'/estimate': './estimate'");
  });
  it("처리방침에 저장하는 내용이 적혀 있어요", () => { expect(read("public/privacy.html")).toMatch(/견적서 · 거래명세서<\/b>는 [^<]*localStorage/); });
});
