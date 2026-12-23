import { expect, it } from "vitest";
import fs from "node:fs";

const read = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// 서비스 워커는 /vendor/ 를 "이름이 곧 버전"이라 보고 한 번 저장하면 다시 묻지 않아요. 폴더 이름에 버전이 없으면 PDF.js 를 올려도 옛 방문자가 옛 것에 묶여요.
it("PDF.js 폴더 이름에 버전이 있고, 코드 · 라이선스 글이 그 이름을 써요", () => {
  expect(fs.existsSync(new URL("../public/vendor/pdfjs-4.10.38/pdf.min.mjs", import.meta.url))).toBe(true);
  expect(fs.existsSync(new URL("../public/vendor/pdfjs", import.meta.url)), "버전 없는 옛 폴더가 남았어요").toBe(false);
  for (const f of ["src/ui.ts", "src/vendor.ts", "public/third-party-licenses.txt"]) {
    expect(/\/vendor\/pdfjs\//.test(read(f)), `${f} 에 버전 없는 PDF.js 주소가 남았어요`).toBe(false);
  }
  expect(read("src/ui.ts")).toContain("/vendor/pdfjs-4.10.38/pdf.worker.min.mjs");
  expect(read("public/third-party-licenses.txt")).toMatch(/pdfjs-dist\) 4\.10\.38/);
});

it("새 서비스 워커는 버전 없던 옛 PDF.js 저장본만 비워요", () => {
  const sw = read("config/sw.js");
  expect(sw).toContain("startsWith('/vendor/pdfjs/')");
  expect(sw).toContain("await v.delete(req)");
});
