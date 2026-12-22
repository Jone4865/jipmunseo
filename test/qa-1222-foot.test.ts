// 2026-12-22 QA C: 푸터 글 링크 누르는 영역 44px (측정은 실서비스 375폭, 여기선 규칙이 남아 있는지)
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');

describe('푸터 글 링크 44px', () => {
  it('규칙이 있어요', () => { expect(css).toMatch(/footer p:nth-last-child\(-n\+3\) a[^}]*min-height: 44px/); });
});
