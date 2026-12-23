import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 12-23 화면 모드 점검: 인쇄(Ctrl+P) 때 메뉴 · 떠 있는 줄 · 후원 링크가 쪽마다 겹쳐 찍히던 것이 되돌아오지 않게
const src = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
test('인쇄 규칙이 메뉴 · 떠 있는 줄을 빼요', () => {
  const at = src.indexOf('인쇄: 메뉴 · 떠 있는 줄');
  assert.ok(at > 0, '인쇄 규칙 묶음이 있어야 해요');
  const block = src.slice(at, at + 900);
  assert.match(block, /@media print\{/);
  for (const k of [".actions"]) assert.ok(block.includes(k), k + ' 를 인쇄에서 빼야 해요');
});
