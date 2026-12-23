// 화면 코드를 못 받았을 때(12-23): 10초 뒤 '다시 불러오기'가 보이고, 코드를 받으면 치워요
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('화면 코드를 못 받으면 다시 불러오기가 보여요', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.match(html, /<p class="boot-late" id="bootLate"[^>]*>[^<]*<a href="">다시 불러오기<\/a>/);
  assert.match(html, /animation: boot-late 0s linear 10s forwards/);
  assert.match(readFileSync('src/app.ts', 'utf8'), /getElementById\('bootLate'\)\?\.remove\(\)/);
});
