// 극단 입력 QA(2026-12-22): 만드는 도중 바꾸기 · 잠긴 PDF · 메모리 부족 · 긴 이름 · 큰 금액 · 200줄 · 긴 특약
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { safeName, plainError, PDF_LOCKED } from "../src/lib.js";
import { layoutEst, tooLong, ellipsis, won, lineOf, readEst, emptyItem, emptyBuyer, emptySupplier, MAX_ITEMS, PAGE_W, PAGE_H, type Est, type Item, type Op, type VatMode } from "../src/estimate-lib.js";
import { layoutContract, layoutPay, readLabor, type Labor } from "../src/labor-lib.js";

const read = (f: string) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
// 한글 1em · 숫자 0.56em 로 어림(실제 글꼴과 비슷하게)
const measure = (s: string, size: number) => [...s].reduce((a, c) => a + (/[가-힣]/.test(c) ? 0.92 : /[,.\s]/.test(c) ? 0.28 : 0.58), 0) * size;
const texts = (pages: Op[][]) => pages.flatMap((p) => p.flatMap((o) => (o.t === "text" ? [o] : [])));
const inside = (pages: Op[][]) => {
  for (const o of texts(pages)) {
    const w = measure(o.s, o.size), x = o.align === "right" ? o.x - w : o.align === "center" ? o.x - w / 2 : o.x;
    expect(x, o.s).toBeGreaterThan(0); expect(x + w, o.s).toBeLessThan(PAGE_W);
    expect(o.y, o.s).toBeGreaterThan(0); expect(o.y, o.s).toBeLessThan(PAGE_H);
  }
};
const HALF = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const est = (o: Partial<Est>): Est => ({ id: "a", type: "quote", no: "20261222-1", date: "2026-12-22", valid: "", subject: "", me: emptySupplier(), to: emptyBuyer(), items: [emptyItem()], vat: "add", memo: "", ...o });
const item = (o: Partial<Item>): Item => ({ ...emptyItem(), name: "간판", price: "1000", ...o });

describe("만드는 도중 파일·설정을 바꾸면 그 일은 버려요", () => {
  it("PDF·사진·가리기 도구는 모두 makeJob 을 쓰고, 끝난 뒤에는 live() 를 봐요", () => {
    for (const [f, n] of [["src/tools-pdf.ts", 4], ["src/tools-img.ts", 3], ["src/tools-mask.ts", 1]] as const) {
      const s = read(f);
      expect(s.match(/makeJob\(prog\)/g), f).toHaveLength(n);
      expect(s.match(/live = job\.start\(\)/g), f).toHaveLength(n);
      expect(s.match(/catch \(e\) \{ if \(live\(\)\) err\.show\(errMsg\(e\)\); \}/g), f).toHaveLength(n);
      expect(s.match(/finally \{ if \(live\(\)\) \{ job\.end\(\);/g), f).toHaveLength(n);
      expect(s, f).not.toMatch(/const prog = progress\(\);/); // 취소 단추 없는 막대가 없어요
    }
  });
  it("용량 줄이기는 누를 때의 파일 이름으로 저장해요(예전에는 새로 연 파일 이름이 붙었어요)", () => {
    const s = read("src/tools-pdf.ts"), c = s.slice(s.indexOf("export function mountPdfCompress"));
    expect(c).toMatch(/const \{ file, pages \} = C\(\), before = file\.size, live = job\.start\(\);/);
    expect(c).toMatch(/outName\(file\.name, "줄임", "pdf"\)/);
  });
  it("취소는 워커를 버리고 기다리던 요청을 모두 끝내요", () => {
    const s = read("src/ui.ts");
    expect(s).toMatch(/export function stopPdf\(\): void \{[\s\S]*?terminate\(\); pdfWorker = null;[\s\S]*?pending\.clear\(\);[\s\S]*?p\.reject\(/);
    expect(s).toMatch(/n\+\+; busy = false; prog\.hide\(\); stopPdf\(\);/);
  });
});

describe("못 여는 파일·모자란 메모리", () => {
  it("편집만 잠긴 PDF 는 넣자마자 알려요", () => {
    expect(read("src/tools-pdf.ts")).toMatch(/if \(await doc\.getPermissions\(\)\) \{ doc\.destroy\?\.\(\); throw new Error\(PDF_LOCKED\); \}/);
    expect(PDF_LOCKED).toMatch(/편집이 잠긴/);
  });
  it("브라우저의 영어 오류를 그대로 보여 주지 않고, 우리 안내는 그대로 둬요", () => {
    expect(plainError(new RangeError("Array buffer allocation failed"))).toMatch(/메모리가 부족/);
    expect(plainError(new Error("Array buffer allocation failed"))).toMatch(/메모리가 부족/);
    expect(plainError(Object.assign(new Error("The requested file could not be read, typically due to permission problems"), { name: "NotReadableError" }))).toMatch(/파일을 읽지 못했어요/);
    for (const e of [new TypeError("Cannot read properties of null (reading 'file')"), null, undefined, "", "boom"]) expect(plainError(e)).toMatch(/처리하지 못했어요/);
    expect(plainError(new Error("쪽 범위를 적어 주세요"))).toBe("쪽 범위를 적어 주세요");
  });
  it("안내가 화면 밖이면 보이는 곳으로 옮겨요", () => {
    expect(read("src/ui.ts")).toMatch(/if \(!r\.height \|\| \(r\.bottom >= 0 && r\.top <= innerHeight\)\) return;\n\s+el\.scrollIntoView\(\{ block: "center" \}\);/);
  });
  it("한 쪽씩 나누기는 결과 크기의 한도를 넘기 전에 멈춰요", () => {
    expect(read("src/pdf-worker.ts")).toMatch(/if \(total > max\) throw new Error\(/);
    expect(read("src/tools-pdf.ts")).toMatch(/max: SPLIT_MAX\(\)/);
  });
});

describe("파일 이름", () => {
  it("맥에서 온 풀어쓴 한글을 모아 써요", () => { expect(safeName("스캔 뷁.pdf".normalize("NFD"))).toBe("스캔 뷁.pdf"); });
  it("긴 이모지 이름을 반으로 자르지 않아요", () => {
    const s = safeName("a" + "😀".repeat(200));
    expect([...s]).toHaveLength(120); expect(s).not.toMatch(HALF);
  });
});

describe("견적서", () => {
  it("자릿수가 넘는 숫자를 가려내요(예전에는 1e15 원이 말없이 10억이 됐어요)", () => {
    expect(tooLong("1000000000000000", "price")).toBe(true); expect(tooLong("1,000,000,000,000", "price")).toBe(true);
    expect(tooLong("9,999,999,999원", "price")).toBe(false); expect(tooLong("0000000000012", "price")).toBe(false);
    expect(tooLong("99999999.999", "qty")).toBe(false); expect(tooLong("123456789", "qty")).toBe(true);
    for (const f of ["src/tools-estimate.ts", "src/tools-labor.ts"]) expect(read(f), f).toMatch(/if \([^\n]*tooLong\(/);
  });
  it("금액·수량 칸은 줄임표로 잘리지 않아요", () => {
    for (const vat of ["add", "incl", "none"] as VatMode[]) {
      const it0 = item({ qty: "99999999.999", price: "9999999999" }), pages = layoutEst(est({ vat, items: [it0, item({ qty: "1234567.5", price: "123456789" })] }), measure), all = texts(pages).map((o) => o.s);
      expect(all).toContain(won(lineOf(it0, vat).supply)); expect(all).toContain("99,999,999.999"); expect(all).toContain("1,234,567.5");
      expect(all.filter((s) => s.includes("…"))).toEqual([]);
      inside(pages);
    }
  });
  it(`품목 ${MAX_ITEMS}줄이 모두 쪽 안에 나와요`, () => {
    expect(MAX_ITEMS).toBe(200);
    const items = Array.from({ length: 200 }, (_, i) => item({ name: `품목${i + 1}` }));
    expect(readEst(JSON.parse(JSON.stringify(est({ items }))))!.items).toHaveLength(200);
    for (const type of ["quote", "statement"] as const) {
      const pages = layoutEst(est({ type, items }), measure), all = new Set(texts(pages).map((o) => o.s));
      for (let i = 1; i <= 200; i++) expect(all.has(`품목${i}`)).toBe(true);
      inside(pages);
    }
  });
  it("60자 상호와 100자 주소, 이모지 상호도 칸 안에서 끝나요", () => {
    const name = "주식회사".repeat(15), me = { ...emptySupplier(), name, addr: "서울특별시 강남구 ".repeat(10) }, to = { ...emptyBuyer(), name: "😀".repeat(60) };
    for (const type of ["quote", "statement"] as const) {
      const pages = layoutEst(est({ type, me, to }), measure);
      inside(pages);
      for (const o of texts(pages)) expect(o.s).not.toMatch(HALF);
    }
    expect(ellipsis("😀😀😀", (t) => t.length <= 4)).toBe("😀…");
  });
});

describe("근로계약서·임금명세서", () => {
  const doc = (o: Record<string, unknown>): Labor => readLabor({ id: "a", type: "contract", wage: "10320", five: true, month: "2026-12", sched: Array.from({ length: 7 }, (_, i) => ({ on: i > 0 && i < 6, s: "09:00", e: "18:00", b: "60" })), w: { name: "김하나" }, me: { name: "한빛" }, ...o }) as Labor;
  it("'그 밖의 사항'이 아주 길어도 모든 줄이 쪽 안에 나와요(예전에는 55줄쯤부터 PDF 에서 사라졌어요)", () => {
    const n = 300, pages = layoutContract({ ...doc({}), memo: Array.from({ length: n }, (_, i) => `특약${i + 1}`).join("\n") }, measure), all = texts(pages).map((o) => o.s);
    for (let i = 1; i <= n; i++) expect(all.filter((s) => s === `특약${i}`)).toHaveLength(1);
    expect(all.some((s) => s.startsWith("이 계약서에 적지 않은 것은"))).toBe(true);
    expect(pages.length).toBeGreaterThan(5);
    inside(pages);
  });
  it("짧은 특약이면 그대로 두 쪽 안이에요", () => { expect(layoutContract({ ...doc({}), memo: "특약1\n특약2" }, measure).length).toBeLessThanOrEqual(2); });
  it("긴 이름이면 둘째 쪽 머리 제목도 폭 안에서 끝나요", () => {
    const d = doc({ type: "pay", memo: "메모\n".repeat(80), w: { name: "가나다라마바사아자차".repeat(6) }, extras: Array.from({ length: 10 }, (_, i) => ({ name: `수당${i}`, amt: "10000", free: false })) });
    for (let i = 1; i <= 31; i++) d.days[`2026-12-${String(i).padStart(2, "0")}`] = { k: "work", s: "09:00", e: "18:00", b: "60" };
    const pages = layoutPay(d, measure);
    expect(pages.length).toBeGreaterThan(1); inside(pages);
  });
});
