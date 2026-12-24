// 첫 화면 CSS 를 index.html 안에(12-24 속도 9차): HTML → CSS 왕복 한 번(약 0.6초)이 첫 글을 늦췄어요
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { addStyleHashes, inlineCssInHtml } from '../config/inline-css.js';

test('해시 붙은 CSS 링크만 <style> 로 바꿔요', () => {
  const html = '<link rel="stylesheet" href="/css/style.050d81dba9.css"><link rel="stylesheet" href="/css/style.css">';
  const r = inlineCssInHtml(html, () => 'body{margin:0}');
  assert.equal(r.html, '<style>body{margin:0}</style><link rel="stylesheet" href="/css/style.css">');
  assert.deepEqual(r.styles, ['body{margin:0}']);
});

test("'unsafe-inline' 이면 CSP 를 그대로 둬요", () => {
  const h = "/*\n  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'\n";
  assert.equal(addStyleHashes(h, ['a{}']), h);
});

test('실제 빌드: index.html 에 CSS 가 들어 있고 링크는 없어요, 다른 쪽 CSS 파일은 그대로', async () => {
  const out = mkdtempSync(join(tmpdir(), 'jip-inline-'));
  await build({ logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  assert.match(html, /<style>[^<]*@font-face/);
  assert.doesNotMatch(html, /<link rel="stylesheet"/);
  assert.ok(readdirSync(join(out, 'css')).some((f) => /^style\.[0-9a-f]{10}\.css$/.test(f)), '글 페이지 · 서비스 워커용 CSS 파일');
  assert.match(readFileSync(join(out, 'privacy.html'), 'utf8'), /<link rel="stylesheet" href="\/css\/style\.[0-9a-f]{10}\.css">/);
  assert.match(readFileSync(join(out, 'sw.js'), 'utf8'), /css\/style\./);
}, 60000);
