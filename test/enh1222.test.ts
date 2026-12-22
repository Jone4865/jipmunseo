// 고도화 12-22: PDF → 이미지(쪽마다 JPG)
import { describe, it, expect } from "vitest";
import { pageImageNames, toolsForFiles, nextToolsFor } from "../src/lib.js";
import { TOOL_INFO } from "../src/tool-list.js";
import { ART } from "../src/art.js";

describe("PDF → 이미지", () => {
  it("쪽 번호 자릿수를 맞춘 이름, 한 쪽짜리는 번호 없이", () => {
    expect(pageImageNames("재직증명서.pdf", [0], 1)).toEqual(["재직증명서-이미지.jpg"]);
    expect(pageImageNames("a.pdf", [0, 9], 12)).toEqual(["a-01쪽.jpg", "a-10쪽.jpg"]);
  });
  it("PDF 하나를 놓으면 고를 수 있고, 여러 개면 합치기만", () => {
    expect(toolsForFiles([{ name: "a.pdf" }])).toContain("pdf-to-img");
    expect(toolsForFiles([{ name: "a.pdf" }, { name: "b.pdf" }])).toEqual(["pdf-merge"]);
  });
  it("결과 JPG 는 압축·가리기로 이어지고 다시 PDF 로는 권하지 않아요", () => {
    expect(nextToolsFor({ name: "a-1쪽.jpg", type: "image/jpeg" }, "pdf-to-img")).toEqual(["img-compress", "id-mask"]);
    expect(nextToolsFor({ name: "a.jpg", type: "image/jpeg" }, "id-mask")).toEqual(["img-compress", "img-to-pdf"]);
  });
  it("모든 도구에 그림이 있어요", () => { for (const t of TOOL_INFO) expect(ART[t.id], t.id).toBeTruthy(); });
});
