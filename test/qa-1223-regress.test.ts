// 12-22 · 12-23 에 고친 것 가운데 화면(src/tools-*.ts) 안에서만 일어나던 것이 되돌아오지 않게 배선을 봐요.
// 움직임은 브라우저 대본으로 확인했고, 계산은 labor · estimate · wage 시험이 맡아요.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { moveMonthDay } from "../src/labor-lib.js";

const read = (f: string) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

describe("임금명세서: 달을 옮길 때", () => {
  it("n달 뒤 · 앞 같은 날(그 날이 없으면 말일)로 옮겨요", () => {
    expect(moveMonthDay("2026-01-31", 1)).toBe("2026-02-28");
    expect(moveMonthDay("2026-03-31", -1)).toBe("2026-02-28");
    expect(moveMonthDay("2026-12-15", 1)).toBe("2027-01-15");
    expect(moveMonthDay("2026-01-15", -1)).toBe("2025-12-15");
  });
  it("저장했거나 적은 것이 있으면 문서를 바꿔 새 달로 가서, 저장한 지난달 명세서를 덮어쓰지 않아요", () => {
    const s = read("tools-labor.ts");
    const fn = s.slice(s.indexOf("function goMonth("), s.indexOf("function goMonth(") + 900);
    expect(fn).toMatch(/if \(own && !leaveCurrent\(\)\) return;/);
    expect(fn).toMatch(/else if \(own\) \{ doc = nextPay\(doc, n\);/);
    expect(fn).toMatch(/if \(had\) \{ doc = had\.doc;/);
    expect(s).not.toMatch(/const goMonth = \(n: number\) => \{ doc\.month = shiftMonth/);
  });
});

describe("두 탭: 견적서 · 근로계약서 쓰던 문서", () => {
  for (const f of ["tools-estimate.ts", "tools-labor.ts"]) {
    it(`${f}: 쓰던 문서 칸은 draftSlot 으로, 떠날 때는 저장 전인 것만 저장해요`, () => {
      const s = read(f);
      expect(s).toMatch(/import \{ draftSlot, [\w, ]*watchDraft \} from "\.\/draft\.js";/);
      expect(s).toMatch(/draftSlot</);
      expect(s).toMatch(/slot\.flush\(\);/);
      expect(s).toMatch(/watchDraft\(slot, \{ draft: PREF\.\w+, docs: PREF\.\w+ \}/);
      expect(s).toMatch(/slot\.settle\(\); \/\/ 열기만 한 것은 저장하지 않아요/);
      expect(s).not.toMatch(/document\.addEventListener\("visibilitychange", flush\)/);
    });
  }
});

describe("견적서: 내 정보", () => {
  const s = read("tools-estimate.ts");
  it("고친 칸만 지금 내 정보에 옮겨 저장해요(옛 문서의 한 칸이 주소 · 계좌를 옛 값으로 돌리지 않게)", () => {
    expect(s).toMatch(/const saveMe = \(\.\.\.keys: \(keyof Est\["me"\]\)\[\]\) => \{ me = mergeSupplier\(/);
    expect(s).toMatch(/est\.me\[k\] = v; saveMe\(k\);/);
    expect(s).toMatch(/est\.me\.bizNo = bizNoText\(v\); meNo\.check\(\); saveMe\("bizNo"\);/);
  });
  it("'내 정보 비우기'는 두 번 눌러야 비우고, 저장이 막힌 브라우저에서 PDF 로 받은 문서는 새 문서로 넘어가요", () => {
    expect(s).toMatch(/if \(!wipeArmed\) \{ wipeMe\.textContent = "정말 비울까요\?"/);
    expect(s).toMatch(/pdfOf === JSON\.stringify\(est\) \|\| store\(\)/);
    expect(s).toMatch(/if \(!kept\) pdfOf = JSON\.stringify\(est\);/);
  });
});

describe("알바 근무 기록: 나눠 채우기", () => {
  const s = read("tools-wage.ts");
  it("요일별 시간을 쌓아 1주에 정한 시간이 합쳐지고, 직접 고친 값은 덮지 않아요", () => {
    expect(s).toMatch(/let dowMin = new Map<number, number>\(\), autoWeek = "", back = \{ dowMin, autoWeek \};/);
    expect(s).toMatch(/for \(const d of days\) dowMin\.set\(dowOf\(d\), w\);/);
    expect(s).toMatch(/if \(!cur \|\| cur === autoWeek\) \{ t\(\)\.week = autoWeek = all;/);
    expect(s).toMatch(/else if \(cur !== all\) week = `\. 1주에 정한 시간은 \$\{cur\}시간 그대로예요`/);
  });
  it("되돌리기는 채운 뒤 고친 날을 지우지 않고, 달이나 일자리를 옮기면 쌓은 것을 비워요", () => {
    expect(s).toMatch(/let undo = new Map<string, string>\(\);/);
    expect(s).toMatch(/if \(JSON\.stringify\(j\.days\[d\]\) === was\) \{ delete j\.days\[d\]; n\+\+; \}/);
    expect(s).toMatch(/그 뒤에 고친 \$\{kept\}일은 두었어요/);
    expect(s).toMatch(/function goJob\([^)]*\): void \{ book\.cur = id; open = ""; bulkReset\(\);/);
    expect(s).toMatch(/ym = next; open = ""; bulkReset\(\); renderAll\(\);/);
  });
});

describe("알바 월급: 한 날만 적은 주의 주휴수당", () => {
  it("주휴수당이 붙을 때 그 이유와 결근 표시 방법을 화면에 한 줄로 밝혀요", () => {
    const src = read("tools-wage.ts");
    expect(src).toMatch(/REST_ABSENT_NOTE\s*=\s*"[^"]*결근을 적지 않으면 붙으니[^"]*결근[^"]*표시해 주세요/);
    expect(src).toMatch(/sum\.rest > 0 && REST_ABSENT_NOTE/);
  });
});
