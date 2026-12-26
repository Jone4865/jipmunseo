// 견적서 · 거래명세서의 계산 · 한글 금액 · 쪽 배치(DOM 없음 — test/estimate.test.ts 가 봐요). 화면은 tools-estimate.ts.
// 배치는 A4 pt 좌표의 그리기 목록(Op)으로 돌려줘요. 미리보기와 PDF 가 같은 목록을 그려서 둘이 달라지지 않아요.

export type EstType = "quote" | "statement";
/** 단가에 부가세가: 따로(별도) · 들어 있음(포함) · 없음(면세·간이) */
export type VatMode = "add" | "incl" | "none";
export interface Party { name: string; bizNo: string; ceo: string; addr: string; biz: string; kind: string; tel: string }
export interface Supplier extends Party { bank: string }
export interface Buyer extends Party { person: string }
/** 수량·단가는 적은 글자 그대로(쉼표 없이) 둬요. off = 할인 줄(금액을 빼요) */
export interface Item { name: string; spec: string; qty: string; price: string; note: string; off: boolean }
export interface Est {
  id: string; type: EstType; no: string; date: string; valid: string; subject: string;
  me: Supplier; to: Buyer; items: Item[]; vat: VatMode; memo: string;
}
export interface Saved { est: Est; at: number }

export const TITLES: Record<EstType, string> = { quote: "견적서", statement: "거래명세서" };
export const MAX_ITEMS = 200;
const party = (): Party => ({ name: "", bizNo: "", ceo: "", addr: "", biz: "", kind: "", tel: "" });
export const emptySupplier = (): Supplier => ({ ...party(), bank: "" });
export const emptyBuyer = (): Buyer => ({ ...party(), person: "" });
export const emptyItem = (off = false): Item => ({ name: off ? "할인" : "", spec: "", qty: "1", price: "", note: "", off });
export const itemFilled = (it: Item): boolean => !!(it.name.trim() && !it.off) || !!it.price || !!it.spec.trim();
/** 적은 내용이 있는 문서인지(공급자 정보 · 날짜 · 번호는 저절로 들어가서 세지 않아요) */
export const estFilled = (e: Est): boolean => e.items.some(itemFilled) || [e.memo, e.subject, ...Object.values(e.to)].some((s) => !!s.trim());

/* ───── 숫자 ───── */
/** 적은 글자 → 수량 글자(소수 셋째 자리까지, 정수 8자리) */
export function qtyText(raw: string): string {
  const m = /^(\d*)(?:\.(\d*))?/.exec(raw.normalize("NFKC").replace(/[^\d.]/g, ""));
  if (!m || (!m[1] && !m[2])) return "";
  const int = m[1].replace(/^0+(?=\d)/, "").slice(0, 8) || "0";
  const dec = (m[2] || "").slice(0, 3);
  return dec ? `${int}.${dec}` : int;
}
/** 적은 글자 → 단가 글자(원 단위, 10자리). '12,000원' · 전각 숫자도 받고 소수점 아래는 버려요 */
export const priceText = (raw: string): string => raw.normalize("NFKC").split(".")[0].replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 10);
/** 정수 자릿수 한도(수량 · 단가) */
export const INT_MAX = { qty: 8, price: 10 } as const;
/** 한도보다 긴 숫자인지. 예전에는 1,000,000,000,000,000 을 적으면 말없이 앞 10자리(1,000,000,000)만 남았어요 → 화면이 앞 값을 두고 알려요 */
export const tooLong = (raw: string, kind: keyof typeof INT_MAX): boolean => raw.normalize("NFKC").split(".")[0].replace(/\D/g, "").replace(/^0+/, "").length > INT_MAX[kind];
export const commas = (s: string | number): string => { const [i, d] = String(s).split("."); return i.replace(/\B(?=(\d{3})+$)/g, ",") + (d ? "." + d : ""); };
export const won = (n: number): string => (n < 0 ? "-" : "") + commas(Math.abs(n));
/** 사업자등록번호: 숫자 10자리를 000-00-00000 으로. 자리가 모자라면 적은 만큼만 */
export function bizNoText(raw: string): string {
  const d = raw.normalize("NFKC").replace(/\D/g, "").slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 5), d.slice(5)].filter(Boolean).join("-");
}
/** 사업자등록번호 끝자리 확인(국세청 검증 규칙). 빈칸은 맞는 것으로 봐요 */
export function bizNoOk(raw: string): boolean {
  const d = raw.replace(/\D/g, "");
  if (!d) return true;
  if (d.length !== 10) return false;
  const n = [...d].map(Number);
  const s = [1, 3, 7, 1, 3, 7, 1, 3, 5].reduce((a, w, i) => a + w * n[i], 0) + Math.floor((n[8] * 5) / 10);
  return (10 - (s % 10)) % 10 === n[9];
}

/* ───── 금액 ───── */
export interface Line { supply: number; tax: number; total: number }
/** 줄마다 원 단위로 정한 뒤 더해요 — 표의 줄 합과 합계가 어긋나지 않게. 0.1·1.1 을 곱하지 않고 정수로 나눠요(소수 오차) */
export function lineOf(it: Item, vat: VatMode): Line {
  const [i, d = ""] = (it.qty || "0").split(".");
  const milli = BigInt((i || "0") + d.padEnd(3, "0"));
  const amount = Number((milli * BigInt(it.price || "0") + 500n) / 1000n);
  const s = it.off ? -1 : 1;
  let supply = amount, tax = 0;
  if (vat === "add") tax = Math.round(amount / 10);
  if (vat === "incl") { supply = Math.round((amount * 10) / 11); tax = amount - supply; }
  return { supply: s * supply + 0, tax: s * tax + 0, total: s * (supply + tax) + 0 };
}
export function sumOf(items: Item[], vat: VatMode): Line {
  return items.map((it) => lineOf(it, vat)).reduce((a, b) => ({ supply: a.supply + b.supply, tax: a.tax + b.tax, total: a.total + b.total }), { supply: 0, tax: 0, total: 0 });
}
/** 1234000 → '일백이십삼만사천' (금액 문서에서 쓰는 대로 앞의 '일'도 적어요) */
export function koreanNumber(n: number): string {
  if (!n) return "영";
  const D = "영일이삼사오육칠팔구", U = ["", "십", "백", "천"], G = ["", "만", "억", "조", "경", "해", "자"];
  let out = "", v = Math.abs(n);
  for (let g = 0; v > 0; g++, v = Math.floor(v / 10000)) {
    let part = "", q = v % 10000;
    for (let u = 0; q > 0; u++, q = Math.floor(q / 10)) if (q % 10) part = D[q % 10] + U[u] + part;
    if (part) out = part + G[g] + out;
  }
  return (n < 0 ? "마이너스 " : "") + out;
}

/* ───── 저장한 것 읽기 ───── */
const str = (v: unknown, max = 1000): string => (typeof v === "string" ? v.slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
function fill<T extends object>(base: T, raw: unknown): T {
  const r = obj(raw);
  return Object.fromEntries(Object.keys(base).map((k) => [k, str(r[k], 200)])) as T;
}
export const readSupplier = (raw: unknown): Supplier => fill(emptySupplier(), raw);
/** 지금 내 정보에 이 문서에서 고친 칸만 옮겨요(나머지 칸은 그대로) */
export const mergeSupplier = (now: Supplier, doc: Supplier, keys: readonly (keyof Supplier)[]): Supplier =>
  ({ ...now, ...Object.fromEntries(keys.map((k) => [k, doc[k]])) });
/** 저장소의 값이 깨졌거나 옛 모양이어도 화면이 멈추지 않게 모양을 맞춰요. 문서가 아니면 null */
export function readEst(raw: unknown): Est | null {
  const r = obj(raw);
  if (typeof r.id !== "string" || !r.id || !Array.isArray(r.items)) return null;
  const items = r.items.slice(0, MAX_ITEMS).map((x) => { const i = obj(x); return { name: str(i.name, 100), spec: str(i.spec, 50), note: str(i.note, 50), qty: qtyText(str(i.qty)), price: priceText(str(i.price)), off: i.off === true }; });
  return {
    id: r.id, type: r.type === "statement" ? "statement" : "quote", no: str(r.no, 40),
    date: /^\d{4}-\d\d-\d\d$/.test(str(r.date)) ? str(r.date) : "", valid: str(r.valid, 40), subject: str(r.subject, 80),
    me: readSupplier(r.me), to: fill(emptyBuyer(), r.to), items: items.length ? items : [emptyItem()],
    vat: r.vat === "incl" || r.vat === "none" ? r.vat : "add", memo: str(r.memo),
  };
}
export function readSaved(raw: string | null): Saved[] {
  let arr: unknown;
  try { arr = JSON.parse(raw || "[]"); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  return arr.flatMap((x) => { const o = obj(x), est = readEst(o.est); return est ? [{ est, at: Number(o.at) || 0 }] : []; });
}
/** 문서 번호: 날짜-차례(그날 저장한 것 다음 번호) */
export function nextNo(date: string, used: readonly string[]): string {
  const d = date.replace(/-/g, "");
  let n = 1;
  while (used.includes(`${d}-${n}`)) n++;
  return `${d}-${n}`;
}
export const dateLabel = (iso: string): string => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso); return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` : ""; };

/* ───── 쪽 배치 ───── */
export const PAGE_W = 595.28, PAGE_H = 841.89;
export type Op =
  | { t: "text"; s: string; x: number; y: number; size: number; bold?: boolean; align?: "left" | "center" | "right"; color?: string }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; w: number; color: string }
  | { t: "fill"; x: number; y: number; w: number; h: number; color: string };
/** 글 폭 재기(pt). 화면은 canvas measureText, 시험은 글자 수로 */
export type Measure = (s: string, size: number, bold: boolean) => number;

/** 폭에 맞춰 줄바꿈: 띄어쓰기에서 먼저, 긴 낱말은 글자에서 */
export function wrapText(s: string, width: number, fits: (part: string) => number): string[] {
  const out: string[] = [];
  for (const para of s.split(/\r?\n/)) {
    let line = "";
    for (const ch of para) {
      if (line && fits(line + ch) > width) {
        const sp = line.lastIndexOf(" ");
        if (ch !== " " && sp > 0) { out.push(line.slice(0, sp)); line = line.slice(sp + 1) + ch; }
        else { out.push(line.trimEnd()); line = ch === " " ? "" : ch; }
      } else line += ch;
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** 줄임표를 붙여 폭에 맞춰요. 글자(코드포인트) 단위로 빼서 이모지가 반으로 잘리지 않아요 */
export function ellipsis(s: string, fits: (t: string) => boolean): string {
  const a = [...s];
  while (a.length && !fits(a.join("") + "…")) a.pop();
  return a.join("") + "…";
}

const M = 36, W = PAGE_W - M * 2, BOTTOM = PAGE_H - 44;
const INK = "#16181d", SUB = "#5b6270", RULE = "#a9b0bb", HEAD = "#2b3a55", TINT = "#eef1f6";
const ROW = 21, LINE = 11.5;

export function layoutEst(e: Est, measure: Measure): Op[][] {
  const pages: Op[][] = [[]];
  let ops = pages[0], y = M;
  const text = (s: string, x: number, yy: number, size: number, o: { bold?: boolean; align?: "left" | "center" | "right"; color?: string } = {}) => { if (s) ops.push({ t: "text", s, x, y: yy, size, ...o }); };
  const line = (x1: number, y1: number, x2: number, y2: number, w = 0.6, color = RULE) => ops.push({ t: "line", x1, y1, x2, y2, w, color });
  const box = (x: number, yy: number, w: number, h: number, color: string) => ops.push({ t: "fill", x, y: yy, w, h, color });
  /** 칸 안에 글: 넘치면 글자를 줄이고, 그래도 넘치면 maxLines 줄로(칸이 높으면 한 줄 더). 마지막엔 줄임표. full 은 금액·수량 — 숫자가 잘리면 다른 금액이 되니 끝까지 줄여요 */
  function cell(s: string, x: number, yy: number, w: number, h: number, o: { size?: number; bold?: boolean; align?: "left" | "center" | "right"; color?: string; lines?: number; full?: boolean } = {}): void {
    if (!s) return;
    const pad = 5, inner = w - pad * 2, bold = !!o.bold;
    let max = o.lines ?? 1;
    let size = o.size ?? 9, ls: string[] = [];
    for (; ; size -= 0.5) {
      ls = wrapText(s, inner, (p) => measure(p, size, bold));
      if (ls.length <= max || size <= (o.full ? 2.5 : 6)) break;
    }
    if (ls.length > max && max > 1 && h >= (max + 1) * size * 1.25) max++;
    if (ls.length > max) {
      ls = ls.slice(0, max);
      ls[max - 1] = ellipsis(ls[max - 1], (t) => measure(t, size, bold) <= inner);
    }
    const lh = size * 1.25, ax = o.align === "center" ? x + w / 2 : o.align === "right" ? x + w - pad : x + pad;
    ls.forEach((l, i) => text(l, ax, yy + h / 2 + (i - (ls.length - 1) / 2) * lh, size, { bold, align: o.align, color: o.color }));
  }
  /** 이름표 붙은 표: rows 의 한 줄은 [이름, 값] 한 쌍이나 두 쌍 */
  function partyBox(x: number, yy: number, w: number, side: string, p: Party, seal: boolean, person = ""): number {
    const sideW = 20, lab = 46, h = 24, rows: [string, string][][] = [
      [["등록번호", p.bizNo]], [["상호", p.name], ["성명", p.ceo]], [["주소", p.addr]], [["업태", p.biz], ["종목", p.kind]], person ? [["담당", person], ["전화", p.tel]] : [["전화", p.tel]],
    ];
    const H = h * rows.length;
    box(x, yy, sideW, H, HEAD);
    const step = Math.min(16, (H - 16) / side.length);
    [...side].forEach((c, i) => text(c, x + sideW / 2, yy + H / 2 + (i - (side.length - 1) / 2) * step, 9.5, { bold: true, align: "center", color: "#ffffff" }));
    rows.forEach((r, i) => {
      const ry = yy + i * h, x0 = x + sideW, full = w - sideW;
      const lefts = r.length === 1 ? [[x0, full]] : [[x0, full * 0.54], [x0 + full * 0.54, full * 0.46]];
      r.forEach(([k, v], j) => {
        const [cx, cw] = lefts[j], lw = j ? 34 : lab;
        box(cx, ry, lw, h, TINT);
        cell(k, cx, ry, lw, h, { size: 8.5, align: "center", color: SUB });
        const mark = seal && k === "성명";
        cell(v, cx + lw, ry, cw - lw - (mark ? 18 : 0), h, { size: k === "등록번호" ? 10.5 : 9, bold: k === "등록번호" || k === "상호", lines: k === "등록번호" ? 1 : 2 });
        if (mark) text("(인)", cx + cw - 5, ry + h / 2, 8, { align: "right", color: SUB });
        if (j) line(cx, ry, cx, ry + h);
      });
      if (i) line(x0, ry, x + w, ry);
    });
    line(x, yy, x + w, yy, 1, HEAD); line(x, yy + H, x + w, yy + H, 1, HEAD);
    line(x + w, yy, x + w, yy + H); line(x, yy, x, yy + H);
    return H;
  }

  const quote = e.type === "quote", title = TITLES[e.type], sum = sumOf(e.items, e.vat);
  text([...title].join("  "), PAGE_W / 2, y + 16, 25, { bold: true, align: "center" });
  y += 46;
  const meta = [e.no && `문서번호 ${e.no}`, !quote && e.date && `거래일 ${dateLabel(e.date)}`].filter(Boolean).join("   ·   ");
  text(meta, M + W, y, 9, { align: "right", color: SUB });
  y += 12;

  if (quote) {
    const lw = 222, rx = M + lw + 16, rw = W - lw - 16;
    const H = partyBox(rx, y, rw, "공급자", e.me, true);
    const to = (e.to.name || "") + (e.to.name ? " 귀하" : "귀하");
    cell(to, M - 5, y, lw + 5, 32, { size: 15, bold: true, lines: 2, align: e.to.name ? "left" : "right" });
    line(M, y + 34, M + lw, y + 34, 1, HEAD);
    const info: [string, string][] = ([["견적일", dateLabel(e.date)], ["유효기간", e.valid], ["건명", e.subject], ["담당", [e.to.person, e.to.tel].filter(Boolean).join(" · ")]] as [string, string][]).filter(([, v]) => v);
    // 건명은 80자까지 적을 수 있어요. 한 줄로 두면 깨알 글씨로 줄고도 잘려서, 길면 네 줄까지 바꾸고 아래 칸을 밀어요
    let iy = y + 40;
    for (const [k, v] of info) {
      const n = k === "건명" ? Math.min(4, wrapText(v, lw - 54, (p) => measure(p, 9.5, false)).length) : 1;
      const h = 16 + (n - 1) * 9.5 * 1.25;
      text(k, M, iy + 8, 9, { color: SUB });
      cell(v, M + 44, iy, lw - 44, h, { size: 9.5, lines: n });
      iy += h + 1;
    }
    y += Math.max(H, iy - y) + 12;
    text("아래와 같이 견적합니다.", M, y + 4, 9.5);
    y += 16;
  } else {
    const w = (W - 9) / 2;
    y += Math.max(partyBox(M, y, w, "공급자", e.me, true), partyBox(M + w + 9, y, w, "공급받는자", e.to, false, e.to.person)) + 12;
    if (e.subject) { text("건명", M, y + 4, 9, { color: SUB }); cell(e.subject, M + 24, y - 4, W - 24, 16, { size: 9.5 }); y += 18; }
  }

  // 합계 띠
  box(M, y, W, 32, TINT);
  line(M, y, M + W, y, 1, HEAD); line(M, y + 32, M + W, y + 32, 1, HEAD);
  cell("합계금액", M, y, 64, 32, { size: 10, bold: true, align: "center" });
  cell(`일금 ${koreanNumber(sum.total)}원정`, M + 66, y, 270, 32, { size: 11, bold: true, lines: 2, full: true });
  cell(`₩${won(sum.total)}`, M + 336, y, W - 336 - 66, 32, { size: 13, bold: true, align: "right", full: true });
  cell(e.vat === "none" ? "부가세 없음" : "부가세 포함", M + W - 68, y, 68, 32, { size: 8.5, align: "right", color: SUB });
  y += 42;

  // 품목 표
  const tax = e.vat !== "none";
  const cols: { k: string; w: number; align: "left" | "center" | "right" }[] = [
    { k: "No", w: 24, align: "center" }, { k: "품목", w: tax ? 142 : 194, align: "left" }, { k: "규격", w: 68, align: "left" }, { k: "수량", w: 42, align: "right" },
    { k: e.vat === "incl" ? "단가(부가세 포함)" : "단가", w: 66, align: "right" }, { k: tax ? "공급가액" : "금액", w: 72, align: "right" },
    ...(tax ? [{ k: "세액", w: 58, align: "right" as const }] : []), { k: "비고", w: 0, align: "left" },
  ];
  cols[cols.length - 1].w = W - cols.reduce((a, c) => a + c.w, 0);
  const xs = cols.map((_, i) => M + cols.slice(0, i).reduce((a, c) => a + c.w, 0));
  let top = 0;
  const head = () => {
    top = y;
    box(M, y, W, ROW, HEAD);
    cols.forEach((c, i) => cell(c.k, xs[i], y, c.w, ROW, { size: 9, bold: true, align: "center", color: "#ffffff" }));
    y += ROW;
  };
  /** 지금 쪽의 세로줄 */
  const close = (to: number) => { xs.slice(1).forEach((x) => line(x, top + ROW, x, to)); line(M, top, M, to); line(M + W, top, M + W, to); };
  const nextPage = () => { ops = []; pages.push(ops); y = M; text([title, e.no].filter(Boolean).join(" "), M, y + 4, 9, { color: SUB }); y += 16; };
  head();
  const rows = e.items.filter(itemFilled);
  const S = 9;
  rows.forEach((it, n) => {
    const l = lineOf(it, e.vat), wrap = (s: string, c: number) => wrapText(s.trim(), cols[c].w - 10, (p) => measure(p, S, false));
    const last = cols.length - 1, texts: Record<number, string[]> = { 1: wrap(it.name, 1), 2: wrap(it.spec, 2), [last]: wrap(it.note, last) };
    const h = Math.max(ROW, Math.max(...Object.values(texts).map((a) => a.length)) * LINE + 9.5);
    if (y + h > BOTTOM) { close(y); nextPage(); head(); }
    for (const [c, ls] of Object.entries(texts)) ls.forEach((s, i) => text(s, xs[Number(c)] + 5, y + h / 2 + (i - (ls.length - 1) / 2) * LINE, S));
    const num = (c: number, s: string) => cell(s, xs[c], y, cols[c].w, h, { size: S, align: cols[c].align, full: true });
    num(0, String(n + 1)); num(3, it.price || it.qty !== "1" ? commas(it.qty) : ""); num(4, it.price ? (it.off ? "-" : "") + commas(it.price) : "");
    if (it.price) { num(5, won(l.supply)); if (tax) num(6, won(l.tax)); }
    y += h;
    line(M, y, M + W, y);
  });
  // 한 쪽짜리는 빈 줄을 채워 표 높이를 맞춰요
  if (pages.length === 1) for (let i = rows.length; i < 10 && y + ROW < BOTTOM - 150; i++) { y += ROW; line(M, y, M + W, y); }
  // 합계 줄(마지막 쪽)
  if (y + ROW > BOTTOM) { close(y); nextPage(); head(); }
  close(y);
  box(M, y, W, ROW + 2, TINT);
  cell("합계", M, y, xs[5] - M, ROW + 2, { size: 9.5, bold: true, align: "center" });
  cell(won(sum.supply), xs[5], y, cols[5].w, ROW + 2, { size: S, bold: true, align: "right", full: true });
  if (tax) cell(won(sum.tax), xs[6], y, cols[6].w, ROW + 2, { size: S, bold: true, align: "right", full: true });
  xs.slice(5).forEach((x) => line(x, y, x, y + ROW + 2));
  line(M, y, M, y + ROW + 2); line(M + W, y, M + W, y + ROW + 2);
  line(M, y, M + W, y, 1, HEAD); y += ROW + 2; line(M, y, M + W, y, 1, HEAD);
  y += 14;

  // 메모 · 계좌
  const memo = [e.me.bank.trim() && `입금 계좌: ${e.me.bank.trim()}`, e.memo.trim()].filter(Boolean).join("\n");
  if (memo) {
    const ls = wrapText(memo, W - 70, (p) => measure(p, 9.5, false));
    if (y + 20 > BOTTOM) nextPage();
    text("비고", M + 4, y + 8, 9.5, { bold: true, color: SUB });
    for (const s of ls) { if (y + 14 > BOTTOM) nextPage(); text(s, M + 62, y + 8, 9.5); y += 14; }
    y += 10;
  }
  if (!quote) {
    if (y + 30 > BOTTOM) nextPage();
    text("인수자", M + W - 190, y + 16, 10, { color: SUB });
    text("(인)", M + W, y + 16, 9, { align: "right", color: SUB });
    line(M + W - 190, y + 28, M + W, y + 28);
  }
  if (pages.length > 1) pages.forEach((p, i) => p.push({ t: "text", s: `${i + 1} / ${pages.length}`, x: PAGE_W / 2, y: PAGE_H - 24, size: 8.5, align: "center", color: SUB }));
  return pages;
}
