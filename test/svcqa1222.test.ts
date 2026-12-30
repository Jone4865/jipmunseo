// 서비스 QA(2026-12-22)
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import { bgModelFetchFailed } from "../src/lib.js";

const read = (f: string) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

describe("배경 지우기: 모델을 못 받은 뒤 '다시 해 보기'", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  it("라이브러리는 같은 설정의 실패를 기억해 요청 없이 돌려줘요 — retry 를 바꾸면 다시 받으러 가요", async () => {
    const lib = await import(new URL("../public/vendor/bg-removal-1.7.0-csp.mjs", import.meta.url).href) as {
      removeBackground(image: Blob, config: Record<string, unknown>): Promise<Blob>;
    };
    let calls = 0;
    const cfg = (extra: Record<string, unknown> = {}) => ({ publicPath: "https://example.invalid/qa1222/", model: "isnet_quint8", device: "cpu", output: { format: "image/png" }, ...extra, progress: () => {} });
    const attempt = async (c: Record<string, unknown>): Promise<{ message: string; fetched: number }> => {
      const before = calls;
      try { await lib.removeBackground(new Blob([new Uint8Array(4)]), c); return { message: "", fetched: calls - before }; }
      catch (e) { return { message: e instanceof Error ? e.message : String(e), fetched: calls - before }; }
    };
    // 인터넷이 끊긴 첫 시도
    globalThis.fetch = (async () => { calls++; throw new TypeError("Failed to fetch"); }) as typeof fetch;
    const first = await attempt(cfg());
    expect(first.fetched).toBe(1);
    expect(bgModelFetchFailed(first.message)).toBe(true);
    // 다시 이어졌는데 같은 설정이면 요청조차 안 해요(예전 '다시 해 보기')
    globalThis.fetch = (async () => { calls++; return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch;
    const same = await attempt(cfg());
    expect(same.fetched).toBe(0);
    expect(same.message).toBe(first.message);
    // retry 를 붙이면 모르는 키라고 막지 않고, 새로 받으러 가요
    const retried = await attempt(cfg({ retry: 1 }));
    expect(retried.fetched).toBeGreaterThan(0);
    expect(retried.message).not.toBe(first.message);
  });

  it("받다가 실패하면 다음 시도의 설정을 바꾸고, 진행 글은 지금 화면의 막대로 보내요", () => {
    const src = read("src/tools-bg.ts");
    expect(src).toMatch(/if \(fetchFailed\) bgRetry\+\+;/);
    expect(src).toMatch(/\.\.\.\(bgRetry \? \{ retry: bgRetry \} : \{\}\),/);
    // 화면마다 새 함수를 넘기면 라이브러리가 처음 것만 기억해서, 다른 도구에 갔다 오면 '도구 불러오는 중…'에서 멈춰 보였어요
    expect(src).toMatch(/progress: bgProgress,/);
    expect(src).toMatch(/onBgProgress = \(key, cur, total\) => \{/);
  });

  it("받는 곳이 목록을 못 줄 때의 영어 오류도 '모델을 받지 못했어요'로 알려요", () => {
    expect(bgModelFetchFailed("Failed to fetch")).toBe(true);
    expect(bgModelFetchFailed("NetworkError when attempting to fetch resource.")).toBe(true);
    expect(bgModelFetchFailed("Failed to fetch /models/isnet_quint8 with size 100 but got 3")).toBe(true);
    expect(bgModelFetchFailed("Resource metadata not found. Ensure that the config.publicPath is configured correctly.")).toBe(true);
    expect(bgModelFetchFailed("Resource /models/isnet_quint8 not found. Ensure that the config.publicPath is configured correctly.")).toBe(true);
    expect(bgModelFetchFailed("Array buffer allocation failed")).toBe(false);
    expect(bgModelFetchFailed("RangeError: Invalid typed array length")).toBe(false);
  });
});

describe("배경 지우기: 받거나 지우는 중에 '다른 사진'·다른 도구로", () => {
  const src = read("src/tools-bg.ts");
  const run = src.slice(src.indexOf("async function run()"), src.indexOf("async function paint()"));
  it("늦게 끝난 옛 사진의 결과를 새로 고른 사진 이름으로 보여 주지 않아요", () => {
    expect(run).toMatch(/const g = loadGen;/);
    // 결과를 받자마자, outBlob 에 넣기 전에 걸러요
    expect(run).toMatch(/\}\);\n\s+if \(g !== loadGen\) return;\n\s+outBlob = res;/);
    // 옛 일의 진행 글·오류·단추 되돌리기도 새 사진 화면을 건드리지 않아요
    expect(run).toMatch(/onBgProgress = \(key, cur, total\) => \{\n\s+if \(g !== loadGen\) return;/);
    expect(run).toMatch(/if \(g !== loadGen\) return;\n\s+err\.show\(/);
    expect(run).toMatch(/finally \{\n\s+if \(g === loadGen\) \{\n\s+prog\.hide\(\); go\.disabled = false;/);
  });
  it("사진을 바꾸면 옛 일의 진행 막대를 걷고, 고른 사진이 없으면 그리지 않아요(도구를 떠난 뒤 끝나면 file 이 없어 던졌어요)", () => {
    expect(src).toMatch(/out\.replaceChildren\(\); err\.hide\(\); prog\.hide\(\); before\.replaceChildren\(\)/);
    expect(src).toMatch(/if \(!outBlob \|\| !file\) return;/);
  });
});

describe("응답 머리말", () => {
  it("Permissions-Policy 에 Chrome 이 모르는 interest-cohort 를 두지 않아요 — 화면을 열 때마다 콘솔 경고가 났어요", () => {
    const line = read("public/_headers").split("\n").find((l) => l.includes("Permissions-Policy")) ?? "";
    expect(line).toMatch(/camera=\(\), microphone=\(\), geolocation=\(\)$/);
    expect(line).not.toMatch(/interest-cohort/);
  });
});

describe("서비스 QA 2차(2026-12-22)", () => {
  it("첫 화면 제목 순서: h1 → 도구 목록(h2) → 도구 이름(h3)", () => {
    const html = read("index.html");
    expect(html).toMatch(/<h2 class="bench-title">쓸 도구를 고르세요<\/h2>/);
    expect(html).not.toMatch(/<p class="bench-title">/);
    // 모양은 클래스가 다 정해요(12-23: 도구 묶음 제목보다 크게)
    expect(read("public/css/style.css")).toMatch(/\.bench-title \{ margin: 0 0 24px; font-size: clamp\(1\.375rem, 2\.4vw, 1\.75rem\); font-weight: 800;/);
  });
  it("HWP 보기에 PDF·사진을 넣었을 때: '확장자만 바뀐'이라고 하지 않고 갈 곳을 알려요", () => {
    const src = read("src/tools-hwp.ts");
    expect(src).toMatch(/notHwp: "HWP·HWPX 파일이 아니에요\. PDF나 사진은 ‘모든 도구’에서 맞는 도구를 골라 주세요\."/);
    // 이름이 .hwp·.hwpx 인데 형식이 아니면 그대로 hwpUnknown
    expect(src).toMatch(/isHwpName\(file\.name\) \? MSG\.hwpUnknown : MSG\.notHwp/);
  });
});

// 키보드 점검 12-22: 파일 넣는 곳
describe("파일 넣는 곳을 키보드로", () => {
  it("포커스 고리가 점선과 다르게 보여요(.drop 보다 뒤에 있어야 이겨요)", () => {
    const css = read("public/css/style.css");
    expect(css.indexOf(".drop:focus-visible { outline: 4px solid var(--acc);")).toBeGreaterThan(css.indexOf(".drop { position: relative;"));
  });
  it("파일이 늘면 개수를 읽어 주고, 이름도 보이는 글과 같아요", () => {
    expect(read("src/ui.ts")).toMatch(/el\.setAttribute\("aria-label", name\);\s*if \(count > had\) say\(/);
    expect(read("src/tools-img.ts").match(/dz\.setCompact\(n > 0, "사진 더 넣기", n\)/g)?.length).toBe(3);
  });
});
