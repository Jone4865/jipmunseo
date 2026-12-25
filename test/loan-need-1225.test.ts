import { describe, expect, it } from "vitest";
import { needLabel } from "../src/loan-lib";

describe("차용증 '만들기' 단추 글", () => {
  it("가장 먼저 고칠 칸을 짧게 말해요", () => {
    expect(needLabel("빌린 금액을 적어 주세요.")).toBe("금액을 적어 주세요");
    expect(needLabel("돈을 건넨 날을 적어 주세요.")).toBe("건넨 날을 적어 주세요");
    expect(needLabel("첫 번째 갚는 날을 적어 주세요.")).toBe("갚는 날을 적어 주세요");
    expect(needLabel("갚는 날은 돈을 건넨 날보다 뒤여야 해요.")).toBe("갚는 날을 확인해 주세요");
    expect(needLabel("이자는 연 20%까지 적을 수 있어요(이자제한법).")).toBe("이율을 확인해 주세요");
    expect(needLabel("갚는 횟수는 1번부터 600번까지 적을 수 있어요.")).toBe("횟수를 확인해 주세요");
    expect(needLabel("빌린 금액보다 갚는 횟수가 많아요.")).toBe("횟수를 확인해 주세요");
  });
});
