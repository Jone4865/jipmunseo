// 첫 화면 CSS 를 index.html 안에 넣어요. 느린 망에서 HTML → CSS 왕복 한 번(약 0.6초)이 첫 화면을 늦췄어요(12-24 속도 재기).
// 모양은 그대로(같은 CSS 를 <style> 로 옮길 뿐)이고, 해시 붙은 CSS 파일은 dist 에 그대로 남아요(다른 쪽 · 서비스 워커용).
// CSP 의 style-src 가 인라인 <style> 을 막는 곳은 그 <style> 의 sha256 해시를 dist/_headers 에 같이 넣어요.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const LINK = /<link rel="stylesheet"( crossorigin)? href="(\/[^"]+\.css)">/g;

/** html 안의 해시 붙은 CSS 링크(/static · /assets 아래)를 <style> 로 바꿔요. 읽을 수 없는 파일은 링크로 둬요. */
export function inlineCssInHtml(html: string, read: (href: string) => string | null): { html: string; styles: string[] } {
  const styles: string[] = [];
  const out = html.replace(LINK, (whole, _c, href: string) => {
    if (!/[-.][\w-]{6,}\.css$/.test(href)) return whole; // 해시 없는 파일은 그대로
    const css = read(href);
    if (css == null || /<\/style/i.test(css)) return whole;
    styles.push(css);
    return `<style>${css}</style>`;
  });
  return { html: out, styles };
}

/** CSP 줄에 style-src 해시를 더해요. 이미 'unsafe-inline' 이면 그대로 둬요. */
export function addStyleHashes(headers: string, styles: string[]): string {
  if (!styles.length) return headers;
  const hashes = styles.map((s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`).join(" ");
  return headers.replace(/^(\s*Content-Security-Policy:\s*)(.*)$/gm, (_m, head: string, policy: string) => {
    if (/(^|;)\s*style-src\s[^;]*'unsafe-inline'/.test(policy)) return head + policy;
    if (/(^|;)\s*style-src\s/.test(policy)) return head + policy.replace(/((?:^|;)\s*style-src\s[^;]*)/, `$1 ${hashes}`);
    return head + policy.replace(/;?\s*$/, `; style-src 'self' ${hashes}`);
  });
}

/** 빌드 결과 폴더의 page(기본 index.html)에 첫 화면 CSS 를 넣어요. 넣은 CSS 가 없으면 아무것도 안 해요. */
export function inlineFirstCss(outDir: string, page = "index.html"): void {
  const file = path.join(outDir, page);
  const { html, styles } = inlineCssInHtml(fs.readFileSync(file, "utf8"), (href) => {
    const p = path.join(outDir, href.slice(1));
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
  });
  if (!styles.length) return;
  fs.writeFileSync(file, html);
  const h = path.join(outDir, "_headers");
  if (fs.existsSync(h)) fs.writeFileSync(h, addStyleHashes(fs.readFileSync(h, "utf8"), styles));
}

export function inlineCssPlugin(enabled = true, page = "index.html"): Plugin {
  let outDir = "dist";
  return {
    name: "inline-first-css",
    apply: "build",
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      if (enabled) inlineFirstCss(outDir, page);
    },
  };
}
