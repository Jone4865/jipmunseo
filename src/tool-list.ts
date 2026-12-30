// 도구 목록(이름·설명)과 첫 화면 작업대의 도구 칸 HTML.
// 느린 망(400ms·50KB/s 흉내)에서 도구 칸이 화면 JS(약 85KB)를 다 받은 뒤에야 그려져서, 첫 그림(약 2.6초) 뒤에도
// 작업대가 11초쯤 비어 있었어요(QA 6바퀴). 빌드할 때 index.html 에 그대로 넣어 두고(vite.config.ts toolGridPlugin),
// 화면 JS 는 비어 있을 때만(다른 HTML 로 열렸을 때) 채워요. DOM 을 쓰지 않는 문자열만 다뤄요 — vite 설정에서도 불러요.
import { art } from "./art.js";
import { ICONS } from "./icons.js";

/** 첫 화면 묶음 — 도구가 15개로 늘어 한 줄로는 자기 일에 맞는 것을 찾기 어려웠어요(2026-12-23). id 는 첫 화면 안의 자리(#g-pdf)라 도구 id 와 겹치면 안 돼요 */
export type GroupId = "g-pdf" | "g-make" | "g-calc" | "g-photo";
export const TOOL_GROUPS: readonly { id: GroupId; title: string }[] = [
  { id: "g-pdf", title: "한글 · PDF" },
  { id: "g-make", title: "서류 만들기" },
  { id: "g-calc", title: "계산" },
  { id: "g-photo", title: "사진 · 신분증" },
];
export interface ToolInfo { id: string; title: string; desc: string }
export const TOOL_INFO: readonly ToolInfo[] = [
  // 찾는 사람이 가장 많아서 맨 앞(HWP_SPEC 6-1). 검색용 안내 페이지는 public/hwp.html(/hwp)
  { id: "hwp-view", title: "HWP 보기 · 변환", desc: "한글 문서(HWP·HWPX)를 열어 보고 PDF·Word·그림·텍스트로 저장해요." },
  { id: "pdf-merge", title: "PDF 합치기", desc: "여러 PDF를 원하는 순서로 하나로 합쳐요." },
  { id: "pdf-compress", title: "PDF 용량 줄이기", desc: "안의 사진을 다시 저장해서 2MB·5MB 같은 제출 용량에 맞춰요." },
  { id: "pdf-split", title: "PDF 나누기 · 페이지 빼기", desc: "필요한 쪽만 골라 새 PDF로, 한 쪽씩 또는 범위로 나눠요." },
  { id: "pdf-organize", title: "PDF 회전 · 순서 바꾸기", desc: "썸네일을 보면서 돌리고, 옮기고, 지운 뒤 저장해요." },
  { id: "img-to-pdf", title: "이미지 → PDF", desc: "사진 여러 장을 A4 또는 원본 크기 PDF 하나로 묶어요." },
  { id: "pdf-to-img", title: "PDF → 이미지", desc: "PDF 쪽마다 JPG 한 장으로 바꿔요. 사진만 받는 곳에 서류를 낼 때 써요." },
  { id: "estimate", title: "견적서 · 거래명세서", desc: "품목과 단가를 적으면 부가세와 합계를 계산해 A4 PDF로 만들어요." },
  { id: "labor", title: "알바 근로계약서 · 임금명세서", desc: "시급과 일한 시간을 적으면 주휴수당과 공제액을 계산해 PDF로 만들어요." },
  { id: "loan", title: "차용증 · 상환표", desc: "빌린 돈과 이자를 적으면 매달 갚을 돈을 계산해 차용증 PDF로 만들고, 갚은 날을 적어 둬요." },
  { id: "wage", title: "알바 근무 기록 · 월급 계산", desc: "일한 날을 달력에 적으면 주휴수당까지 계산하고, 받은 금액과 견줘요." },
  { id: "fee", title: "관리비 나누기 · 고지서", desc: "빌라나 원룸 건물의 수도 · 전기 · 청소비를 세대별로 나누고 고지서를 만들어요." },
  { id: "id-mask", title: "신분증 가리기 · 워터마크", desc: "주민번호 뒷자리를 가리고 ‘OO 제출용’을 넣은 사본을 만들어요." },
  { id: "img-compress", title: "이미지 압축 · 변환", desc: "JPG · PNG · WebP로 바꾸고 화질 · 크기를 줄여요. 200KB 이하처럼 장마다 용량도 맞춰요." },
  { id: "bg-remove", title: "사진 배경 지우기", desc: "AI가 사진 배경을 지워 투명 PNG로 만들어요." },
  { id: "exif-clean", title: "사진 정보 지우기", desc: "사진에 숨은 위치(GPS) · 카메라 · 날짜 정보를 확인하고 지워요." },
];

interface ToolFind { group: GroupId; words: string; next: readonly string[] }
/**
 * 도구마다: 묶음, 찾을 때 적을 만한 말(이름·설명에 없는 것까지, 빈칸으로 나눠요 — 이 말은 #견적 같은 주소로도 열려요), 같이 쓰는 도구.
 * 새 도구를 더하면 여기에도 한 줄을 써요(test/nav1223.test.ts 가 빠진 것을 찾아요)
 */
export const TOOL_FIND: Readonly<Record<string, ToolFind>> = {
  "hwp-view": { group: "g-pdf", words: "한글파일 한글문서 한글뷰어 한컴 아래아한글 hwp hwpx hwp뷰어 워드 word docx 텍스트", next: ["pdf-merge", "pdf-compress", "id-mask"] },
  "pdf-merge": { group: "g-pdf", words: "합치기 병합 묶기 하나로 머지", next: ["pdf-organize", "pdf-compress", "img-to-pdf"] },
  "pdf-compress": { group: "g-pdf", words: "pdf압축 압축 용량 줄이기 크기 첨부 메일 mb", next: ["pdf-merge", "pdf-split", "img-compress"] },
  "pdf-split": { group: "g-pdf", words: "나누기 분할 쪼개기 자르기 추출 삭제 페이지빼기 쪽빼기", next: ["pdf-organize", "pdf-merge", "pdf-to-img"] },
  "pdf-organize": { group: "g-pdf", words: "회전 돌리기 방향 순서 정렬 옮기기 페이지삭제", next: ["pdf-split", "pdf-merge", "pdf-compress"] },
  "img-to-pdf": { group: "g-pdf", words: "사진pdf 사진을pdf로 jpg png 스캔 사진묶기 pdf만들기 heic", next: ["pdf-merge", "pdf-compress", "id-mask"] },
  "pdf-to-img": { group: "g-pdf", words: "pdf사진 pdf를사진으로 jpg로 그림 캡처 암호 비밀번호 잠긴", next: ["img-compress", "pdf-split", "img-to-pdf"] },
  "estimate": { group: "g-make", words: "견적 견적서 거래명세서 거래명세표 명세표 납품 사업자 부가세 세금 인테리어", next: ["pdf-merge", "img-to-pdf", "labor"] },
  "labor": { group: "g-make", words: "근로 근로계약서 계약서 임금명세서 급여명세서 표준근로계약서 사장 직원 아르바이트 알바계약서 4대보험", next: ["wage", "id-mask", "estimate"] },
  "loan": { group: "g-make", words: "차용 차용증서 금전소비대차 금전소비대차계약서 빌린돈 빌려준돈 가족간차용증 무이자 상환 상환표 상환스케줄 원리금균등 원금균등 이자계산 대출이자 채무 채권 갚기", next: ["pdf-merge", "id-mask"] },
  "wage": { group: "g-calc", words: "월급 급여 시급 주휴 주휴수당 알바비 알바월급 아르바이트 야간수당 최저임금 근무시간 근무표 계산기 3.3% 2.2%", next: ["labor", "id-mask"] },
  "fee": { group: "g-calc", words: "관리비 관리비고지서 고지서 수도세 수도요금 전기세 전기요금 공과금 다세대 총무 건물 세입자 계산기", next: ["pdf-to-img", "estimate"] },
  "id-mask": { group: "g-photo", words: "신분증 주민등록증 운전면허증 여권 민증 주민번호 모자이크 마스킹 제출용 사본 통장", next: ["img-to-pdf", "exif-clean", "img-compress"] },
  "img-compress": { group: "g-photo", words: "사진압축 사진용량 사진줄이기 사진크기 증명사진 용량 줄이기 kb heic jpg변환 png변환", next: ["exif-clean", "bg-remove", "img-to-pdf"] },
  "bg-remove": { group: "g-photo", words: "누끼 누끼따기 배경제거 배경 증명사진 흰배경 로고 도장", next: ["img-compress", "exif-clean"] },
  "exif-clean": { group: "g-photo", words: "위치 위치정보 gps exif 메타데이터 촬영날짜 중고거래", next: ["img-compress", "id-mask"] },
};

/** 견줄 때는 자모가 풀린 글(맥 파일 이름 등)을 합치고, 대소문자·빈칸·가운뎃점을 보지 않아요 */
const plain = (s: string): string => s.normalize("NFC").toLowerCase().replace(/[\s·\u318d\u30fb,→]/g, "");
const wordsOf = (id: string): string[] => TOOL_FIND[id].words.split(" ").map(plain);
/**
 * 첫 화면 '도구 찾기'. 적은 말이 많이 맞는 도구부터 보여 줘요. '견적서를'처럼 조사가 붙은 말은 앞부분이 찾는 말과 같으면 맞는 것으로 봐요.
 * 여러 말 중 일부만 맞으면(‘pdf 용량 줄이는 법’) 가장 많이 맞은 도구만 남겨요
 */
export function findTools(query: string): ToolInfo[] {
  const all = plain(query);
  if (!all) return [];
  const tokens = query.normalize("NFC").split(/[\s·\u318d\u30fb,→]+/).map(plain).filter(Boolean);
  const point = (t: ToolInfo, q: string): number => {
    const title = plain(t.title), ws = wordsOf(t.id);
    if (title.startsWith(q) || ws.includes(q)) return 5;
    if (title.includes(q)) return 4;
    if (ws.some((w) => w.startsWith(q))) return 3;
    if (q.length > 1 && ws.some((w) => w.length > 1 && (w.includes(q) || q.startsWith(w)))) return 2;
    return q.length > 1 && plain(t.desc).includes(q) ? 1 : 0;
  };
  const rows = TOOL_INFO.map((t, i) => {
    const ps = tokens.map((q) => point(t, q));
    const whole = point(t, all); // 띄어 적은 '사진 압축'도 '사진압축'으로 한 번 더
    const hits = whole > 1 ? tokens.length : ps.filter((p) => p > 0).length;
    return { t, i, hits, sum: ps.reduce((a, b) => a + b, 0) + whole };
  }).filter((r) => r.hits > 0);
  const most = Math.max(0, ...rows.map((r) => r.hits));
  return rows.filter((r) => r.hits === most).sort((a, b) => b.sum - a.sum || a.i - b.i).map((r) => r.t);
}
/** 주소에 한글로 적은 도구(#견적, #근로계약서)의 id. 이름이나 찾는 말과 똑같을 때만이고, 없으면 null */
export function toolForHash(raw: string): string | null {
  let q: string;
  try { q = plain(decodeURIComponent(raw)); } catch { return null; }
  if (!q) return null;
  const byTitle = TOOL_INFO.find((t) => [t.title, ...t.title.split(" · ")].some((p) => plain(p) === q));
  return (byTitle ?? TOOL_INFO.find((t) => wordsOf(t.id).includes(q)))?.id ?? null;
}
/** 묶음 하나의 도구(TOOL_INFO 순서) */
export const toolsIn = (g: GroupId): ToolInfo[] => TOOL_INFO.filter((t) => TOOL_FIND[t.id].group === g);

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** ui.ts arrowed() 의 문자열판: '이미지 → PDF' 의 화살표를 그림으로, 화면 읽기에는 '→' 로(deco 면 읽지 않음) */
export function arrowedHtml(text: string, deco = false): string {
  return text.split(/\s*→\s*/).map((part, i) => (i ? `<span class="arr">${ICONS.arrow}</span>${deco ? "" : '<span class="sr">→</span>'}` : "") + esc(part)).join("");
}
/** 작업대의 도구 칸 + 맨 끝 메모 (app.ts 가 예전에 DOM 으로 만들던 것과 같은 모양) */
export function toolGridHtml(): string {
  const card = (t: ToolInfo) => `<a class="tool-item" href="#${t.id}">${art(t.id)}<h4>${arrowedHtml(t.title)}</h4><p>${esc(t.desc)}</p></a>`;
  return TOOL_GROUPS.map((g) => `<section class="tool-group" id="${g.id}" aria-labelledby="${g.id}-t"><h3 id="${g.id}-t" tabindex="-1">${esc(g.title)}</h3><span class="tool-count" aria-hidden="true">${toolsIn(g.id).length}</span><div class="tool-cards">${toolsIn(g.id).map(card).join("")}</div></section>`).join("")
    + `<p class="bench-memo">필요한 도구가 없나요? <a href="mailto:cowhddnjsdl0@gmail.com">메일로 알려 주세요${arrowedHtml(" → ", true)}</a></p>`;
}
