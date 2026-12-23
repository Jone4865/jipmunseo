// 12-23 화면 모드 점검: 글자 크기를 px 에서 rem 으로 바꾼 것(브라우저 기본 글자 크기를 따르고 200%에서도 가로로 넘치지 않게)이 되돌아오지 않게 해요.
// 예외: 그림(SVG) 안 글자는 그림 좌표를 따라 px 이고, 인쇄용 규칙은 종이 크기라 px 예요.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let css = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
// @media print { ... } 블록은 뺀다
for (let at = css.indexOf('@media print'); at >= 0; at = css.indexOf('@media print')) {
  let depth = 0, end = css.length;
  for (let i = css.indexOf('{', at); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  css = css.slice(0, at) + css.slice(end);
}

test('글자 크기에 px 를 쓰지 않아요(그림 속 글자 · 인쇄 제외) — 쓰면 기본 글자 크기를 키운 사람에게 안 커져요', () => {
  const bad: string[] = [];
  for (const m of css.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
    const sel = m[1].trim(), decl = m[2];
    if (/(^|[\s>,.])text\b|\btspan\b/.test(sel)) continue;
    const px = decl.match(/font-size:\s*([0-9.]+px)/);
    if (px) bad.push(sel.slice(-60) + ' → ' + px[1]);
  }
  assert.deepEqual(bad, []);
});
