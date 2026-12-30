// 공통 UI 조각 + 라이브러리 로더
import { ICONS } from "./icons.js";
import { formatSize, kindOf, moveItem, zipWriter, uniqueName, rowNews, pdfToolFailMessage, plainError, PDF_LOCKED } from "./lib.js";
import { vendorImport, type PdfjsModule, type PdfjsDocument, type HeicToModule, type FflateModule } from "./vendor.js";
import { holdTaps } from "./tap.js";

/* ───── DOM 도우미 ───── */
/** h() 속성: class · html · on<이벤트> · dataset · 그 밖의 속성(true 면 빈 값, null/false 면 생략) */
export type Attrs = Record<string, unknown>;
export type Kid = Node | string | number | null | undefined | false | Kid[];
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v as string;
    else if (k === "html") el.innerHTML = v as string;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : (v as string));
  }
  for (const kid of (kids as unknown[]).flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export { ICONS };
export const icon = (name: string) => h("span", { html: ICONS[name], style: "display:contents" });
/**
 * 글 속 화살표(→)를 집문서 화살표 아이콘으로: "이미지 → PDF" 처럼. 화면 읽기 프로그램·복사에는 숨긴 "→" 글자가 남아요.
 * deco: 꾸밈 화살표("알려 주세요 →")는 숨긴 글자 없이 아이콘만
 */
export function arrowed(text: string, deco = false): Kid[] {
  const out: Kid[] = [];
  text.split(/\s*→\s*/).forEach((part, i) => {
    if (i) out.push(h("span", { class: "arr", html: ICONS.arrow }), deco ? null : h("span", { class: "sr" }, "→"));
    if (part) out.push(part);
  });
  return out;
}
export function iconBtn(name: string, label: string, onClick: (e: MouseEvent) => void, extra = ""): HTMLButtonElement {
  return h("button", { type: "button", class: `icon-btn ${extra}`, title: label, "aria-label": label, html: ICONS[name], onclick: onClick });
}

let rowNameSeq = 0;
/**
 * 목록 줄의 단추('빼기'·'위로'·'내려받기'…)가 어느 파일·쪽의 것인지 화면 읽기에 들려줘요(aria-describedby → 그 줄의 이름).
 * 예전에는 파일 두 개를 넣고 Tab 으로 지나가면 '아래로, 빼기, 위로, 빼기'만 들려서 어느 파일을 빼는지 알 수 없었어요(QA 7바퀴).
 * 단추 이름(aria-label)은 그대로 둬요 — 다시 그린 뒤 같은 단추로 초점을 돌릴 때 이름으로 찾아요(rowAction).
 */
export function describeRow(row: HTMLElement, labelSel: string): void {
  const label = row.querySelector<HTMLElement>(labelSel);
  if (!label) return;
  label.id ||= `rowname-${++rowNameSeq}`;
  row.querySelectorAll("button").forEach((b) => b.setAttribute("aria-describedby", label.id));
}
export function describeRows(container: ParentNode, rowSel: string, labelSel: string): void {
  container.querySelectorAll<HTMLElement>(rowSel).forEach((row) => describeRow(row, labelSel));
}

/**
 * 목록 항목의 단추('위로'·'아래로'·'빼기'·돌리기)를 누르면 목록을 통째로 새로 그려서, 키보드로 누르면 초점이 페이지 맨 앞으로 빠졌어요.
 * 단추가 초점을 가진 채 눌렸으면(키보드·안드로이드) 다시 그린 뒤 옮긴 항목의 같은 단추로 초점을 돌려요.
 * 끝에 닿아 그 단추가 꺼졌으면 그 항목의 켜진 단추로, 지운 항목이면 그 자리에 온 항목으로.
 */
/** 목록 단추를 누른 뒤 줄이 옮겨졌거나 빠졌는지(같은 자리에 다른 줄이 왔는지) — 아니면 두 번 톡톡 거르기를 걸지 않아요 */
export const rowMoved = (from: number, to: number | null, countBefore: number, countAfter: number): boolean =>
  from < 0 || countBefore !== countAfter || (to !== null && to !== from);
export function rowAction(container: HTMLElement, rowSel: string, act: () => number | null): (e: MouseEvent) => void {
  return (e) => {
    const btn = e.currentTarget as HTMLElement | null;
    const had = !!btn && btn === document.activeElement;
    const label = btn?.getAttribute("aria-label") ?? "";
    const before = [...container.querySelectorAll(rowSel)];
    const from = btn ? before.findIndex((r) => r.contains(btn)) : -1;
    const to = slideRows(container, rowSel, act);
    // 줄이 옮겨지거나 빠지면 같은 자리로 다른 줄이 와요 — 두 번 톡톡의 두 번째 누름이 다음 파일까지 빼거나 되돌려 놓지 않게.
    // 돌리기처럼 줄이 제자리에 남으면 거르지 않아요 — 예전에는 '오른쪽으로 돌리기'를 빠르게 두 번 눌러도 90°만 돌았어요(버그 5차)
    // 거르는 건 그 목록 안의 누름만 — 목록 밖 '합치기'·'이름순'·바닥에 붙은 단추는 바로 받아요(QA 5바퀴)
    // 줄이 빠져 목록이 짧아지면 목록 밖의 것(합치기·쪽 크기·다른 도구 링크)이 누른 자리로 올라와요 — 누른 자리 둘레도 걸러요(버그 6차)
    const at = e.isTrusted && e.detail !== 0 ? { x: e.clientX, y: e.clientY } : null;
    if (rowMoved(from, to, before.length, container.querySelectorAll(rowSel).length)) holdTaps(undefined, container, at);
    const rows = container.querySelectorAll<HTMLElement>(rowSel);
    const name = from >= 0 ? before[from].querySelector(".fname")?.textContent ?? null : null;
    say(rowNews({ name, from, to, before: before.length, after: rows.length, rot: to === null ? null : rows[to]?.querySelector(".rot-badge")?.textContent ?? null }));
    if (!had || to === null) return;
    const row = rows[Math.max(0, Math.min(to, rows.length - 1))];
    if (!row) return;
    const btns = [...row.querySelectorAll<HTMLButtonElement>("button")].filter((b) => !b.disabled);
    (btns.find((b) => b.getAttribute("aria-label") === label) ?? btns[0])?.focus();
  };
}

/** 화면 읽기에만 들려줘요(index.html 의 #sr-status, 정중하게 읽는 자리). 같은 말을 거푸 해도 다시 읽게 비웠다가 넣어요 */
export function say(text: string): void {
  const el = document.getElementById("sr-status");
  if (!el || !text) return;
  el.textContent = "";
  setTimeout(() => { el.textContent = text; }, 60);
}

/**
 * 누른 단추가 숨거나 사라지면('다른 PDF'·'모두 지우기'로 작업 칸이 닫힘, 파일을 넣어 파일 넣는 곳이 숨음, '그만두기')
 * 초점이 문서 맨 앞으로 빠져서 탭 키를 처음부터 눌러야 했어요 → 초점을 잃었을 때만 to 로 옮겨요.
 * 마우스·손가락으로 누른 사람의 화면은 움직이지 않게(preventScroll)
 */
export function focusIfLost(to: HTMLElement | null | undefined): void {
  const a = document.activeElement;
  if (a && a !== document.body && a.isConnected && !(a as HTMLElement).closest("[hidden]")) return;
  if (to && to.isConnected && !to.closest("[hidden]")) to.focus({ preventScroll: true });
}
/**
 * 단추를 끄기 전에 그 단추에 초점이 있었으면 alt 로 옮겨요 — 꺼진 단추는 초점을 가질 수 없어서 마지막 '되돌리기'·끝 쪽의 '뒤 쪽'을
 * 키보드로 누르면 초점이 문서 맨 앞으로 빠졌어요
 */
export function setDisabledKeepingFocus(btn: HTMLButtonElement, off: boolean, alt: () => HTMLElement | null | undefined): void {
  const had = off && !btn.disabled && document.activeElement === btn;
  btn.disabled = off;
  if (had) alt()?.focus({ preventScroll: true });
}
/**
 * 내려받기·ZIP·보내기 단추를 빠르게 두 번 누르면 같은 파일이 두 번 받아졌고, 보내기는 첫 공유 창이 떠 있는 동안 두 번째가 실패해
 * '공유하지 못했어요'가 떴어요 → 일이 끝나고 1초까지는 다시 받지 않아요
 */
export function once<A extends unknown[]>(fn: (...a: A) => unknown, ms = 1000): (...a: A) => Promise<void> {
  let busy = false;
  return async (...a) => {
    if (busy) return;
    busy = true;
    try { await fn(...a); } finally { setTimeout(() => { busy = false; }, ms); }
  };
}

/**
 * 진행 표시·결과·펼친 칸이 화면 아래 밖에 생기면 보이게 내려요. 휴대폰에서 화면 맨 아래의 '만들기'·'내보내기'를 누르면
 * 진행 막대와 결과가 화면 밖에 생겨, 눌러도 아무 일이 없는 것처럼 보였어요. 이미 보이면 움직이지 않아요
 */
export function revealIfBelow(el: HTMLElement | null | undefined, block: ScrollLogicalPosition = "nearest"): void {
  if (!el || !el.isConnected || el.closest("[hidden]")) return;
  const r = el.getBoundingClientRect();
  if (r.top <= window.innerHeight - 48) return;
  const smooth = typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block, behavior: smooth ? "smooth" : "auto" });
}

/**
 * 결과를 보이게 굴릴 거리(px, 0이면 그대로). 결과 제목만 화면 끝에 걸치면 '내려받기'가 반쯤 잘려 있었어요(QA 12바퀴 —
 * 390×844 에서 HWP → Word 를 만들면 단추 46px 중 32px 만 보였어요) → 첫 내려받기 단추 아래까지 보이게, 제목은 화면 위로 넘기지 않아요
 */
export function resultScroll(resTop: number, btnBottom: number | null, viewH: number, pad = 16): number {
  const want = btnBottom !== null ? btnBottom - viewH + pad : resTop - viewH + 48;
  if (want <= 0) return 0;
  return Math.max(0, Math.min(Math.ceil(want), Math.floor(resTop - pad)));
}
export function revealResult(res: HTMLElement | null | undefined): void {
  if (!res || !res.isConnected || res.closest("[hidden]")) return;
  const btn = res.querySelector<HTMLElement>("button.primary");
  const dy = resultScroll(res.getBoundingClientRect().top, btn ? btn.getBoundingClientRect().bottom : null, window.innerHeight);
  if (!dy) return;
  const smooth = typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollBy({ top: dy, behavior: smooth ? "smooth" : "auto" });
}

/**
 * 목록 아래 '합치기'·'PDF 만들기'·'저장하기' 줄을 화면 아래에 붙여 둬요(QA 5바퀴). PDF 40개·사진 50장이면 목록이 6,000~7,500px 라
 * 넣은 뒤 단추까지 한참 내려야 했어요. 제자리가 화면 안이면 그냥 제자리에 있어요(position: sticky).
 * 붙어 있는 동안만 바탕을 깔아요(.stuck) — 아래 1px 을 화면 밖에 두고 다 보이는지로 알아요
 */
export function stickyActions(...kids: Kid[]): HTMLDivElement {
  const el = h("div", { class: "actions stick" }, ...kids);
  if (typeof IntersectionObserver === "function") {
    new IntersectionObserver(([e]) => {
      const stuck = e.intersectionRatio > 0 && e.intersectionRatio < 1 && e.boundingClientRect.bottom >= (e.rootBounds?.bottom ?? innerHeight) - 2;
      el.classList.toggle("stuck", stuck);
    }, { threshold: [0, 1] }).observe(el);
  }
  watchCover();
  return el;
}

/**
 * 좁은 화면에서는 미리보기가 긴 칸들 맨 아래에 있어서, 적은 게 서류에 어떻게 들어갔는지 보려면 끝까지 내렸다가 돌아와야 했어요(12-31).
 * 아래 줄의 단추로 그 미리보기를 화면 위에 펼쳐요. 손잡이를 아래로 끌거나 바깥 · 닫기 · Esc 로 닫아요. 넓은 화면은 옆에 늘 보여서 단추가 숨어요(CSS)
 */
export function previewButton(side: HTMLElement): HTMLButtonElement {
  const btn = h("button", { type: "button", class: "btn est-peek", "aria-label": "미리보기 열기", "aria-expanded": "false", onclick: () => (side.classList.contains("open") ? close() : open()) }, icon("page")) as HTMLButtonElement;
  const shade = h("div", { class: "est-shade", hidden: true, onclick: () => close() });
  const grip = h("div", { class: "est-grip" }, h("span", { "aria-hidden": "true" }), iconBtn("x", "미리보기 닫기", () => close()));
  side.prepend(grip);
  /** 펼친 동안 뒤의 칸들은 자판 · 화면 읽기가 닿지 않게 */
  const rest = (off: boolean) => [...(side.parentElement?.children ?? [])].forEach((x) => { if (x !== side && x !== shade) (x as HTMLElement).inert = off; });
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
  const wide = typeof matchMedia === "function" ? matchMedia("(min-width: 1000px)") : null;
  function open(): void {
    side.before(shade); rest(true);
    side.classList.add("open"); shade.hidden = false; side.scrollTop = 0; btn.setAttribute("aria-expanded", "true");
    document.documentElement.classList.add("peeking"); document.addEventListener("keydown", key); wide?.addEventListener("change", close);
    grip.querySelector("button")?.focus({ preventScroll: true });
  }
  function close(): void {
    if (!side.classList.contains("open")) return;
    side.classList.remove("open"); side.style.transform = ""; shade.hidden = true; btn.setAttribute("aria-expanded", "false");
    document.documentElement.classList.remove("peeking"); document.removeEventListener("keydown", key); wide?.removeEventListener("change", close);
    rest(false); btn.focus({ preventScroll: true });
  }
  let y0 = -1;
  grip.addEventListener("pointerdown", (e) => { if ((e.target as Element).closest("button")) return; y0 = e.clientY; grip.setPointerCapture(e.pointerId); side.classList.add("held"); });
  grip.addEventListener("pointermove", (e) => { if (y0 >= 0) side.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; });
  const up = (e: PointerEvent) => { if (y0 < 0) return; const far = e.type === "pointerup" && e.clientY - y0 > 90; y0 = -1; side.classList.remove("held"); if (far) close(); else side.style.transform = ""; };
  grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
  // 도구를 나가면 화면 잠금도 풀어요
  addEventListener("hashchange", () => close(), { once: true });
  return btn;
}

/** 키보드 초점이 아래에 붙은 단추 줄 밑에 숨었는지 — 숨은 만큼(+여유) 올려야 하는 픽셀, 아니면 0 */
export function coveredBy(el: { top: number; bottom: number }, bar: { top: number; bottom: number }, gap = 12): number {
  if (el.bottom <= bar.top || el.top >= bar.bottom) return 0;
  return Math.ceil(el.bottom - bar.top + gap);
}
/**
 * Tab 으로 옮긴 초점이 화면 아래에 붙은 단추 줄 밑으로 들어가 보이지 않았어요(버그 7차 — 합치기 5번째 줄 '위로'가 통째로,
 * 나누기 쪽 칸이 74px 가렸어요). 브라우저는 붙은 줄을 모르고 화면 맨 아래까지만 보여 줘서예요 → 가린 만큼 올려요.
 * 키보드 초점(:focus-visible)만 — 손가락·마우스로 누를 때 화면이 움직이면 두 번째 누름이 다른 것에 닿아요
 */
let coverWatch = false;
function watchCover(): void {
  if (coverWatch || typeof document === "undefined") return;
  coverWatch = true;
  document.addEventListener("focusin", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || !(t instanceof HTMLElement)) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== t || !t.matches(":focus-visible")) return;
      // HWP 보기는 '내보내기' 줄과 열린 칸의 만들기 줄, 붙는 줄이 둘이에요(QA 12바퀴) — 보이는 줄마다 재서 가장 많이 가린 만큼
      const bars = [...document.querySelectorAll<HTMLElement>(".actions.stick")].filter((b) => !b.closest("[hidden]"));
      if (!bars.length || bars.some((b) => b.contains(t))) return;
      const r = t.getBoundingClientRect();
      const dy = Math.max(0, ...bars.map((b) => coveredBy(r, b.getBoundingClientRect())));
      if (dy > 0) window.scrollBy(0, dy);
    });
  });
}

/* ───── 토스트 ───── */
let toastTimer: ReturnType<typeof setTimeout> | undefined;
/** 알림 자리: 화면 아래에 붙은 단추 줄이 있으면 그 위로 올려요 — 단추 글자를 가리지 않게(버그 5차 '알림이 고정 띠 위 단추를 덮음') */
export function toastBottom(stuckTop: number | null, viewH: number): string {
  return stuckTop === null ? "" : `${Math.max(24, Math.round(viewH - stuckTop + 10))}px`;
}
export function toast(msg: string): void {
  const t = document.getElementById("toast") as HTMLElement;
  const bar = [...document.querySelectorAll<HTMLElement>(".actions.stuck")].find((b) => !b.closest("[hidden]"));
  t.style.bottom = toastBottom(bar ? bar.getBoundingClientRect().top : null, innerHeight);
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ───── 드롭존 ───── */
// accept: input accept 문자열, filter(file) → true 면 받음. compact 는 파일이 들어온 뒤 작게.
export type Dropzone = HTMLDivElement & { setCompact(on: boolean, label?: string, count?: number): void };
/**
 * 손가락 화면(휴대폰·태블릿)에서는 끌어다 놓을 곳도, 붙여넣을 키도 없어서 '…을 끌어다 놓으세요 / 또는 눌러서 고르기'가 할 일을 가렸어요
 * → '…을 골라 주세요'로 바꾸고 '눌러서 고르기'·'붙여넣기도 돼요'는 빼요. 마우스 화면은 그대로예요.
 */
export function dropText(title: string, sub: string, touch: boolean): { title: string; sub: string } {
  if (!touch) return { title, sub };
  return {
    title: title.replace(/(?:여기에 )?끌어다 놓으세요$/, "골라 주세요"),
    sub: sub.replace(/^또는 눌러서 고르기(?: · )?/, "").replace(/ · 눌러서 고르기/, "").replace(/ · 붙여넣기(?:\(Ctrl\+V\))?도 돼요$/, ""),
  };
}
export const touchFirst = (): boolean => typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;

export function dropzone({ accept, multiple = true, title: title0, sub: sub0, onFiles }: { accept: string; multiple?: boolean; title: string; sub: string; onFiles: (files: File[]) => void }): Dropzone {
  const { title, sub } = dropText(title0, sub0, touchFirst());
  const input = h("input", { type: "file", accept, multiple: multiple || null, tabindex: "-1", "aria-hidden": "true" });
  const el = h("div", { class: "drop", tabindex: "0", role: "button", "aria-label": title },
    h("span", { html: ICONS.upload, style: "display:contents" }),
    h("div", { class: "drop-title" }, title),
    // 판 전체가 단추지만 눌러도 된다는 표시가 점선뿐이었어요 — 흰 알약을 보이게 둬요(꾸밈, 낭독기는 판 이름을 읽어요)
    h("span", { class: "drop-pick", "aria-hidden": "true" }, "파일 고르기"),
    sub ? h("div", { class: "drop-sub" }, sub) : null,
    input) as Dropzone;
  const pick = () => input.click();
  el.addEventListener("click", (e) => { if (e.target !== input) pick(); });
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  input.addEventListener("change", () => { const fs = [...(input.files as FileList)]; input.value = ""; if (fs.length) onFiles(fs); });
  let depth = 0;
  el.addEventListener("dragenter", (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; el.classList.add("over"); } });
  el.addEventListener("dragover", (e) => { if (hasFiles(e)) { e.preventDefault(); (e.dataTransfer as DataTransfer).dropEffect = "copy"; } });
  el.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) el.classList.remove("over"); });
  el.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; el.classList.remove("over");
    const fs = [...(e.dataTransfer as DataTransfer).files];
    if (!multiple && fs.length > 1) toast("한 번에 하나만 열 수 있어서 첫 파일만 열어요");
    if (fs.length) onFiles(multiple ? fs : fs.slice(0, 1));
  });
  let had = 0;
  el.setCompact = (on, label, count = 0) => {
    el.classList.toggle("compact", on);
    const name = on ? (label || "파일 더 넣기") : title;
    (el.querySelector(".drop-title") as HTMLElement).textContent = name;
    el.setAttribute("aria-label", name);
    if (count > had) say(`넣은 파일 ${count}개`);
    had = count;
  };
  return el;
}
const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types || [])].includes("Files");

/* ───── 진행 표시 ───── */
/** onStop 을 주면 옆에 '취소' 단추가 붙어요(만드는 동안만 보여요) */
export function progress(onStop?: () => void) {
  const fill = h("i");
  const bar = h("div", { class: "bar" }, fill);
  const text = h("div", { class: "ptext" });
  // 화면 읽기: 막대에 이름('진행 상황')과 지금 하는 일(aria-valuetext — '모델 받는 중… 12.3 / 56.1MB')을 붙여요
  const el = h("div", { class: "progress", hidden: true, role: "progressbar", "aria-label": "진행 상황", "aria-valuemin": "0", "aria-valuemax": "100" }, bar, text);
  const stopBtn = onStop ? h("button", { type: "button", class: "btn sm hwp-cancel", hidden: true, onclick: onStop }, "취소") : null;
  return {
    el: stopBtn ? h("div", { class: "hwp-progress" }, el, stopBtn) : el,
    /** 취소 단추를 보일지(파일을 여는 동안에는 숨겨요) */
    canStop(on: boolean) { if (stopBtn) stopBtn.hidden = !on; },
    set(frac?: number | null, msg?: string | null) {
      const was = el.hidden;
      el.hidden = false;
      if (was) revealIfBelow(el);
      const indet = frac == null;
      bar.classList.toggle("indet", indet);
      if (!indet) { const p = Math.round(Math.max(0, Math.min(1, frac)) * 100); fill.style.width = p + "%"; el.setAttribute("aria-valuenow", String(p)); }
      if (msg != null) { text.textContent = msg; el.setAttribute("aria-valuetext", msg); }
    },
    /**
     * 일이 끝나면 바로 숨겨요. 예전에는 '완료!'를 0.8초 더 보여 줬는데, 그 사이 결과가 진행 표시 밑에 먼저 나타났다가 숨는 순간
     * 80px 위로 올라가서, 바로 누른 '내려받기'가 빈 곳에 닿았어요(QA 5바퀴)
     */
    hide() { el.hidden = true; fill.style.width = "0"; if (stopBtn) stopBtn.hidden = true; },
  };
}
/**
 * 만드는 일 하나(극단 입력 12-22). 만드는 동안 파일이나 설정을 바꾸면 그 일은 버려요 — 예전에는 늦게 끝난 앞 파일의 내용이
 * 새로 연 파일의 이름으로 나왔고('one-줄임.pdf' 안에 앞 PDF), 지운 쪽이 든 채 '4쪽짜리로 저장했어요'라고 했어요.
 *   const live = job.start(); … await 뒤마다 if (!live()) return; … finally { if (live()) { job.end(); … } }
 */
export function makeJob(prog: ReturnType<typeof progress>) {
  let n = 0, busy = false;
  return {
    get busy() { return busy; },
    start(): () => boolean { const my = ++n; busy = true; prog.canStop(true); return () => my === n; },
    end(): void { busy = false; prog.hide(); },
    /** 하던 일을 버려요. 버린 일이 있으면 true */
    stop(): boolean {
      if (!busy) return false;
      n++; busy = false; prog.hide(); stopPdf();
      return true;
    },
  };
}
/** 취소 단추: 버리고, 다시 누를 수 있게 돌려놓고, 초점을 만들기 단추로 */
export function stopByHand(job: { stop(): boolean }, refresh: () => void, go: HTMLElement): void {
  if (!job.stop()) return;
  refresh(); toast("만들던 것을 취소했어요"); focusIfLost(go);
}

/* ───── 알림 ───── */
export function alertBox() {
  const el = h("div", { class: "alert", hidden: true, role: "alert" });
  return {
    el,
    show(msg: string, kind = "") {
      el.className = `alert ${kind}`; el.textContent = msg; el.hidden = false;
      // 쪽이 많으면 붙어 있는 만들기 단추를 아래쪽에서 누르는데 안내는 맨 위에 떠서, 아무 일도 없는 것처럼 보였어요(300쪽에서 화면 40장 위)
      // 진행 막대를 보이려고 부드럽게 내려가던 중이면 한 번에 멈추지 않아서(크롬), 보일 때까지 몇 번 더 봐요
      let left = 4;
      const reveal = () => {
        const r = el.getBoundingClientRect();
        if (!r.height || (r.bottom >= 0 && r.top <= innerHeight)) return;
        el.scrollIntoView({ block: "center" });
        if (--left) setTimeout(reveal, 80);
      };
      reveal();
    },
    hide() { el.hidden = true; },
  };
}
export const errMsg = plainError;

/* ───── 내려받기 ───── */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name, style: "display:none" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** 결과 줄이 담은 파일 — 결과 아래 '이어서' 줄(app.ts)이 다음 도구로 넘길 때 꺼내요 */
export const resultFiles = new WeakMap<HTMLElement, { name: string; blob: Blob }>();
/** 결과 한 줄: 이름, 크기, (부가정보), 내려받기 버튼 */
export function resultItem({ name, blob, extra, thumb }: { name: string; blob: Blob; extra?: Kid; thumb?: Node | null }): HTMLDivElement {
  const btn = h("button", { type: "button", class: "btn sm primary", onclick: once(() => download(blob, name)) }, icon("dl"), "내려받기");
  btn.dataset.name = name;
  const row = h("div", { class: "ritem" },
    thumb || null,
    h("div", { class: "fmeta" }, h("div", { class: "fname", title: name }, name), h("div", { class: "fsub" }, formatSize(blob.size), extra ? h("span", {}, " · ", extra) : null)),
    btn);
  resultFiles.set(row, { name, blob });
  describeRow(row, ".fname");
  return row;
}


/* ───── 끌어서 순서 바꾸기 ───── */
const calm = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** 목록 줄은 위에서 차례로 쌓고, 썸네일 칸은 원래 자리를 써요. 옮긴 뒤 순서(order)대로 줄마다 갈 자리 */
export interface Slot { x: number; y: number; w: number; h: number }
export function slotsAfter(slots: Slot[], order: number[]): Slot[] {
  const list = slots.every((s) => Math.abs(s.x - slots[0].x) < 2);
  if (!list) return order.map((_, at) => slots[at]);
  const gap = slots.length > 1 ? slots[1].y - slots[0].y - slots[0].h : 0;
  let y = slots[0].y;
  return order.map((i) => { const s = { ...slots[i], y }; y += s.h + gap; return s; });
}
/** 끌고 있는 것의 가운데에서 가장 가까운 자리 */
export function nearestSlot(slots: Slot[], cx: number, cy: number): number {
  let best = 0, min = Infinity;
  slots.forEach((s, i) => { const d = Math.hypot(s.x + s.w / 2 - cx, s.y + s.h / 2 - cy); if (d < min) { min = d; best = i; } });
  return best;
}
/**
 * 끌어서 순서 바꾸기(2026-12-31): 끄는 줄이 손끝을 따라오고 나머지는 비켜요. 예전 것(HTML5 끌기)은 파란 줄만 나오고 휴대폰에서는 되지 않았어요.
 * 마우스는 줄 어디나(단추 빼고), 손가락은 손잡이(.handle)에서만 시작해요 — 나머지 자리는 화면 스크롤 그대로.
 */
export function sortable(container: HTMLElement, itemSelector: string, onMove: (from: number, to: number) => void): void {
  interface Drag { id: number; el: HTMLElement; items: HTMLElement[]; from: number; to: number; slots: Slot[]; sx: number; sy: number; x: number; y: number; up: boolean; frame: number; bye: AbortController }
  let d: Drag | null = null;
  const watch = new MutationObserver(() => stop()); // 쪽수를 다 세어 목록이 새로 그려지면 들고 있던 줄이 없어져요
  const off = { get x() { return window.scrollX; }, get y() { return window.scrollY; } };
  function stop(): void {
    if (!d) return;
    const g = d; d = null;
    g.bye.abort(); cancelAnimationFrame(g.frame); watch.disconnect();
    container.classList.remove("sorting");
    g.items.forEach((x) => { x.classList.remove("dragging"); x.style.transform = ""; });
    if (container.hasPointerCapture(g.id)) container.releasePointerCapture(g.id);
  }
  function lift(g: Drag): void {
    g.up = true;
    g.slots = g.items.map((x) => { const r = x.getBoundingClientRect(); return { x: r.left + off.x, y: r.top + off.y, w: r.width, h: r.height }; });
    container.setPointerCapture(g.id);
    container.classList.add("sorting"); g.el.classList.add("dragging");
    watch.observe(container, { childList: true });
    g.frame = requestAnimationFrame(tick);
  }
  /** 화면 위아래 끝에 대고 있으면 천천히 넘겨요 */
  function tick(): void {
    if (!d) return;
    const v = d.y < 70 ? d.y - 70 : d.y > innerHeight - 110 ? d.y - innerHeight + 110 : 0;
    if (v) { const was = off.y; window.scrollBy(0, Math.max(-14, Math.min(14, v / 5))); if (off.y !== was) place(d); }
    d.frame = requestAnimationFrame(tick);
  }
  function place(g: Drag): void {
    const dx = g.x + off.x - g.sx, dy = g.y + off.y - g.sy, me = g.slots[g.from];
    g.to = nearestSlot(g.slots, me.x + me.w / 2 + dx, me.y + me.h / 2 + dy);
    g.el.style.transform = `translate(${dx}px, ${dy}px) scale(1.02)`;
    settle(g, false);
  }
  function settle(g: Drag, mine: boolean): void {
    const order = moveItem(g.items.map((_, i) => i), g.from, g.to);
    slotsAfter(g.slots, order).forEach((s, at) => {
      const i = order[at];
      if (i === g.from && !mine) return;
      const x = s.x - g.slots[i].x, y = s.y - g.slots[i].y;
      g.items[i].style.transform = x || y ? `translate(${x}px, ${y}px)` : "";
    });
  }
  container.addEventListener("pointerdown", (e) => {
    const t = e.target as Element, el = t.closest<HTMLElement>(itemSelector);
    if (d || !el || e.button !== 0 || t.closest("button, a, input, select")) return;
    if (e.pointerType !== "mouse" && !t.closest(".handle")) return;
    const items = [...container.querySelectorAll<HTMLElement>(itemSelector)], from = items.indexOf(el);
    if (items.length < 2) return;
    if (e.pointerType === "mouse") e.preventDefault(); // 글자가 선택되지 않게
    d = { id: e.pointerId, el, items, from, to: from, slots: [], sx: e.clientX + off.x, sy: e.clientY + off.y, x: e.clientX, y: e.clientY, up: false, frame: 0, bye: new AbortController() };
    const o = { signal: d.bye.signal };
    addEventListener("pointermove", move, o); addEventListener("pointerup", drop, o);
    addEventListener("pointercancel", (c) => { if (d && c.pointerId === d.id) stop(); }, o);
    addEventListener("keydown", (k) => { if (k.key === "Escape" && d?.up) { k.preventDefault(); stop(); } }, o);
  });
  const move = (e: PointerEvent): void => {
    if (!d || e.pointerId !== d.id) return;
    if (!container.isConnected) { stop(); return; }
    d.x = e.clientX; d.y = e.clientY;
    if (!d.up) { if (Math.hypot(d.x + off.x - d.sx, d.y + off.y - d.sy) < 4) return; lift(d); }
    place(d);
  };
  const drop = (e: PointerEvent) => {
    const g = d;
    if (!g || e.pointerId !== g.id) return;
    if (!g.up) { stop(); return; }
    // 끌고 놓은 자리의 누름은 받지 않아요
    const eat = (c: Event) => { c.preventDefault(); c.stopPropagation(); };
    container.addEventListener("click", eat, { capture: true, once: true }); setTimeout(() => container.removeEventListener("click", eat, true), 0);
    const { from, to } = g;
    cancelAnimationFrame(g.frame);
    g.el.classList.add("landing"); settle(g, true);
    const done = () => { g.el.classList.remove("landing"); if (d === g) stop(); if (to !== from && container.isConnected) onMove(from, to); };
    if (calm()) done(); else setTimeout(done, 160);
    g.id = -1; // 내려앉는 동안의 손가락 움직임은 보지 않아요
  };
}

/**
 * 화살표·이름순·빼기로 목록을 새로 그릴 때 줄이 있던 자리에서 새 자리로 미끄러져요(같은 줄은 data-k 로 찾아요). 썸네일은 돌린 쪽으로 돌아가요.
 * 움직임을 줄인 기기에서는 바로 바뀌어요
 */
export function slideRows<T>(container: HTMLElement, rowSel: string, act: () => T): T {
  if (calm()) return act();
  const pic = (r: HTMLElement) => r.querySelector<HTMLElement>(".tbox > img, .tbox > canvas");
  const turn = (r: HTMLElement) => Number(/rotate\((-?\d+)deg\)/.exec(pic(r)?.style.transform ?? "")?.[1] ?? 0);
  const was = new Map([...container.querySelectorAll<HTMLElement>(rowSel)].map((r) => [r.dataset.k, { b: r.getBoundingClientRect(), a: turn(r) }]));
  const out = act();
  const ease = { duration: 240, easing: "cubic-bezier(.2, .8, .2, 1)" };
  for (const r of container.querySelectorAll<HTMLElement>(rowSel)) {
    const w = was.get(r.dataset.k);
    if (!w) continue;
    const n = r.getBoundingClientRect(), x = w.b.left - n.left, y = w.b.top - n.top, a = turn(r);
    if (x || y) r.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], ease);
    const p = a !== w.a ? pic(r) : null;
    if (p) { const from = a - ((((a - w.a + 540) % 360) + 360) % 360 - 180); p.animate([{ transform: `rotate(${from}deg) scale(${from % 180 ? 0.75 : 1})` }, { transform: p.style.transform }], ease); }
  }
  return out;
}
export { moveItem };

/* ───── 세그먼트 버튼 ───── */
export interface SegOption<T> { value: T; label: string; disabled?: boolean; title?: string; hidden?: boolean }
export type Seg<T> = HTMLDivElement & { setValue(v: T): void };
export function seg<T>(options: SegOption<T>[], value: T, onChange: (v: T) => void): Seg<T> {
  const el = h("div", { class: "seg", role: "group" }) as Seg<T>;
  // 단추는 한 번만 만들고 눌린 모양·꺼짐만 고쳐요. 예전에는 누를 때마다 단추를 새로 만들어서, 키보드로 고르면 초점이 페이지 맨 앞으로 빠졌어요
  const btns = options.map((o) => h("button", {
    type: "button",
    onclick: () => { if (o.value !== value && !o.disabled) { value = o.value; sync(); onChange(value); } },
  }, o.label) as HTMLButtonElement);
  const sync = () => btns.forEach((b, i) => {
    const o = options[i];
    b.setAttribute("aria-pressed", String(o.value === value));
    b.disabled = !!o.disabled;
    b.hidden = !!o.hidden;
    if (o.title) b.title = o.title; else b.removeAttribute("title");
  });
  el.replaceChildren(...btns);
  sync();
  el.setValue = (v) => { value = v; sync(); };
  return el;
}

/* ───── 파일 검사 ───── */
export const LIMITS = {
  pdfFile: 300 * 1024 * 1024,
  imageFile: 60 * 1024 * 1024,
  bgFile: 30 * 1024 * 1024,
  hwpFile: 100 * 1024 * 1024,
};
export function filterFiles(files: File[], kinds: string[], maxBytes: number, report: (msg: string) => void): File[] {
  const ok: File[] = [], bad: string[] = [];
  for (const f of files) {
    const k = kindOf(f);
    if (!kinds.includes(k)) bad.push(`${f.name}: 이 도구에서 쓸 수 없는 파일이에요.`);
    else if (f.size > maxBytes) bad.push(`${f.name}: ${formatSize(maxBytes)}보다 커서 넣지 않았어요.`);
    else if (f.size === 0) bad.push(`${f.name}: 빈 파일이에요.`);
    else ok.push(f);
  }
  if (bad.length) report(bad.join("\n"));
  return ok;
}

/* ───── PDF 워커 ───── */
/** PDF 도구(워커·pdf-lib)를 받지 못했어요 — 파일 문제가 아니에요(합치기가 '못 읽은 PDF'로 세지 않게 따로 알아봐요) */
export class PdfToolError extends Error {}
interface Pending { resolve: (v: unknown) => void; reject: (e: Error) => void; onProgress?: (done: number, total: number) => void }
let pdfWorker: Worker | null, seq = 0;
/** 지금 워커가 한 번이라도 답했는지 — 답한 적이 있으면 도구는 받은 것이라, 멈춘 까닭은 대개 메모리예요 */
let pdfWorkerOk = false;
const pending = new Map<number, Pending>();
function worker(): Worker {
  if (pdfWorker) return pdfWorker;
  pdfWorker = new Worker(new URL("./pdf-worker.js", import.meta.url), { type: "module" });
  pdfWorkerOk = false;
  pdfWorker.onmessage = (ev) => {
    pdfWorkerOk = true;
    const { id, type } = ev.data;
    const p = pending.get(id);
    if (!p) return;
    if (type === "progress") p.onProgress?.(ev.data.done, ev.data.total);
    else { pending.delete(id); type === "done" ? p.resolve(ev.data.result) : p.reject(new Error(ev.data.message)); }
  };
  pdfWorker.onerror = (e) => {
    const msg = pdfToolFailMessage(navigator.onLine !== false);
    for (const p of pending.values()) p.reject(pdfWorkerOk ? new Error("PDF를 처리하다 멈췄어요. 기기 메모리가 부족할 수 있어요. 파일을 나눠서 다시 해 주세요.") : new PdfToolError(msg));
    pending.clear();
    pdfWorker = null;
    e.preventDefault?.();
  };
  return pdfWorker;
}
/** 하던 PDF 작업을 그만둬요: 워커를 버리고(다음 작업 때 새로 만들어요) 기다리던 요청은 실패로 끝내요 */
export function stopPdf(): void {
  if (!pdfWorker) return;
  pdfWorker.terminate(); pdfWorker = null;
  const waiting = [...pending.values()];
  pending.clear();
  for (const p of waiting) p.reject(new Error("작업을 취소했어요."));
}
/** 워커 작업 실행. 결과 모양은 작업(op)마다 달라 부르는 쪽에서 T 로 정함 */
export function runPdf<T = unknown>(op: string, args: unknown, transfer: Transferable[] = [], onProgress?: (done: number, total: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
    worker().postMessage({ id, op, args }, transfer);
  });
}

/* ───── PDF.js (썸네일) ───── */
let pdfjsP: Promise<PdfjsModule> | null = null;
export function loadPdfjs(): Promise<PdfjsModule> {
  pdfjsP ||= vendorImport<PdfjsModule>("/vendor/pdfjs-4.10.38/pdf.min.mjs").then((m) => {
    m.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs-4.10.38/pdf.worker.min.mjs";
    return m;
  }).catch((e) => { pdfjsP = null; throw new Error("PDF 미리보기 도구를 불러오지 못했어요. 인터넷 연결을 확인해 주세요."); });
  return pdfjsP;
}
/** 열 때 암호를 묻는 PDF. 글은 그대로라 암호를 받지 않는 도구는 예전처럼 알려요. wrong 은 넣은 암호가 틀렸을 때 */
export class PdfPasswordError extends Error { constructor(readonly wrong: boolean) { super(PDF_LOCKED); } }
export async function openPdfjs(buf: ArrayBuffer, password?: string): Promise<PdfjsDocument> {
  const pdfjs = await loadPdfjs();
  try {
    return await pdfjs.getDocument({
      data: buf, cMapUrl: "/vendor/pdfjs-4.10.38/cmaps/", cMapPacked: true, standardFontDataUrl: "/vendor/pdfjs-4.10.38/standard_fonts/",
      isEvalSupported: false, enableXfa: false, ...(password ? { password } : {}),
    }).promise;
  } catch (e) {
    if (e && (e as Error).name === "PasswordException") throw new PdfPasswordError(!!password);
    throw new Error("PDF를 읽지 못했어요. 파일이 깨졌거나 PDF가 아닐 수 있어요.");
  }
}

/** PDF 한 쪽을 dpi 로 흰 바탕 캔버스에 그려요 (화소 한도 안으로). wPt·hPt 는 원래 쪽 크기(회전 반영) */
export async function renderPdfPage(doc: PdfjsDocument, n: number, dpi: number): Promise<{ canvas: HTMLCanvasElement; wPt: number; hPt: number }> {
  const page = await doc.getPage(n + 1);
  const vp1 = page.getViewport({ scale: 1 });
  let scale = dpi / 72;
  if (vp1.width * vp1.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (vp1.width * vp1.height));
  const vp = page.getViewport({ scale });
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(vp.width)); c.height = Math.max(1, Math.ceil(vp.height));
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  page.cleanup();
  return { canvas: c, wPt: vp1.width, hPt: vp1.height };
}

/** 보이는 썸네일부터 차례로 그려요 */
export interface ThumbRenderer { observe(box: HTMLElement): void; destroy(): void }
export function thumbRenderer(doc: PdfjsDocument, width = 220): ThumbRenderer {
  const queue: HTMLElement[] = [];
  let busy = false;
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) if (en.isIntersecting) { io.unobserve(en.target); queue.push(en.target as HTMLElement); }
    pump();
  }, { rootMargin: "300px" });
  async function pump() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const box = queue.shift() as HTMLElement;
      const n = Number(box.dataset.page);
      try {
        const page = await doc.getPage(n + 1);
        const vp0 = page.getViewport({ scale: 1 });
        const scale = Math.min(width / vp0.width, (width * 1.4) / vp0.height) * Math.min(2, window.devicePixelRatio || 1);
        const vp = page.getViewport({ scale });
        const c = document.createElement("canvas");
        c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        await page.render({ canvasContext: c.getContext("2d") as CanvasRenderingContext2D, viewport: vp }).promise;
        page.cleanup();
        // 그린 캔버스를 그림으로 바꿔 끼워요 — 수백 쪽을 끝까지 내리면 캔버스 메모리가 쪽마다 쌓여(500쪽 134MB, 휴대폰은 그 4배) 멈출 수 있어요
        const url = URL.createObjectURL(await canvasToBlob(c, "image/jpeg", 0.85));
        c.width = c.height = 0;
        const img = h("img", { src: url, alt: "", draggable: "false" });
        await img.decode().catch(() => {});
        URL.revokeObjectURL(url);
        box.replaceChildren(img);
        box.dispatchEvent(new CustomEvent("rendered"));
      } catch { box.replaceChildren(h("div", { class: "ph" })); }
    }
    busy = false;
  }
  return {
    observe(box) { io.observe(box); },
    destroy() { io.disconnect(); queue.length = 0; doc.destroy?.(); },
  };
}

/* ───── 이미지 읽기 ───── */
export const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const MAX_PIXELS = IS_IOS ? 16_000_000 : 50_000_000;

let heicP: Promise<HeicToModule> | null = null;
// HEIC: 브라우저가 직접 못 열면 heic-to(libheif WASM, CSP 빌드)로 브라우저 안에서 풀어요
const loadHeic = () => (heicP ||= vendorImport<HeicToModule>("/vendor/heic-to-1.5.2-csp.mjs").catch(() => { heicP = null; throw new Error("HEIC 변환 도구를 불러오지 못했어요."); }));
const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

/** File → { source(ImageBitmap|HTMLImageElement), width, height, close() } (EXIF 방향 반영) */
/** 열린 이미지: 그릴 소스 · 크기 · 닫기 */
export interface DecodedImage { source: CanvasImageSource; width: number; height: number; close(): void }
export async function decodeImage(file: File): Promise<DecodedImage> {
  const k = kindOf(file);
  let blob: Blob = file;
  try {
    return await bitmapFrom(blob);
  } catch (e) {
    if (k !== "heic") throw new Error(`${file.name}: 이미지를 열지 못했어요. 지원하지 않는 형식이거나 파일이 깨졌을 수 있어요.`);
  }
  // HEIC: 브라우저가 직접 못 열면 heic2any 로 변환 (브라우저 안에서)
  try {
    const { heicTo } = await loadHeic();
    blob = await withTimeout(heicTo({ blob: file, type: "image/png" }), 60_000);
    return await bitmapFrom(blob);
  } catch (e) {
    throw new Error(`${file.name}: HEIC 사진을 열지 못했어요. 아이폰 설정 > 카메라 > 포맷에서 '높은 호환성'으로 찍거나 JPG로 바꿔 넣어 주세요.`);
  }
}
async function bitmapFrom(blob: Blob): Promise<DecodedImage> {
  if ("createImageBitmap" in window) {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch { /* 아래 img 방식으로 */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** 이미지 → canvas (크기 조절 · 배경색 채우기) */
export function drawToCanvas(img: DecodedImage, w: number, h2: number, fill?: string | null): HTMLCanvasElement {
  let s = 1;
  if (w * h2 > MAX_PIXELS) s = Math.sqrt(MAX_PIXELS / (w * h2));
  const cw = Math.max(1, Math.floor(w * s)), ch = Math.max(1, Math.floor(h2 * s));
  const c = document.createElement("canvas");
  c.width = cw; c.height = ch;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, cw, ch); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img.source, 0, 0, cw, ch);
  return c;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("이미지를 저장하지 못했어요. 사진이 너무 클 수 있어요."))), type, quality));
}

/** 브라우저가 이 형식으로 저장(인코딩)할 수 있는지 */
const encCache: Record<string, boolean> = {};
export async function canEncode(type: string): Promise<boolean> {
  if (type in encCache) return encCache[type];
  const c = document.createElement("canvas");
  c.width = c.height = 2;
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.8));
  return (encCache[type] = !!b && b.type === type);
}

/** 작은 미리보기 URL (목록용) */
export async function thumbURL(img: DecodedImage, size = 120): Promise<string> {
  const s = Math.min(1, size / Math.max(img.width, img.height));
  const c = drawToCanvas(img, img.width * s, img.height * s);
  const b = await canvasToBlob(c, "image/jpeg", 0.7);
  return URL.createObjectURL(b);
}

/* ───── ZIP ───── */
/** fflate(zip) — 처음 쓸 때 한 번 받아요 */
export const loadFflate = (): Promise<FflateModule> => vendorImport<FflateModule>("/vendor/fflate-0.8.2.mjs");
/** 파일 여러 개를 ZIP 하나로(압축 없음). 한 파일씩 이어 붙여서 결과보다 몇 배 큰 메모리를 한꺼번에 쓰지 않아요. 같은 이름은 '이름-2.확장자'로 */
export async function makeZip(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const w = zipWriter(await loadFflate());
  const used = new Set<string>();
  try {
    for (const f of files) w.add(uniqueName(f.name, used), new Uint8Array(await f.blob.arrayBuffer()));
    return w.finish();
  } catch {
    w.abort();
    throw new Error("ZIP을 만들지 못했어요.");
  }
}

/** 붙여넣기(클립보드) 이미지 */
export function filesFromPaste(e: ClipboardEvent): File[] {
  const out: File[] = [];
  for (const it of e.clipboardData?.items || []) {
    if (it.kind === "file") {
      const f = it.getAsFile();
      if (f) {
        const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
        out.push(f.name && f.name !== "image." + ext && f.name !== "image.png" ? f : new File([f], `붙여넣은-이미지-${Date.now()}.${ext}`, { type: f.type }));
      }
    }
  }
  return out;
}
