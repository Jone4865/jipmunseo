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

it("옛 주소로 열어 둔 탭도 새 폴더 파일을 받아요(_redirects 가 새 폴더로 이어요)", () => {
  expect(read("public/_redirects")).toMatch(/^\/vendor\/pdfjs\/\* \/vendor\/pdfjs-4\.10\.38\/:splat 200$/m);
});

it("새 서비스 워커는 버전 없던 옛 PDF.js 저장본을 새 이름 자리로 복사해 줘요(지우지 않고, 있으면 건드리지 않아요)", async () => {
  const all = new Map<string, Map<string, Response>>();
  const cacheOf = (name: string) => {
    if (!all.has(name)) all.set(name, new Map());
    const m = all.get(name)!;
    return {
      keys: async () => [...m.keys()].map((u) => new Request(u)),
      match: async (r: Request | string) => m.get(typeof r === "string" ? r : r.url)?.clone(),
      put: async (r: Request, res: Response) => { m.set(r.url, res); },
      delete: async (r: Request) => m.delete(r.url),
    };
  };
  const api = { open: async (n: string) => cacheOf(n), keys: async () => [...all.keys()], delete: async (n: string) => all.delete(n) };
  const vendor = await api.open("jms-vendor-v1");
  await vendor.put(new Request("https://x.test/vendor/pdfjs/pdf.min.mjs"), new Response("OLD-LIB"));
  await vendor.put(new Request("https://x.test/vendor/pdfjs/cmaps/78-H.bcmap"), new Response("OLD-MAP"));
  await vendor.put(new Request("https://x.test/vendor/pdfjs-4.10.38/pdf.min.mjs"), new Response("ALREADY"));
  await vendor.put(new Request("https://x.test/vendor/pdf-lib-1.17.1.esm.min.js"), new Response("LIB"));
  const code = read("config/sw.js").replace("__SW_VERSION__", '"jms-v1-new"').replace("__SW_PRECACHE__", "[]");
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = { addEventListener: (t: string, f: (e: unknown) => void) => { handlers[t] = f; }, skipWaiting: () => {}, clients: { claim: async () => {} } };
  new Function("self", "caches", "location", "Request", code)(self, api, { origin: "https://x.test" }, Request);
  let p: Promise<unknown> = Promise.resolve();
  handlers.activate!({ waitUntil: (x: Promise<unknown>) => { p = x; } });
  await p;
  const text = async (u: string) => (await vendor.match(u))?.text();
  expect(await text("https://x.test/vendor/pdfjs-4.10.38/cmaps/78-H.bcmap")).toBe("OLD-MAP");
  expect(await text("https://x.test/vendor/pdfjs-4.10.38/pdf.min.mjs")).toBe("ALREADY");
  expect(await text("https://x.test/vendor/pdfjs/pdf.min.mjs")).toBe("OLD-LIB");
  expect(await text("https://x.test/vendor/pdf-lib-1.17.1.esm.min.js")).toBe("LIB");
});
