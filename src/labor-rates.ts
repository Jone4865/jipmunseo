// 법정 값은 이 파일에만 둬요(최저임금 · 4대보험 · 근로기준법 기준 시간). 값마다 직접 열어 확인한 공식 페이지와 확인한 날을 적어요.
// 확인하지 못한 값은 null — 가까운 해의 값을 대신 쓰지 않고, 화면에서 금액을 직접 적게 해요.
// ── 해마다 고칠 때(12월 말~1월): 최저임금(8월 고시) · 건강보험(9월쯤 결정) · 장기요양(11월쯤) · 고용보험 · 국민연금(0.5%p 씩) · 연금 상·하한액(7월)
//    README '법정 값 고치기' 와 test/labor.test.ts 의 값도 같이 봐요.

/** 비율은 백만분율(ppm) 정수예요. 노사 합계(근로자는 절반을 내요) */
export interface YearRates {
  /** 시간급 최저임금(원) */
  minWage: number;
  /** 국민연금 보험료율 */
  pension: number | null;
  /** 건강보험료율 */
  health: number | null;
  /** 장기요양보험료율(소득 대비). 보험료는 건강보험료 × (이 값 ÷ 건강보험료율, 소수 다섯째 자리에서 반올림) — 노인장기요양보험법 제9조 */
  care: number | null;
  /** 고용보험 실업급여 보험료율(근로자가 내는 몫은 이 값의 절반) */
  employ: number | null;
}
export const RATES: Record<number, YearRates> = {
  // 확인 2026-12-22
  2026: {
    minWage: 10320, // 최저임금위원회 https://www.minimumwage.go.kr/main.do
    pension: 95_000, // 국민연금공단 https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0038M0.do (보험료율 9.5% 예시)
    health: 71_900, // 국민건강보험법 시행령 제44조(1만분의 719) · 공단 https://www.nhis.or.kr/nhis/together/wbhaea01000m01.do?mode=view&articleNo=11008009
    care: 9_448, // 노인장기요양보험법 시행령 제4조(100만분의 9,448) · 복지부 https://www.mohw.go.kr/board.es?act=view&bid=0027&list_no=1487817&mid=a10503000000 (건강보험료의 13.14%)
    employ: 18_000, // 고용산재보험료징수법 시행령 제12조제1항제2호(1천분의 18)
  },
  2027: {
    minWage: 10700, // 고용노동부 2026-08-05 고시 https://moel.go.kr/news/enews/report/enewsView.do?news_seq=19744
    pension: 100_000, // 국민연금공단(위와 같은 쪽): 2026년부터 매년 0.5%p 씩 올려 2033년 13%
    health: 71_900, // 복지부 2026-09-08 건정심 브리핑 https://www.korea.kr/briefing/policyBriefingView.do?newsId=156780681
    care: 9_994, // 장기요양위원회 2026-10-30 의결 https://www.korea.kr/news/policyNewsView.do?newsId=148974757 (건강보험료의 13.90%). 시행령 개정은 아직 못 봤어요
    employ: null, // 정부안(1.8% → 2.0%)만 있고 시행령 개정 · 시행일을 확인하지 못했어요
  },
};
/** 국민연금 기준소득월액 하한 · 상한(원). 7월부터 이듬해 6월까지 — 국민연금공단(위와 같은 쪽) */
export const PENSION_BOUNDS: { from: string; to: string; lo: number; hi: number }[] = [
  { from: "2025-07", to: "2026-06", lo: 400_000, hi: 6_370_000 },
  { from: "2026-07", to: "2027-06", lo: 410_000, hi: 6_590_000 },
];

/** 근로기준법(국가법령정보센터 https://www.law.go.kr/법령/근로기준법). 시간은 분으로 */
export const LAW = {
  /** 제18조제3항: 1주 소정근로시간(4주 평균)이 이보다 적으면 주휴일 · 연차를 적용하지 않아요 */
  weeklyRestFrom: 15 * 60,
  /** 제50조 */
  dayMax: 8 * 60, weekMax: 40 * 60,
  /** 제56조제3항: 밤 10시 ~ 다음 날 아침 6시 */
  nightFrom: 22 * 60, nightTo: 6 * 60,
  /** 제69조: 18세 미만은 하루 7시간 · 1주 35시간 */
  minorDay: 7 * 60, minorWeek: 35 * 60,
} as const;
// 가산 50%(8시간 넘는 휴일근로 100%)는 제56조, 단시간근로자의 소정근로시간을 넘긴 근로 50%는 기간제법 제6조제3항. 둘 다 상시 5명 이상 사업장만(근로기준법 제11조 · 기간제법 제3조)
// 주휴 시간 = 4주 소정근로시간 ÷ 통상근로자의 소정근로일수(20일) = 1주 소정근로시간 ÷ 5, 8시간까지 — 고용노동부 답변
//   https://www.moel.go.kr/minwon/fastcounsel/fastcounselView.do?inetDcssMngId=202405290948262770617 (하루 9.5시간 주 2일 → 3.8시간)

/**
 * 원천징수대상 사업소득의 소득세율(소득세법 제129조제1항제3호)을 지급일로 나눈 표예요. 일한 달이 아니라 지급하는 날로 골라요.
 *  - 2027-01-01 부터 3% → 2%: 법률 제22151호(2026-12-22 공포) 부칙 제1조(2027-01-01 시행) · 제16조(시행 뒤 소득을 지급하는 경우부터).
 *    확인 2026-12-23 https://www.law.go.kr/LSW/lsRvsDocInfoR.do?lsiSeq=292829
 *  - 의료보건 용역, 보험모집 · 방문판매 · 음료 계약배달 판매는 2027년에도 3% 예요(같은 호 가목 · 나목). 이 도구는 직종을 묻지 않고 안내만 해요.
 */
export const BIZ_TAX: { from: string; rate: number }[] = [
  { from: "", rate: 30_000 },
  { from: "2027-01-01", rate: 20_000 },
];
/** 지급일(YYYY-MM-DD)의 사업소득 원천징수세율 */
export const bizTaxOn = (date: string): number => BIZ_TAX.findLast((x) => date >= x.from)!.rate;
/** 개인지방소득세: 원천징수하는 소득세의 10%(지방세법 제103조의13) */
export const LOCAL_TAX = 100_000;

export const ratesOf = (ym: string): YearRates | null => RATES[Number(ym.slice(0, 4))] ?? null;
export const pensionBounds = (ym: string) => PENSION_BOUNDS.find((b) => ym >= b.from && ym <= b.to) ?? null;
