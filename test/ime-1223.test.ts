// 한글 조합 중 Enter 12-23: 크롬은 조합 중 keydown 의 isComposing 이 true, 사파리는 조합이 끝난 뒤 keyCode 229 로 보내요.
// isComposing 만 보면 사파리에서 글자를 끝내는 Enter 가 그대로 동작(다음 칸으로 넘어가거나 추가)해요.
import fs from "node:fs";
import { describe, it, expect } from "vitest";

const files = ["src/app.ts", "src/tools-estimate.ts", "src/tools-fee.ts", "src/tools-loan.ts", "src/tools-pdfimg.ts"];
const lines = files.flatMap((f) => fs.readFileSync(f, "utf8").split("\n").map((l, i) => ({ f, i: i + 1, l })));

describe("Enter 처리기는 한글 조합을 걸러요", () => {
  it("isComposing 을 보는 줄은 keyCode 229 도 같이 봐요", () => {
    const bad = lines.filter(({ l }) => /isComposing/.test(l) && !/229/.test(l) && !/^\s*(\/\/|\*)/.test(l));
    expect(bad.map((x) => `${x.f}:${x.i}`)).toEqual([]);
  });
});
