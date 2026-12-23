// 12-23 화면 모드 점검: 강제 색(윈도우 고대비) 모드에서 고른 것 · 칸 · 단추 경계가 사라지던 것이 되돌아오지 않게, 규칙이 남아 있는지 봐요.
// 실제 강제 색 화면은 브라우저 에뮬레이션으로 확인했어요(기록 display-modes.md). 여기선 그때 고친 선택자를 하나씩 확인해요.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
const start = src.indexOf('@media (forced-colors: active)');
let depth = 0, end = start;
for (let i = src.indexOf('{', start); i < src.length; i++) {
  if (src[i] === '{') depth++;
  else if (src[i] === '}' && --depth === 0) { end = i; break; }
}
const block = start < 0 ? '' : src.slice(start, end + 1);
const SEL = '\\[aria-pressed="true"\\], \\[aria-selected="true"\\], \\[aria-checked="true"\\], \\[aria-current="page"\\]';

test('강제 색 모드 블록이 있어요', () => {
  assert.ok(start >= 0 && block.length > 200, '@media (forced-colors: active) 가 없어요');
});

test('고른 것(aria-pressed · selected · checked · current)은 Highlight 바탕 + 안쪽 글자는 HighlightText 로 구분돼요', () => {
  assert.match(block, new RegExp(':is\\(' + SEL + '[^)]*\\) \\{ forced-color-adjust: none; background: Highlight'));
  assert.match(block, /\*:not\(i\) \{ color: HighlightText !important/);
});

test('키보드 포커스는 3px Highlight 윤곽선이에요', () => {
  assert.match(block, /:is\(a, button, input, select, textarea, summary, \[tabindex\]\):focus-visible \{ outline: 3px solid Highlight !important; outline-offset: 2px !important; \}/);
});

for (const [label, re] of [
  ['도구 링크 경계', /a\.tool-item, \.find-out, \.related a, \.group-links a \{ outline: 1px solid; \}/],
] as [string, RegExp][]) {
  test('이 서비스에서 고친 선택자: ' + label, () => {
    assert.match(block, re);
  });
}
