import { deepEqual, equal } from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { ExampleFactory } from "../src/modules/examples";
import { PaperInfo } from "../src/modules/getPaperInfo";

function setup(t: TestContext) {
  const events: unknown[] = [];
  const data = {
    alive: true,
    locale: {
      current: {
        formatMessagesSync([{ id, args }]: any[]) {
          return [{ value: args ? JSON.stringify(args) : id }];
        },
      },
    },
  };
  class Popup {
    createLine() {}
    show(delay: number) {
      events.push(["show", delay]);
    }
    changeLine({ text, progress }: { text: string; progress: number }) {
      events.push([progress, JSON.parse(text)]);
    }
    startCloseTimer(ms: number) {
      events.push(["timer", ms]);
    }
    close() {
      events.push("closed");
    }
  }
  const globals = {
    addon: { data },
    ztoolkit: { log() {}, ProgressWindow: Popup },
  };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  let clock = 1_000_000;
  t.mock.method(Date, "now", () => (clock += 1000));
  return { events, data, Popup };
}

function paper(title: string) {
  return {
    getField: () => title,
    isRegularItem: () => true,
  } as unknown as Zotero.Item;
}

it("keeps a shared progress window until all results and save errors are counted (#9)", async (t) => {
  const { events } = setup(t);
  const saved: string[] = [];
  t.mock.method(
    PaperInfo,
    "getPaperCCFRank",
    async (_: unknown, title: string) => {
      if (title === "exception") throw new Error("bad item");
      if (title === "missing") return "Not Found";
      if (title === "network") return "Net Error: 429";
      return "CCF-A NeurIPS";
    },
  );
  t.mock.method(
    PaperInfo,
    "getPaperCitationNumber",
    async (_: unknown, title: string) => ({
      citationNumber: ["partial", "missing"].includes(title) ? "Not Found" : 0,
    }),
  );
  t.mock.method(
    ExampleFactory as any,
    "saveCCFInfoToNote",
    async (item: Zotero.Item) => {
      saved.push(item.getField("title"));
      return item.getField("title") !== "cannot save";
    },
  );
  const nonPaper = { isRegularItem: () => false } as unknown as Zotero.Item;
  await Promise.all([
    ExampleFactory.handleGetCCFInfo([
      nonPaper,
      paper("exception"),
      paper("ok"),
      paper("partial"),
    ]),
    ExampleFactory.handleGetCCFInfo([
      paper("missing"),
      paper("network"),
      paper("cannot save"),
    ]),
  ]);
  deepEqual(saved, ["ok", "partial", "missing", "network", "cannot save"]);
  deepEqual(events[0], ["show", 0]);
  deepEqual(
    events.slice(1, -1).map((e) => (e as any[])[0]),
    [0, 0, 16, 33, 50, 66, 83, 100],
  );
  deepEqual(events.at(-2), [
    100,
    { total: 6, complete: 1, partial: 1, unmatched: 1, failed: 3 },
  ]);
  deepEqual(events.at(-1), ["timer", 8000]);
});

it("continues work if the user dismisses the window and ignores non-papers", async (t) => {
  const { events, Popup } = setup(t);
  t.mock.method(Popup.prototype, "changeLine", () => {
    throw new Error("closed");
  });
  const update = t.mock.method(
    ExampleFactory as any,
    "updateItem",
    async () => "complete",
  );
  await ExampleFactory.handleGetCCFInfo([
    { isRegularItem: () => false },
  ] as any);
  equal(events.length, 0);
  await ExampleFactory.handleGetCCFInfo([paper("a"), paper("b")]);
  equal(update.mock.callCount(), 2);
  await ExampleFactory.handleGetCCFInfo([paper("c")]);
  deepEqual(events, [
    ["show", 0],
    ["show", 0],
  ]);
});

it("stops a queued refresh when the plugin shuts down", async (t) => {
  const { events, data } = setup(t);
  const update = t.mock.method(
    ExampleFactory as any,
    "updateItem",
    async () => "complete",
  );
  const pending = ExampleFactory.handleGetCCFInfo([paper("one")]);
  ExampleFactory.closeProgress();
  data.alive = false;
  await pending;
  equal(update.mock.callCount(), 0);
  equal(events.at(-1), "closed");
});
