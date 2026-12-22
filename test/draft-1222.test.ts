// 12-22: 탭을 둘 열어 두면 아무것도 안 고친 탭을 닫거나 가리기만 해도 다른 탭에서 쓰던 견적서 · 근로계약서가 옛 내용으로 덮였어요
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { draftSlot, rescued } from "../src/draft.js";

interface D { id: string; text: string }
const KEY = "t.draft";
const box = new Map<string, string>();
beforeEach(() => { vi.useFakeTimers(); box.clear(); vi.stubGlobal("localStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); }, removeItem: (k: string) => { box.delete(k); } }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const read = (r: unknown) => (r && typeof r === "object" ? (r as D) : null);
function tab(first: D) {
  const s = { doc: { ...first }, rescued: [] as D[], adopted: 0 };
  const slot = draftSlot<D>({ key: KEY, now: () => s.doc, read, filled: (d) => !!d.text, rescue: (d) => { s.rescued.push(d); }, adopt: (d) => { s.doc = d; s.adopted++; }, fail: () => {} });
  return { s, slot, type: (t: string) => { s.doc = { ...s.doc, text: s.doc.text + t }; slot.later(); } };
}
const saved = () => JSON.parse(box.get(KEY) || "null") as D | null;

test("적자마자 떠나도 남아요", () => {
  const a = tab({ id: "1", text: "" });
  a.type("가"); a.slot.flush();
  expect(saved()?.text).toBe("가");
});
test("고친 게 없는 탭이 떠나도 다른 탭에서 쓴 것을 덮지 않아요", () => {
  box.set(KEY, JSON.stringify({ id: "1", text: "처음" }));
  const a = tab(saved()!), b = tab(saved()!);
  b.type(" 더"); vi.runAllTimers();
  a.slot.flush();
  expect(saved()?.text).toBe("처음 더");
});
test("같은 문서면 다른 탭에서 쓴 것을 받아 이어 써요", () => {
  box.set(KEY, JSON.stringify({ id: "1", text: "처음" }));
  const a = tab(saved()!), b = tab(saved()!);
  b.type(" 비"); vi.runAllTimers();
  a.slot.pull(); a.type(" 에이"); vi.runAllTimers();
  expect(saved()?.text).toBe("처음 비 에이");
});
test("다른 문서면 밀려나는 쪽을 저장 목록으로 보내요", () => {
  const a = tab({ id: "a", text: "" }), b = tab({ id: "b", text: "" });
  b.type("비"); vi.runAllTimers();
  a.type("에이"); vi.runAllTimers();
  expect(a.s.rescued).toEqual([{ id: "b", text: "비" }]);
  b.slot.pull();
  expect(b.s.rescued).toEqual([{ id: "b", text: "비" }]);
  expect(b.s.doc.id).toBe("b");
});
test("저장 전인 글자가 있는 탭은 다른 탭의 것으로 바뀌지 않아요", () => {
  box.set(KEY, JSON.stringify({ id: "1", text: "" }));
  const a = tab(saved()!), b = tab(saved()!);
  a.type("에이"); b.type("비"); b.slot.keep(); a.slot.pull();
  expect(a.s.doc.text).toBe("에이");
});
test("한 탭에서 새 문서로 넘어갈 때는 저장 목록에 또 넣지 않아요", () => {
  const a = tab({ id: "a", text: "" });
  a.type("에이"); vi.runAllTimers(); a.s.doc = { id: "c", text: "" }; a.slot.keep();
  expect(a.s.rescued).toEqual([]);
});
test("저장 목록에 같은 문서의 다른 판이 있으면 덮지 않고 사본으로 넣고, 같은 내용은 또 넣지 않아요", () => {
  const docs = [{ id: "x", text: "새판" }], one = rescued(docs, { id: "x", text: "옛판" })!;
  expect(one.text).toBe("옛판"); expect(one.id).not.toBe("x");
  expect(rescued([one, ...docs], { id: "x", text: "옛판" })).toBeNull();
  expect(rescued(docs, { id: "y", text: "딴것" })?.id).toBe("y");
});
