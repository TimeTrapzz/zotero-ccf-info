import { deepEqual, equal, match } from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { PaperInfo } from "../src/modules/getPaperInfo";
import { resolveOpenAlexCitation } from "../src/modules/citations";
import { ExampleFactory } from "../src/modules/examples";

function stub(t: TestContext, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else Reflect.deleteProperty(globalThis, key);
  });
  Object.defineProperty(globalThis, key, { configurable: true, value });
}

function mockRequests(t: TestContext, responses: [number, unknown][]) {
  const requests: string[] = [];
  class XHR {
    DONE = 4;
    readyState = 0;
    status = 0;
    responseText = "";
    listener?: () => void;
    open(method: string, url: string) {
      requests.push(method + " " + url);
    }
    addEventListener(_event: string, listener: () => void) {
      this.listener = listener;
    }
    setRequestHeader() {}
    send() {
      const [status, data] = responses.shift()!;
      this.status = status;
      this.responseText =
        typeof data === "string" ? data : JSON.stringify(data);
      this.readyState = this.DONE;
      this.listener?.();
    }
  }
  stub(t, "XMLHttpRequest", XHR);
  return requests;
}

const title = "Deep Residual Learning for Image Recognition";
const doi = "10.1109/cvpr.2016.90";
const item = {
  getField: (field: string) =>
    field === "DOI" ? "https://doi.org/10.1109/CVPR.2016.90" : "",
};
const work = {
  title,
  doi: "https://doi.org/" + doi,
  id: "https://openalex.org/W2194775991",
  cited_by_count: 0,
};

it("recovers from AMiner's HTML 404 with a verified OpenAlex DOI match", async (t) => {
  const requests = mockRequests(t, [
    [404, "<html>404</html>"],
    [200, work],
  ]);
  const result = await PaperInfo.getPaperCitationNumber(item, title);
  equal(requests.length, 2);
  match(requests[0], /^POST https:\/\/searchtest\.aminer\.cn\//);
  match(
    requests[1],
    /^GET https:\/\/api\.openalex\.org\/works\/https:\/\/doi.org\/10.1109%2Fcvpr.2016.90\?/,
  );
  equal(result.citationNumber, 0);
  equal(result.citation?.source, "OpenAlex");
  equal(result.citation?.url, work.id);
  equal(result.citation?.matchedTitle, title);
});

it("rejects mismatched OpenAlex titles and DOIs and invalid counts", () => {
  equal(
    resolveOpenAlexCitation("Other", doi, work).citationNumber,
    "Not Found",
  );
  equal(
    resolveOpenAlexCitation(title, "10.1234/other", work).citationNumber,
    "Not Found",
  );
  equal(
    resolveOpenAlexCitation(title, doi, { ...work, cited_by_count: null })
      .citationNumber,
    "Unavailable",
  );
  equal(
    resolveOpenAlexCitation(title, "", null).citationNumber,
    "Error: Invalid OpenAlex response",
  );
});

it("searches by title after 410 without a DOI and flags conflicting counts", async (t) => {
  const requests = mockRequests(t, [
    [410, ""],
    [200, { results: [null, work, { ...work, cited_by_count: 17 }] }],
  ]);
  const result = await PaperInfo.getPaperCitationNumber(
    { getField: () => "" },
    title,
  );
  match(requests[1], /filter=title.search:Deep%20Residual%20Learning/);
  deepEqual(result, { citationNumber: "Ambiguous" });
});

it("reports OpenAlex rate limiting without retrying", async (t) => {
  const requests = mockRequests(t, [
    [404, ""],
    [429, ""],
  ]);
  equal(
    (await PaperInfo.getPaperCitationNumber(item, title)).citationNumber,
    "Error: OpenAlex 429",
  );
  equal(requests.length, 2);
});

it("checks a public OpenReview ID only for unresolved DBLP results", async (t) => {
  const entry = {
    getField: (key: string) =>
      key === "url" ? "https://openreview.net/forum?id=abc" : "",
  };
  const hit = [{ info: { title, key: "journals/corr/example" } }];
  const notes = [
    {
      id: "abc",
      forum: "abc",
      content: {
        title: { value: title },
        venueid: { value: "NeurIPS.cc/2024/Conference" },
      },
    },
  ];
  const requests = mockRequests(t, [
    [200, { result: { hits: { hit } } }],
    [403, "Challenge"],
    [200, { result: { hits: { "@total": "0" } } }],
    [200, { notes }],
    [
      200,
      {
        result: {
          hits: { hit: [{ info: { title, key: "conf/cvpr/article" } }] },
        },
      },
    ],
  ]);
  equal(await PaperInfo.getPaperCCFRank(entry, title), "CCF-None CORR");
  equal(requests[1], "GET https://api2.openreview.net/notes?id=abc");
  equal(await PaperInfo.getPaperCCFRank(entry, title), "CCF-A NeurIPS");
  equal(await PaperInfo.getPaperCCFRank(entry, title), "CCF-A CVPR");
  equal(requests.length, 5);
});

it("sends word boundaries and app identity to DBLP v1 and ranks info.key", async (t) => {
  const hit = [
    { info: { title: "Another paper", key: "conf/nips/other" } },
    null,
    { info: { title: title + ".", key: "journals/corr/preprint" } },
    {
      info: {
        title: title + ".",
        key: "conf/cvpr/HeZRS16",
        url: "https://dblp.org/rec/conf/cvpr/HeZRS16",
      },
    },
  ];
  const requests = mockRequests(t, [[200, { result: { hits: { hit } } }]]);
  equal(await PaperInfo.getPaperCCFRank(item, title), "CCF-A CVPR");
  match(
    requests[0],
    /^GET https:\/\/api\.dblp\.org\/v1\/search\/publ\/api\?q=Deep%20Residual%20Learning/,
  );
  match(requests[0], /&app=zotero-ccf-info_\d+\./);
});

it("reads the PACM PL conference issue from DBLP search results (#29)", async (t) => {
  const paper = "On the complexity of checking transactional consistency";
  const info = {
    title: paper + ".",
    key: "journals/pacmpl/BiswasE19",
    volume: "3",
    number: "OOPSLA",
  };
  const requests = mockRequests(t, [
    [200, { result: { hits: { hit: [{ info }] } } }],
  ]);
  equal(await PaperInfo.getPaperCCFRank(item, paper), "CCF-A OOPSLA");
  equal(requests.length, 1);
});

it("distinguishes empty DBLP hits, invalid JSON, and HTTP errors", async (t) => {
  mockRequests(t, [
    [200, { result: { hits: { "@total": "0" } } }],
    [200, "<html>"],
    [503, ""],
  ]);
  equal(await PaperInfo.getPaperCCFRank(item, title), "Not Found");
  equal(
    await PaperInfo.getPaperCCFRank(item, title),
    "Error: Invalid DBLP response",
  );
  equal(await PaperInfo.getPaperCCFRank(item, title), "Net Error: 503");
});

it("saves both fields together for each batch entry even when one service fails", async (t) => {
  stub(t, "addon", { data: { alive: true } });
  stub(t, "ztoolkit", {
    log() {},
    ProgressWindow: class {
      createLine() {}
      changeLine() {}
      show() {}
      startCloseTimer() {}
    },
  });
  const saved: unknown[][] = [];
  t.mock.method(
    ExampleFactory as any,
    "saveCCFInfoToNote",
    async (...args: unknown[]) => {
      saved.push(args);
      return true;
    },
  );
  const entries = ["One", "Two"].map((title) => ({ getField: () => title }));
  mockRequests(t, [
    [
      200,
      {
        result: {
          hits: { hit: [{ info: { title: "One.", key: "conf/nips/one" } }] },
        },
      },
    ],
    [404, ""],
    [200, { results: [{ ...work, title: "One" }] }],
    [503, ""],
    [200, { data: { hitList: [{ title: "Two", ncitation: 23 }] } }],
  ]);
  await ExampleFactory.handleGetCCFInfo(entries as any);
  equal(saved.length, 2);
  deepEqual(saved[0].slice(0, 3), [entries[0], "CCF-A NeurIPS", 0]);
  equal((saved[0][3] as any).source, "OpenAlex");
  deepEqual(saved[1].slice(0, 3), [entries[1], "Net Error: 503", 23]);
});
