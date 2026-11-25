import { describe, expect, it } from "vitest";
import { draftSteps, type Reversal } from "./undo.ts";

const page = { title: "Governance" };
const off: Reversal = {
  type: "Page",
  id: "governance@en",
  from: { data: page, hash: "h1" },
  to: null,
  draft: page,
};

describe("draftSteps", () => {
  it("keeps what comes off the site as a new draft", () => {
    expect(draftSteps([off], [])).toEqual([
      { op: "put", type: "Page", id: "governance@en", data: page, baseHash: null },
    ]);
  });

  it("keeps a draft already there, rebased on what the site will show", () => {
    const back: Reversal = { ...off, to: { data: { title: "Old" }, hash: "h0" } };
    expect(
      draftSteps([back], [{ type: "Page", id: "governance@en", data: { title: "Newer" } }]),
    ).toEqual([{ op: "rebase", type: "Page", id: "governance@en", baseHash: "h0" }]);
  });

  it("drops a deletion draft", () => {
    const restore: Reversal = { ...off, from: null, to: { data: page, hash: "h1" }, draft: null };
    expect(draftSteps([restore], [{ type: "Page", id: "governance@en", data: null }])).toEqual([
      { op: "drop", type: "Page", id: "governance@en" },
    ]);
  });

  it("leaves no draft when there's nothing to keep", () => {
    expect(draftSteps([{ ...off, draft: null }], [])).toEqual([]);
  });
});
