// 인터랙션 개편(2026-12-31): 끌어서 순서 바꾸기 · 묶음 키 · 좁은 화면 미리보기
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { slotsAfter, nearestSlot, type Slot } from "../src/ui.js";
import { TOOL_GROUPS } from "../src/tool-list.js";
const read = (f: string) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

describe("끌어서 순서 바꾸기", () => {
  const list: Slot[] = [{ x: 0, y: 0, w: 300, h: 60 }, { x: 0, y: 68, w: 300, h: 100 }, { x: 0, y: 176, w: 300, h: 60 }];
  it("높이가 다른 줄도 틈을 지키며 쌓여요", () => {
    expect(slotsAfter(list, [1, 0, 2]).map((s) => s.y)).toEqual([0, 108, 176]);
    expect(slotsAfter(list, [1, 2, 0]).map((s) => s.y)).toEqual([0, 108, 176]);
  });
  it("썸네일은 칸 자리를 그대로 써요", () => {
    const grid: Slot[] = [{ x: 0, y: 0, w: 100, h: 150 }, { x: 110, y: 0, w: 100, h: 150 }, { x: 0, y: 160, w: 100, h: 150 }];
    expect(slotsAfter(grid, [2, 0, 1])).toEqual(grid);
    expect(nearestSlot(grid, 160, 80)).toBe(1);
    expect(nearestSlot(grid, 20, 400)).toBe(2);
  });
});

it("묶음마다 화면에 하나만 보이는 규칙이 있고, 처음 묶음이 HTML 에 정해져 있어요", () => {
  const css = read("public/css/style.css");
  for (const g of TOOL_GROUPS) expect(css).toContain(`.bench-wrap[data-g="${g.id}"] .tool-group:not(#${g.id})`);
  expect(read("index.html")).toContain('data-g="g-pdf"');
});

it("적는 도구 다섯은 모두 아래 줄에 미리보기 단추가 있어요", () => {
  for (const f of ["estimate", "labor", "wage", "fee", "loan"]) expect(read(`src/tools-${f}.ts`), f).toContain("previewButton(preview)");
});
