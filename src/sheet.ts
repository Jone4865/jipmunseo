// 문서 작성기(견적서 · 근로계약서 · 임금명세서)가 같이 쓰는 그리기: 그리기 목록(Op) → 캔버스 → 쪽 JPEG → PDF.
// 배치는 estimate-lib.ts · labor-lib.ts 가 만들고, 미리보기와 PDF 가 같은 목록을 그려요.
import { runPdf, canvasToBlob } from "./ui.js";
import { needsKoFont } from "./lib.js";
import { PAGE_W, PAGE_H, type Op } from "./estimate-lib.js";

const DPI = 200, JPG_Q = 0.92;
const FONT = '"JL Sans", "JL Sans Ko", -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

let measureCtx: CanvasRenderingContext2D | null = null;
const fontOf = (size: number, bold?: boolean) => `${bold ? 700 : 400} ${size}px ${FONT}`;
export function measure(s: string, size: number, bold: boolean): number {
  measureCtx ||= document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  // 작은 글자는 브라우저가 폭을 어림해서, 열 배로 재고 나눠요
  measureCtx.font = fontOf(size * 10, bold);
  return measureCtx.measureText(s).width / 10;
}
/** 쪽 하나를 캔버스에(scale = 1pt 가 몇 픽셀인지) */
export function paint(c: HTMLCanvasElement, ops: Op[], scale: number): void {
  c.width = Math.round(PAGE_W * scale); c.height = Math.round(PAGE_H * scale);
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.textBaseline = "middle";
  for (const o of ops) {
    if (o.t === "fill") { g.fillStyle = o.color; g.fillRect(o.x, o.y, o.w, o.h); }
    else if (o.t === "line") { g.strokeStyle = o.color; g.lineWidth = o.w; g.beginPath(); g.moveTo(o.x1, o.y1); g.lineTo(o.x2, o.y2); g.stroke(); }
    else { g.font = fontOf(o.size, o.bold); g.fillStyle = o.color || "#16181d"; g.textAlign = o.align || "left"; g.fillText(o.s, o.x, o.y + o.size * 0.04); }
  }
}
let coreP: Promise<string | null> | null = null;
let fontKey = "";
/** 그릴 글자가 든 글꼴 파일을 받아요. 한글 더 파일은 첫 파일에 없는 글자가 있을 때만(tools-mask.ts 와 같은 방식) */
export async function ensureFont(pages: Op[][]): Promise<boolean> {
  const text = [...new Set(pages.flat().map((o) => (o.t === "text" ? o.s : "")).join(""))].sort().join("");
  if (!document.fonts || text === fontKey) return false;
  const core = await (coreP ||= import("./font-core.js").then((m) => m.JL_CORE, () => { coreP = null; return null; }));
  const fam = core !== null && !needsKoFont(text, core) ? ['"JL Sans"'] : ['"JL Sans"', '"JL Sans Ko"'];
  try { await Promise.all(fam.map((f) => document.fonts.load(`700 40px ${f}`, text))); fontKey = text; return true; }
  catch { return false; } // 못 받으면 기기 글꼴로 그려요. true 를 돌려주면 미리보기가 끝없이 다시 그려져요
}

/** 쪽마다 그려서 PDF 하나로. 그사이 칸이 바뀌면(stale) null */
export async function sheetPdf(pages: Op[][], stale: () => boolean): Promise<Uint8Array<ArrayBuffer> | null> {
  const made: { bytes: Uint8Array<ArrayBuffer>; wPt: number; hPt: number }[] = [];
  for (const p of pages) {
    const c = document.createElement("canvas");
    paint(c, p, DPI / 72);
    const blob = await canvasToBlob(c, "image/jpeg", JPG_Q);
    c.width = c.height = 0;
    made.push({ bytes: new Uint8Array(await blob.arrayBuffer()), wPt: PAGE_W, hPt: PAGE_H });
    if (stale()) return null;
  }
  const { bytes } = await runPdf<{ bytes: Uint8Array<ArrayBuffer> }>("pages", { pages: made }, made.map((m) => m.bytes.buffer));
  return stale() ? null : bytes;
}
