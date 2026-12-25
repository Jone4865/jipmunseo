// PDF → 이미지: 쪽마다 JPG 한 장(고도화 12-22). 사진만 받는 신청 화면·카톡에 PDF 서류를 낼 때 써요.
// 그리기는 PDF.js(ui.ts renderPdfPage — 용량 줄이기의 '쪽을 통째로 이미지로'와 같은 길), 여러 장은 ZIP(라이브러리도 그대로)이에요.
import { h, stickyActions, icon, ICONS, dropzone, progress, alertBox, errMsg, resultItem, seg, filterFiles, LIMITS, openPdfjs, renderPdfPage, canvasToBlob, thumbRenderer, makeZip, focusIfLost, once, toast, IS_IOS, PdfPasswordError, type ThumbRenderer } from "./ui.js";
import { holdTaps } from "./tap.js";
import { formatSize, parseRanges, rangesToSet, formatRanges, outName, pageImageNames, printAllowed, PDF_NO_PRINT } from "./lib.js";
import { maxExportPages, type HwpDpi } from "./hwp-lib.js";
import { mayShare, shareFiles } from "./hwp-export-ui.js";
import type { PdfjsDocument } from "./vendor.js";
import type { Mounted } from "./app.js";

interface Open { file: File; doc: PdfjsDocument; pages: number; renderer: ThumbRenderer; locked: boolean }
const DPI_HINT: Record<HwpDpi, string> = {
  150: "화면에서 읽고 올리기에 알맞아요(A4 한 쪽이 약 1240×1754px).",
  200: "작은 글씨가 많은 서류에 좋아요(A4 한 쪽이 약 1654×2339px).",
  300: "다시 인쇄할 때 써요. 파일이 커져요(A4 한 쪽이 약 2480×3508px).",
};
const JPG_QUALITY = 0.9;
/** 결과 줄로 하나씩 보여 주는 장수. 넘으면 ZIP 에만 있어요 */
const SHOW_MAX = 30;

export function mountPdfToImg(root: HTMLElement): Mounted {
  let cur: Open | null = null;
  let sel = new Set<number>();
  let dpi: HwpDpi = 150;
  let gen = 0; // 파일을 바꾸거나 도구를 떠나면 올려요 — 진행 중이던 열기·만들기의 결과를 버려요
  let busy = false;
  const err = alertBox();
  const prog = progress(() => { stale(); toast("만들던 것을 취소했어요"); focusIfLost(go); });
  const out = h("div");
  const dz = dropzone({ accept: "application/pdf,.pdf", multiple: false, title: "이미지로 바꿀 PDF 하나를 끌어다 놓으세요", sub: "또는 눌러서 고르기", onFiles: (f) => load(f[0]) });
  /* 암호 칸: 한글 문서 뷰어와 같은 모양. <form> 으로 감싸지 않아요(Enter 는 keydown) */
  let waiting: File | null = null;
  const pwIn = h("input", { class: "input", type: "password", autocomplete: "new-password", "aria-label": "PDF 암호", spellcheck: "false", autocapitalize: "off" });
  const pwBad = h("p", { class: "hint bad", hidden: true, role: "alert" }, "암호가 맞지 않아요. 다시 넣어 주세요.");
  const pwBtn = h("button", { type: "button", class: "btn primary", onclick: () => submitPw() }, "열기");
  pwIn.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submitPw(); } });
  const pwName = h("b", { style: "color:var(--ink)" });
  const pwPanel = h("div", { class: "panel hwp-pw", hidden: true },
    h("div", { class: "panel-head" }, h("div", { class: "muted" }, pwName), h("button", { type: "button", class: "btn ghost sm", onclick: () => { reset(); holdTaps(); focusIfLost(dz); } }, "다른 PDF")),
    h("p", { style: "margin:0 0 10px" }, "암호가 걸린 PDF예요. 열 때 쓰는 암호를 넣어 주세요."),
    h("div", { class: "hwp-pw-row" }, pwIn, pwBtn), pwBad,
    h("p", { class: "hint" }, "암호는 PDF를 여는 데만 쓰고 저장하지 않아요."));
  function askPw(file: File, wrong: boolean): void {
    waiting = file; dz.hidden = true; pwPanel.hidden = false; pwName.textContent = file.name;
    pwBad.textContent = "암호가 맞지 않아요. 다시 넣어 주세요."; pwBad.hidden = !wrong; pwIn.value = ""; pwBtn.disabled = false; pwIn.focus();
  }
  function submitPw(): void {
    const pw = pwIn.value;
    if (!pw || !waiting || pwBtn.disabled) { if (!pw) { pwBad.textContent = "암호를 넣어 주세요."; pwBad.hidden = false; } pwIn.focus(); return; }
    pwBtn.disabled = true; pwBad.hidden = true;
    void open(waiting, pw);
  }
  const fileLine = h("div", { class: "muted", tabindex: "-1" });
  const dpiHint = h("div", { class: "hint" }, DPI_HINT[dpi]);
  const dpiSeg = seg<HwpDpi>([{ value: 150, label: "보통" }, { value: 200, label: "선명하게" }, { value: 300, label: "인쇄용" }], dpi, (v) => { dpi = v; dpiHint.textContent = DPI_HINT[v]; stale(); });
  const rangeIn = h("input", { class: "input", type: "text", inputmode: "text", placeholder: "예) 1-3, 5 (썸네일을 눌러도 돼요)", "aria-label": "이미지로 바꿀 쪽", autocomplete: "off" });
  const rangeHint = h("div", { class: "hint" });
  let badRange = false;
  const selInfo = h("span", { class: "muted" });
  const all = () => new Set([...Array(cur?.pages ?? 0).keys()]);
  const grid = h("div", { class: "thumbs" });
  const go = h("button", { type: "button", class: "btn primary big", onclick: run }, "이미지로 바꾸기");
  const rangeOpt = h("div", { class: "opt" }, h("span", { class: "lbl" }, "바꿀 쪽"), rangeIn, rangeHint);
  const pagesPanel = h("div", { class: "panel" },
    h("div", { class: "panel-head" }, h("h2", {}, "페이지"), h("div", { class: "row" }, selInfo,
      h("button", { type: "button", class: "btn sm", onclick: () => { sel = all(); syncSel(true); } }, "전체 선택"),
      h("button", { type: "button", class: "btn sm", onclick: () => { sel.clear(); syncSel(true); } }, "선택 해제"))), grid);
  const work = h("div", { hidden: true },
    h("div", { class: "panel" },
      h("div", { class: "panel-head" }, fileLine, h("button", { type: "button", class: "btn ghost sm", onclick: () => { reset(); holdTaps(); focusIfLost(dz); } }, "다른 PDF")),
      h("div", { class: "opts" }, h("div", { class: "opt" }, h("span", { class: "lbl" }, "선명도"), dpiSeg, dpiHint), rangeOpt)),
    pagesPanel, stickyActions(go));
  root.append(dz, err.el, pwPanel, work, prog.el, out);

  rangeIn.addEventListener("input", () => {
    if (!cur) return;
    badRange = false; rangeHint.className = "hint";
    try { sel = new Set(rangeIn.value.trim() ? rangesToSet(parseRanges(rangeIn.value, cur.pages)) : []); }
    catch (e) { badRange = true; rangeHint.className = "hint bad"; rangeHint.textContent = errMsg(e); }
    syncSel(false);
  });

  /** 설정이 바뀌면 지난 결과는 지금 설정과 달라요 — 만들던 것도 버려요 */
  function stale(): void { if (busy) { gen++; busy = false; prog.hide(); } out.replaceChildren(); err.hide(); update(); }
  function syncSel(writeInput: boolean): void {
    if (writeInput) { rangeIn.value = formatRanges([...sel]); badRange = false; rangeHint.className = "hint"; }
    grid.querySelectorAll<HTMLElement>(".thumb").forEach((c) => { const on = sel.has(Number(c.dataset.i)); c.classList.toggle("sel", on); c.setAttribute("aria-checked", String(on)); });
    stale();
  }
  function update(): void {
    if (!cur) return;
    const n = sel.size, max = maxExportPages(dpi, IS_IOS);
    selInfo.textContent = `${n}쪽 고름`;
    if (!badRange) rangeHint.textContent = n > max ? `이 선명도로는 한 번에 ${max}쪽까지예요. 쪽을 나눠서 바꿔 주세요.` : "모든 쪽이 골라져 있어요. 필요한 쪽만 남겨도 돼요.";
    if (!badRange && n <= max && n < cur.pages) rangeHint.textContent = "썸네일을 누르거나 쪽 번호를 적어서 골라요.";
    if (!badRange) rangeHint.className = n > max ? "hint bad" : "hint";
    go.disabled = busy || badRange || !n || n > max;
    go.textContent = badRange ? "쪽 번호를 고쳐 주세요" : !n ? "페이지를 골라 주세요" : n > max ? `${max}쪽까지만 골라 주세요` : `${n}쪽을 JPG로 바꾸기`;
  }
  function reset(): void {
    gen++; busy = false; prog.hide();
    if (cur) { cur.renderer.destroy(); cur.doc.destroy?.(); cur = null; }
    sel.clear(); out.replaceChildren(); err.hide(); grid.replaceChildren();
    work.hidden = true; pwPanel.hidden = true; pwIn.value = ""; waiting = null; dz.hidden = false; rangeIn.value = ""; badRange = false;
  }
  async function load(file: File): Promise<void> {
    err.hide(); out.replaceChildren();
    if (!filterFiles([file], ["pdf"], LIMITS.pdfFile, (m) => err.show(m)).length) return;
    reset();
    await open(file);
  }
  async function open(file: File, password?: string): Promise<void> {
    const g = gen;
    try {
      prog.set(null, "PDF 여는 중…");
      const doc = await openPdfjs(await file.arrayBuffer(), password);
      const allowed = !password || printAllowed(await doc.getPermissions());
      if (g !== gen || !allowed) { doc.destroy?.(); if (g !== gen) return; throw new Error(PDF_NO_PRINT); }
      pwPanel.hidden = true; pwIn.value = ""; waiting = null;
      cur = { file, doc, pages: doc.numPages, renderer: thumbRenderer(doc), locked: !!password };
      const { renderer, pages } = cur;
      dz.hidden = true; work.hidden = false;
      fileLine.replaceChildren(h("b", { style: "color:var(--ink)" }, file.name), ` · ${pages}쪽 · ${formatSize(file.size)}`);
      // 한 쪽짜리는 고를 게 없어요
      rangeOpt.hidden = pagesPanel.hidden = pages === 1;
      grid.replaceChildren(...Array.from({ length: pages }, (_, i) => {
        const box = h("div", { class: "tbox", dataset: { page: i } }, h("div", { class: "ph" }));
        const toggle = () => { if (sel.has(i)) sel.delete(i); else sel.add(i); syncSel(true); };
        const card = h("div", { class: "thumb selectable", dataset: { i }, role: "checkbox", "aria-checked": "true", tabindex: "0", "aria-label": `${i + 1}쪽`, onclick: toggle },
          h("span", { class: "check", html: ICONS.check }), box, h("div", { class: "tlabel" }, h("b", {}, `${i + 1}쪽`)));
        card.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); } });
        renderer.observe(box);
        return card;
      }));
      sel = all(); syncSel(true);
      focusIfLost(fileLine);
      prog.hide();
    } catch (e) {
      if (g !== gen) return;
      if (e instanceof PdfPasswordError) { prog.hide(); askPw(file, e.wrong); return; }
      reset(); err.show(errMsg(e));
    }
  }

  async function run(): Promise<void> {
    if (!cur || busy) return;
    err.hide(); out.replaceChildren();
    const g = gen, { file, doc, pages, locked } = cur, list = [...sel].sort((a, b) => a - b), at = dpi;
    busy = true; prog.canStop(true); update();
    try {
      const names = pageImageNames(file.name, list, pages);
      const items: { name: string; blob: Blob }[] = [];
      for (let i = 0; i < list.length; i++) {
        prog.set(i / list.length * 0.95, `${i + 1}/${list.length}쪽 그리는 중…`);
        const r = await renderPdfPage(doc, list[i], at);
        const blob = await canvasToBlob(r.canvas, "image/jpeg", JPG_QUALITY);
        r.canvas.width = r.canvas.height = 0;
        if (g !== gen) return;
        items.push({ name: names[i], blob });
      }
      const box = h("div", { class: "result", id: "result" }, h("h2", {}, icon("ok"), items.length === 1 ? "JPG 한 장으로 바꿨어요" : `JPG ${items.length}장으로 바꿨어요`));
      if (items.length > 1) {
        prog.set(0.97, "ZIP으로 묶는 중…");
        const zip = await makeZip(items);
        if (g !== gen) return;
        box.append(resultItem({ name: outName(file.name, "이미지", "zip"), blob: zip, extra: `JPG ${items.length}장 묶음` }));
      }
      if (locked) box.append(h("p", { class: "hint" }, "바꾼 JPG에는 암호가 걸려 있지 않아요. 다른 사람에게 보낼 때 주의해 주세요."));
      const send = shareable(items);
      if (send) box.append(h("div", { class: "row", style: "margin:10px 0" }, h("button", { type: "button", class: "btn", onclick: once(async () => {
        if (await shareFiles(send) === "failed") toast("공유하지 못했어요. 내려받아서 보내 주세요.");
      }) }, "카톡 등으로 보내기")));
      box.append(...items.slice(0, SHOW_MAX).map((it) => resultItem(it)));
      if (items.length > SHOW_MAX) box.append(h("p", { class: "hint" }, `나머지 ${items.length - SHOW_MAX}장은 ZIP에 들어 있어요.`));
      out.replaceChildren(box);
      box.querySelector<HTMLButtonElement>("button.primary")?.focus({ preventScroll: true });
    } catch (e) { if (g === gen) err.show(errMsg(e)); }
    finally { if (g === gen) { busy = false; prog.hide(); update(); } }
  }
  return { unmount: reset };
}

/** 공유 시트로 바로 보낼 수 있는 기기면 파일 목록, 아니면 null */
function shareable(items: { name: string; blob: Blob }[]): File[] | null {
  if (!mayShare(items.length)) return null;
  const files = items.map((x) => new File([x.blob], x.name, { type: "image/jpeg" }));
  try { return navigator.canShare({ files }) ? files : null; } catch { return null; }
}
