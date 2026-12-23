// 빈틈 찾기 12-23: 암호를 아는 PDF 를 'PDF → 이미지'에서 열어요
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { printAllowed, PDF_NO_PRINT, PDF_PRINT } from "../src/lib.js";
const read = (f: string) => readFileSync(new URL("../" + f, import.meta.url), "utf8");

describe("암호 걸린 PDF", () => {
  it("인쇄가 허용된 것만 이미지로 바꿔요", () => {
    expect(printAllowed(null)).toBe(true);
    expect(printAllowed([PDF_PRINT, 16])).toBe(true);
    expect(printAllowed([16, 2048])).toBe(false);
    expect(printAllowed([])).toBe(false);
    expect(PDF_NO_PRINT).toMatch(/인쇄가 막힌/);
  });
  it("암호를 받는 곳은 PDF → 이미지뿐이고, 받은 암호는 저장하지 않아요", () => {
    const s = read("src/tools-pdfimg.ts");
    expect(s).toMatch(/openPdfjs\(await file\.arrayBuffer\(\), password\)/);
    expect(s).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    for (const f of ["src/tools-pdf.ts", "src/tools-mask.ts"]) expect(read(f)).not.toMatch(/PdfPasswordError/);
  });
});
