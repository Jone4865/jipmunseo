// 길 찾기(2026-12-23): 도구 15개를 네 묶음으로, 도구 찾기, 한글 주소, 같이 쓰는 도구, 안내 페이지에서 다른 도구로
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { TOOL_INFO, TOOL_GROUPS, TOOL_FIND, toolsIn, findTools, toolForHash, toolGridHtml, arrowedHtml } from "../src/tool-list.js";

const read = (f: string) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const ids = TOOL_INFO.map((t) => t.id);
const top = (q: string) => findTools(q)[0]?.id;

describe("묶음", () => {
  it("모든 도구가 한 묶음에만 있고, 첫 화면 목록에 한 번씩 나와요", () => {
    expect(Object.keys(TOOL_FIND).sort()).toEqual([...ids].sort());
    expect(TOOL_GROUPS.flatMap((g) => toolsIn(g.id).map((t) => t.id)).sort()).toEqual([...ids].sort());
    const html = toolGridHtml();
    for (const id of ids) expect(html.split(`href="#${id}"`), id).toHaveLength(2);
    for (const g of TOOL_GROUPS) { expect(toolsIn(g.id).length).toBeGreaterThan(1); expect(html).toContain(`<section class="tool-group" id="${g.id}"`); expect(ids).not.toContain(g.id); }
  });
  it("첫 화면과 안내 페이지의 묶음 링크 이름이 목록과 같아요", () => {
    const home = read("index.html");
    for (const g of TOOL_GROUPS) expect(home.split(`<a href="#${g.id}">${g.title}</a>`), g.id).toHaveLength(3); // 위쪽 메뉴와 작업대
  });
  it("같이 쓰는 도구는 있는 도구이고 자기 자신이 아니에요", () => {
    for (const id of ids) {
      const n = TOOL_FIND[id].next;
      expect(n.length, id).toBeGreaterThanOrEqual(2); expect(new Set(n).size, id).toBe(n.length); expect(n, id).not.toContain(id);
      for (const x of n) expect(ids, id).toContain(x);
    }
  });
});

describe("도구 찾기", () => {
  it.each([
    ["주휴수당", "wage"], ["월급", "wage"], ["알바 월급", "wage"], ["누끼", "bg-remove"], ["배경 지우기", "bg-remove"], ["견적서", "estimate"], ["견적서를 쓰고 싶어요", "estimate"],
    ["근로계약서", "labor"], ["임금명세서", "labor"], ["수도세", "fee"], ["관리비", "fee"], ["차용증", "loan"], ["가족간 차용증", "loan"], ["빌려준 돈", "loan"], ["상환 스케줄", "loan"], ["금전소비대차계약서", "loan"], ["계약서", "labor"], ["신분증", "id-mask"], ["주민번호 가리기", "id-mask"], ["워터마크", "id-mask"],
    ["hwp", "hwp-view"], ["HWP를 PDF로", "hwp-view"], ["한글파일", "hwp-view"], ["한글 파일", "hwp-view"], ["워드", "hwp-view"], ["pdf 합치기", "pdf-merge"], ["PDF합치기", "pdf-merge"],
    ["pdf 압축", "pdf-compress"], ["pdf 용량 줄이는 법", "pdf-compress"], ["사진 용량", "img-compress"], ["사진 압축", "img-compress"], ["사진 pdf", "img-to-pdf"], ["위치", "exif-clean"], ["회전", "pdf-organize"], ["나누기", "pdf-split"],
  ])("'%s' → %s", (q, id) => { expect(top(q)).toBe(id); });
  it("자모가 풀린 글도 같고, 빈칸이나 없는 말은 빈 목록이에요", () => {
    expect(top("견적서".normalize("NFD"))).toBe("estimate");
    for (const q of ["", "  ", "·", "이력서", "zzz"]) expect(findTools(q), q).toEqual([]);
  });
  it("칸은 처음부터 HTML 에 있고, 적은 말은 저장하지 않아요", () => {
    expect(read("index.html")).toMatch(/<form class="find" id="find" role="search">\s*<label for="find-q">/);
    const app = read("src/app.ts"), fn = app.slice(app.indexOf("const findQ"), app.indexOf("/* 최근에 연 도구(3개)"));
    expect(fn).not.toMatch(/writePref|localStorage|fetch\(/);
    expect(fn).toMatch(/if \(e\.isComposing \|\| e\.keyCode === 229\) return;/);
  });
});

describe("주소", () => {
  it("한글로 적은 주소는 도구로, 모르는 주소와 깨진 주소는 첫 화면으로", () => {
    expect(toolForHash("견적")).toBe("estimate");
    expect(toolForHash(encodeURIComponent("근로계약서"))).toBe("labor");
    expect(toolForHash("월급계산")).toBe("wage");
    expect(toolForHash("관리비")).toBe("fee");
    for (const x of ["", "%E0%A4%A", "이력서", "tools", "drop-offer"]) expect(toolForHash(x), x).toBeNull();
  });
  it("예전 주소는 그대로예요", () => {
    expect([...ids].sort()).toEqual(["bg-remove", "estimate", "exif-clean", "fee", "hwp-view", "id-mask", "img-compress", "img-to-pdf", "labor", "loan", "pdf-compress", "pdf-merge", "pdf-organize", "pdf-split", "pdf-to-img", "wage"]);
    expect(read("src/app.ts")).toMatch(/history\.replaceState\(history\.state, "", `#\$\{id\}`\)/);
  });
});

describe("안내 페이지", () => {
  const G: Record<string, string> = { hwp: "hwp-view", "pdf-merge": "pdf-merge", "pdf-compress": "pdf-compress", estimate: "estimate", labor: "labor", wage: "wage", fee: "fee", loan: "loan" };
  it.each(Object.entries(G))("/%s: 모든 도구 · 묶음 · 같이 쓰는 도구 · 다른 안내", (page, tool) => {
    const html = read(`public/${page}.html`);
    expect(html).toContain('<a class="all" href="/#tools">모든 도구</a>');
    expect(html).toContain('href="/#tools">다른 도구 보기</a>');
    for (const g of TOOL_GROUPS) expect(html).toContain(`<a href="/#${g.id}">${g.title}</a>`);
    const rel = html.slice(html.indexOf('<section class="related-wrap"'));
    for (const n of TOOL_FIND[tool].next) { const t = TOOL_INFO.find((x) => x.id === n)!; expect(rel).toContain(`<a href="/#${n}"><b>${arrowedHtml(t.title)}</b><span>${t.desc}</span></a>`); }
    for (const p of Object.keys(G)) if (p !== page) expect(rel).toContain(`href="/${p}"`);
    expect(read("index.html")).toContain(`href="/${page}"`);
  });
});
