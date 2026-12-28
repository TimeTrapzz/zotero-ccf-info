import { equal } from "node:assert/strict";
import { it } from "node:test";
import {
  resolveCCFInfo,
  resolveNetworkError,
} from "../src/modules/getPaperInfo";
import { isAcceptedNeurIPSNote, openReviewId } from "../src/modules/neurips";

function item(fields: Record<string, string>) {
  return {
    getField: (key: string) => fields[key] ?? "",
  } as unknown as Zotero.Item;
}

const corr = { title: "paper", url: "journals/corr/preprint" };

it("prefers explicit NeurIPS proceedings to a CoRR-only match (#34)", () => {
  for (const record of [
    { conferenceName: "NeurIPS 2025" },
    {
      proceedingsTitle:
        "The Thirty-eighth Annual Conference on Neural Information Processing Systems",
    },
    {
      publicationTitle: "Advances in Neural Information Processing Systems 37",
    },
    { extra: "Venue: NeurIPS 2024 (Spotlight Poster)" },
    { extra: "venueid: NeurIPS.cc/2024/Conference" },
  ] as Record<string, string>[]) {
    equal(resolveCCFInfo(item(record), "paper", [corr]), "CCF-A NeurIPS");
    equal(resolveCCFInfo(item(record), "paper", []), "CCF-A NeurIPS");
    equal(resolveNetworkError(item(record), 503), "CCF-A NeurIPS");
  }
});

it("never replaces a concrete DBLP venue with a local guess", () => {
  for (const [url, rank] of [
    ["conf/cvpr/p", "CCF-A CVPR"],
    ["conf/other/p", "CCF-None OTHER"],
  ]) {
    equal(
      resolveCCFInfo(item({ conferenceName: "NIPS" }), "paper", [
        corr,
        { title: "paper", url },
      ]),
      rank,
    );
  }
});

it("excludes workshops, other tracks, submissions and incidental mentions", () => {
  for (const proceedingsTitle of [
    "NeurIPS 2025 Workshop",
    "NeurIPS 2024 Track Datasets and Benchmarks Poster",
    "NeurIPS 2024 Submission",
    "Rejected at NeurIPS",
    "A study of NIPS",
    "NeurIPS.cc/2024/Conference/Submission",
    "OpenReview",
  ]) {
    equal(
      resolveCCFInfo(item({ proceedingsTitle }), "paper", [corr]),
      "CCF-None CORR",
    );
  }
  equal(
    resolveCCFInfo(
      item({ conferenceName: "NeurIPS", proceedingsTitle: "Workshop on X" }),
      "paper",
      [corr],
    ),
    "CCF-None CORR",
  );
});

it("limits URL fallback to an OpenReview forum or PDF ID", () => {
  equal(
    openReviewId(
      item({ url: "https://openreview.net/forum?id=abc-12_X&noteId=xyz" }),
    ),
    "abc-12_X",
  );
  equal(
    openReviewId(item({ url: "https://openreview.net/pdf?id=abc#page=2" })),
    "abc",
  );
  for (const url of [
    "https://openreview.net.example/forum?id=abc",
    "https://openreview.net/forum#?id=xyz",
    "https://openreview.net/forum?id=x%2Fy",
  ]) {
    equal(openReviewId(item({ url })), undefined);
  }
});

it("requires a matching, accepted top-level OpenReview note", () => {
  const note = {
    id: "abc",
    forum: "abc",
    content: {
      title: { value: "Paper." },
      venueid: { value: "NeurIPS.cc/2024/Conference" },
    },
  };
  const accepted = (record: unknown) =>
    isAcceptedNeurIPSNote({ notes: [record] }, "abc", "paper");
  equal(accepted(note), true);
  for (const record of [
    null,
    {},
    { ...note, forum: "other" },
    { ...note, id: "other" },
    { ...note, ddate: 123 },
    { ...note, content: { ...note.content, title: { value: "Other" } } },
  ])
    equal(accepted(record), false);
  for (const suffix of [
    "/Rejected_Submission",
    "/Withdrawn_Submission",
    "/Submission",
    "/Workshop",
  ]) {
    equal(
      accepted({
        ...note,
        content: {
          ...note.content,
          venueid: { value: note.content.venueid.value + suffix },
        },
      }),
      false,
    );
  }
});
