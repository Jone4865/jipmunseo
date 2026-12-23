// 12-23 문구 점검 3차: 차용증 안내 글에 붙여 쓴 '가족간'과 법 · 세무를 단정하는 말투가 다시 들어오지 않게
import fs from "node:fs";
import { describe, it, expect } from "vitest";

describe("차용증 안내 글", () => {
  const html = fs.readFileSync("public/loan.html", "utf8");
  it("'가족 간'은 띄어 써요(검색어 목록은 제외)", () => { expect(html).not.toMatch(/가족간[ 은는이가을를의]/); });
  it("서류를 새로 써야 한다고 못 박지 않아요", () => { expect(html).not.toMatch(/다시 서명해야 해요/); });
});
