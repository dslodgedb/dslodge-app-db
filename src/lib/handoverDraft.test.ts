// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearAllDrafts, clearDraft, draftEpoch, readDraft, readOffered, writeDraft, writeOffered, type HandoverDraft } from "./handoverDraft";

const d = (body: string, over: Partial<HandoverDraft> = {}): HandoverDraft => ({ body, picked: [], tags: [], coAuthors: [], filledBy: null, occurredAt: null, reason: "", shiftStaff: "ana", savedAt: "2026-12-30T10:00:00Z", ...over });
beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("each account and each house has its own draft", () => {
  expect(writeDraft("station-a", "a", d("Tap dripping"))).toBe(true);
  expect(readDraft("station-a", "a")).toEqual(d("Tap dripping"));
  expect(readDraft("station-a", "b")).toBeNull();
  expect(readDraft("station-b", "a")).toBeNull();
  clearDraft("station-a", "a");
  expect(readDraft("station-a", "a")).toBeNull();
});
it("a damaged or older draft is ignored", () => {
  for (const raw of ["{", "null", "7", '{"body":"x"}', JSON.stringify({ ...d("x"), picked: [{ kind: "@" }] })]) {
    sessionStorage.setItem("handover.draft.s.a", raw);
    expect(readDraft("s", "a"), raw).toBeNull();
  }
});
it("drafts waiting for a decision are kept apart from the one being written", () => {
  writeDraft("s", "a", d("mine"));
  writeOffered("s", "a", [d("ana's"), d("ben's")]);
  expect(readOffered("s", "a").map((x) => x.body)).toEqual(["ana's", "ben's"]);
  expect(readDraft("s", "a")!.body).toBe("mine");
  writeOffered("s", "a", []);
  expect(readOffered("s", "a")).toEqual([]);
});
it("clearing all removes only drafts and marks the ones on screen as gone", () => {
  sessionStorage.setItem("other", "1");
  writeDraft("s", "a", d("x")); writeOffered("s", "b", [d("y")]);
  const before = draftEpoch();
  clearAllDrafts();
  expect(Object.keys(sessionStorage)).toEqual(["other"]);
  expect(draftEpoch()).not.toBe(before);
});
it("says it was not saved when the browser refuses storage", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
  expect(writeDraft("s", "a", d("x"))).toBe(false);
  expect(readDraft("s", "a")).toBeNull();
  expect(readOffered("s", "a")).toEqual([]);
});
