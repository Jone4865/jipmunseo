# public/assets/og.svg (1200x630) 만들기 — 바탕 + 첫 화면 기기의 도구 카드 + 주소 배지. PNG 는 dev/render-png.sh
# 일러스트는 dev/art/t-*.svg (먼저 npx tsx dev/export-art.mjs)
import re, os
here = os.path.dirname(os.path.abspath(__file__))
strip = lambda s: re.sub(r'^<svg[^>]*>|</svg>\s*$', '', s.strip())
def art(name):
    return strip(open(os.path.join(here, 'art', f't-{name}.svg')).read())
F = 'font-family="Pretendard, Apple SD Gothic Neo, sans-serif"'
tools = [('pdf-merge', 'PDF 합치기', 660, 146), ('pdf-compress', 'PDF 용량 줄이기', 896, 146), ('id-mask', '신분증 가리기', 660, 346), ('exif-clean', '위치정보 지우기', 896, 346)]
cards = ''
for name, label, x, y in tools:
    cards += f'''<g transform="translate({x},{y})"><rect width="224" height="184" rx="18" fill="#1c282e" opacity=".14" transform="translate(0,5)"/><rect width="224" height="184" rx="18" fill="#fff"/>
<g transform="translate(46,20) scale(1.1)" color="#1c2124">{art(name)}</g><text x="112" y="154" text-anchor="middle" {F} font-weight="800" font-size="20" fill="#1c2124">{label}</text></g>'''
og = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs>
<linearGradient id="bg" x2="0" y2="1"><stop stop-color="#f3f5f5"/><stop offset="1" stop-color="#e1e5e6"/></linearGradient>
<linearGradient id="shell" x2="0" y2="1"><stop stop-color="#fdfefe"/><stop offset="1" stop-color="#e9ecec"/></linearGradient>
<filter id="soft" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="22" stdDeviation="20" flood-color="#1c282e" flood-opacity=".28"/></filter>
</defs>
<rect width="1200" height="630" fill="url(#bg)"/>
<rect x="620" y="44" width="540" height="532" rx="36" fill="url(#shell)" filter="url(#soft)"/><rect x="620.5" y="44.5" width="539" height="531" rx="35.5" fill="none" stroke="#1c282e" stroke-opacity=".12"/>
<rect x="640" y="122" width="500" height="434" rx="24" fill="#dfe4e3"/><rect x="640.5" y="122.5" width="499" height="433" rx="23.5" fill="none" stroke="#1c282e" stroke-opacity=".14"/>
<circle cx="660" cy="84" r="6" fill="#2f9e6b"/><circle cx="660" cy="84" r="11" fill="#2f9e6b" fill-opacity=".2"/>
<text x="682" y="92" {F} font-weight="700" font-size="22" fill="#586167">쓸 도구를 고르세요</text>
{cards}
<text x="72" y="140" {F} font-weight="800" font-size="40" fill="#1c2124">집문서</text>
<text x="72" y="250" {F} font-weight="900" font-size="78" fill="#1c2124" letter-spacing="-3">서류 파일</text>
<text x="72" y="345" {F} font-weight="900" font-size="78" fill="#1c2124" letter-spacing="-3">손보는 도구</text>
<text x="72" y="418" {F} font-weight="600" font-size="28" fill="#586167">HWP 보기 · PDF·Word로 저장</text>
<text x="72" y="458" {F} font-weight="600" font-size="28" fill="#586167">PDF 합치기 · 신분증 사본 가리기</text>
<g transform="translate(72,506)"><rect width="352" height="64" rx="16" fill="#2563eb"/>
<g transform="translate(18,14)" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2h14l10 10v24H8z"/><path d="M22 2v10h10"/><path d="M14 24l4 4 8-9"/></g>
<text x="70" y="41" {F} font-weight="800" font-size="24" fill="#fff">jipmunseo.pages.dev</text></g>
</svg>'''
open(os.path.join(here, '..', 'public', 'assets', 'og.svg'), 'w').write(og)
print('og.svg written')
