// 쓰던 문서 한 칸(localStorage) — 견적서 · 근로계약서가 같이 써요. 0.4초 뒤에 저장하고, 떠날 때는 아직 저장 전인 것만 바로 저장해요.
// 예전엔 떠날 때마다 무조건 썼어요: 탭을 둘 열어 두면 아무것도 안 고친 탭을 닫거나 가리기만 해도 다른 탭에서 쓰던 내용이 옛 내용으로 덮였어요(12-22).
import { readPref, writePref } from "./prefs.js";

export interface DraftOpt<T> {
  key: string;
  /** 지금 화면의 문서 */
  now: () => T;
  /** 저장된 값 읽기(모양이 틀리면 null) */
  read: (raw: unknown) => T | null;
  /** 적은 것이 있는 문서인지 */
  filled: (d: T) => boolean;
  /** 다른 탭의 문서와 자리가 겹쳐 밀려나는 문서 — 저장 목록에 넣어요 */
  rescue: (d: T) => void;
  /** 다른 탭에서 같은 문서를 더 썼어요 — 화면을 그 내용으로 */
  adopt: (d: T) => void;
  /** 저장을 못 했어요 */
  fail: () => void;
}
export interface Draft { later: () => void; keep: () => void; flush: () => void; settle: () => void; pull: () => void }

export function draftSlot<T extends { id: string }>(o: DraftOpt<T>): Draft {
  let seen = readPref(o.key), t: ReturnType<typeof setTimeout> | undefined;
  const parse = (raw: string | null): T | null => { try { return o.read(JSON.parse(raw || "null")); } catch { return null; } };
  const settle = (): void => { clearTimeout(t); t = undefined; };
  function keep(): void {
    settle();
    const cur = readPref(o.key), raw = JSON.stringify(o.now());
    if (cur !== seen) { const d = parse(cur); if (d && d.id !== o.now().id && o.filled(d)) o.rescue(d); }
    if (writePref(o.key, raw)) seen = raw; else o.fail();
  }
  return {
    keep, settle,
    later: () => { clearTimeout(t); t = setTimeout(keep, 400); },
    flush: () => { if (t !== undefined) keep(); },
    /** 다른 탭이 바꾼 것 받기 — 이 탭에 저장 전인 글자가 있으면 그대로 둬요 */
    pull: () => {
      const cur = readPref(o.key);
      if (t !== undefined || cur === seen) return;
      const d = parse(cur), mine = o.now();
      if (!d) return;
      if (d.id === mine.id) { seen = cur; o.adopt(d); }
      else if (o.filled(d) && o.filled(mine)) o.rescue(mine);
    },
  };
}

/** 떠날 때 저장하고, 돌아오거나 다른 탭이 바꾸면 받아요. 돌려준 함수로 떼어요 */
export function watchDraft(d: Draft, keys: { draft: string; docs: string }, onDocs: () => void): () => void {
  const vis = () => { if (document.visibilityState === "hidden") d.flush(); else d.pull(); };
  const hide = () => d.flush();
  const other = (e: StorageEvent) => {
    if (e.key === keys.docs || e.key === null) onDocs();
    if (e.key === keys.draft || e.key === null) d.pull();
  };
  document.addEventListener("visibilitychange", vis);
  window.addEventListener("pagehide", hide);
  window.addEventListener("storage", other);
  return () => { document.removeEventListener("visibilitychange", vis); window.removeEventListener("pagehide", hide); window.removeEventListener("storage", other); };
}

/** 밀려난 문서를 저장 목록 맨 앞에 — 같은 내용이 이미 있으면 null. 목록에 같은 문서의 다른 판이 있으면 그대로 두고 새 id 로 넣어요(어느 쪽이 새것인지 알 수 없어요) */
export function rescued<T extends { id: string }>(docs: T[], d: T): T | null {
  const text = (x: T): string => JSON.stringify({ ...x, id: "" });
  if (docs.some((x) => text(x) === text(d))) return null;
  return docs.some((x) => x.id === d.id) ? { ...d, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}` } : d;
}
