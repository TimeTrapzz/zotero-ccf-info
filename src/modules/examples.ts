import { config } from "../../package.json";
import { getLocaleID, getString } from "../utils/locale";
import { PaperInfo } from "./getPaperInfo";
import type { CitationMetadata } from "./citations";

// Note标题常量
const CCF_INFO_NOTE_TITLE = "CCF Info & Citations";

// 数据接口
interface CCFInfoData {
  ccfInfo: string;
  citationNumber: string | number;
  citation?: CitationMetadata;
}

type Outcome = "complete" | "partial" | "unmatched" | "failed";

function requestFailed(value: string | number | undefined): boolean {
  return typeof value === "string" && /^(?:Net )?Error:/.test(value);
}

function outcome(rank: string, count: string | number): Outcome {
  if (requestFailed(rank) || requestFailed(count)) return "failed";
  const hasVenue = rank.startsWith("CCF-");
  const hasCount = typeof count === "number";
  if (hasVenue && hasCount) return "complete";
  return hasVenue || hasCount ? "partial" : "unmatched";
}

export class ExampleFactory {
  // 从note中获取CCF信息
  private static getCCFInfoFromNote(item: Zotero.Item): CCFInfoData {
    try {
      // getNotes()返回的是note ID数组
      const noteIDs = item.getNotes();
      if (!noteIDs || noteIDs.length === 0) {
        return { ccfInfo: "", citationNumber: "" };
      }

      // 遍历所有notes查找CCF信息note
      for (const noteID of noteIDs) {
        const note = Zotero.Items.get(noteID);
        if (!note) continue;

        const title = note.getNoteTitle();
        if (title === CCF_INFO_NOTE_TITLE) {
          const noteContent = note.getNote();
          ztoolkit.log("Found CCF note, content:", noteContent);

          // 移除HTML标签，提取JSON内容
          const textContent = noteContent
            .replace(/<[^>]*>/g, "")
            .replace(/&#(?:x0*20|0*32);|&nbsp;|\u00a0/gi, " ")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&amp;/g, "&")
            .trim();
          ztoolkit.log("Text content:", textContent);

          // 尝试找到JSON部分
          const jsonMatch = textContent.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const data = JSON.parse(jsonMatch[0]) as CCFInfoData;
            ztoolkit.log("Parsed data:", data);
            return {
              ccfInfo: typeof data.ccfInfo === "string" ? data.ccfInfo : "",
              citationNumber: data.citationNumber ?? "",
              citation: data.citation,
            };
          }
        }
      }
    } catch (error) {
      ztoolkit.log("Error reading CCF info from note:", error);
    }
    return { ccfInfo: "", citationNumber: "" };
  }

  // 保存CCF信息到note
  private static async saveCCFInfoToNote(
    item: Zotero.Item,
    ccfInfo?: string,
    citationNumber?: string | number,
    citation?: CitationMetadata,
  ) {
    try {
      // getNotes()返回的是note ID数组
      const noteIDs = item.getNotes();
      let ccfNote: Zotero.Item | null = null;

      // 查找现有的CCF信息note
      if (noteIDs && noteIDs.length > 0) {
        for (const noteID of noteIDs) {
          const note = Zotero.Items.get(noteID);
          if (note && note.getNoteTitle() === CCF_INFO_NOTE_TITLE) {
            ccfNote = note;
            break;
          }
        }
      }

      // 如果note不存在，创建新的
      if (!ccfNote) {
        ccfNote = new Zotero.Item("note");
        ccfNote.libraryID = item.libraryID;
        ccfNote.parentID = item.id;
      }

      // 获取现有数据
      const existingData = ExampleFactory.getCCFInfoFromNote(item);

      // A transient error in one service must not erase a successful
      // result from an earlier refresh, including zero and its provenance.
      const keepRank =
        !ccfInfo ||
        (requestFailed(ccfInfo) && existingData.ccfInfo.startsWith("CCF-"));
      const keepCount =
        citationNumber === undefined ||
        citationNumber === "" ||
        (requestFailed(citationNumber) &&
          typeof existingData.citationNumber === "number");
      const jsonData: CCFInfoData = {
        ccfInfo: keepRank ? existingData.ccfInfo : ccfInfo,
        citationNumber: keepCount
          ? existingData.citationNumber
          : citationNumber,
        citation: keepCount ? existingData.citation : citation,
      };

      // 构建note内容（使用HTML格式包装JSON，便于在Zotero中查看）
      const jsonString = JSON.stringify(jsonData, null, 2)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      const noteContent = `<div><b>${CCF_INFO_NOTE_TITLE}</b></div><div><br /></div><div><pre>${jsonString}</pre></div>`;

      ztoolkit.log("Saving CCF note with data:", jsonData);
      ccfNote.setNote(noteContent);
      await ccfNote.saveTx();

      ExampleFactory.refreshItemTreeRow(item);
      return true;
    } catch (error) {
      ztoolkit.log("Error saving CCF info to note:", error);
      return false;
    }
  }

  // Avoid refreshing the entire selection twice per paper.
  private static refreshItemTreeRow(item: Zotero.Item) {
    try {
      const view = Zotero.getActiveZoteroPane()?.itemsView;
      const row = view && view.getRowIndexByID?.(String(item.id));
      if (
        view &&
        typeof row === "number" &&
        row >= 0 &&
        view.tree?.invalidateRow
      ) {
        view.tree.invalidateRow(row);
        return;
      }
    } catch (error) {
      ztoolkit.log("Could not invalidate item row:", error);
    }
    try {
      Zotero.Notifier.trigger("refresh", "item", [item.id]);
    } catch (error) {
      ztoolkit.log("Could not refresh item tree:", error);
    }
  }

  static async registerExtraColumn() {
    await Zotero.ItemTreeManager.registerColumns([
      {
        pluginID: config.addonID,
        dataKey: "ccfInfo",
        label: getString("ccf-info"),
        dataProvider: (item: Zotero.Item, dataKey: string) => {
          try {
            // 确保是正常条目，不是note或附件
            if (
              !item ||
              !item.itemTypeID ||
              item.isNote() ||
              item.isAttachment()
            ) {
              return "";
            }

            const data = ExampleFactory.getCCFInfoFromNote(item);
            // Old versions appended the title edit distance to guessed ranks.
            return /\?ED:\d+$/.test(data.ccfInfo)
              ? getString("legacy-unverified")
              : data.ccfInfo;
          } catch (error) {
            ztoolkit.log("Error in ccfInfo dataProvider:", error);
            return "";
          }
        },
        zoteroPersist: ["width", "hidden", "sortDirection"],
      },
      {
        pluginID: config.addonID,
        dataKey: "citationNumber",
        label: getString("citation-number"),
        dataProvider: (item: Zotero.Item, dataKey: string) => {
          try {
            // 确保是正常条目，不是note或附件
            if (
              !item ||
              !item.itemTypeID ||
              item.isNote() ||
              item.isAttachment()
            ) {
              return "";
            }

            const data = ExampleFactory.getCCFInfoFromNote(item);
            const result = String(data.citationNumber ?? "");
            return result;
          } catch (error) {
            ztoolkit.log("Error in citationNumber dataProvider:", error);
            return "";
          }
        },
        zoteroPersist: ["width", "hidden", "sortDirection"],
      },
    ]);
  }

  // Share one queue across menu actions and automatic imports. DBLP permits
  // two requests per second for clients that identify their app and version.
  private static pending = Promise.resolve();
  private static nextRequest = 0;

  private static active?: ReturnType<typeof ExampleFactory.createBatch>;

  private static showProgress() {
    try {
      const popup = new ztoolkit.ProgressWindow(getString("paper-info-update"), {
        closeOnClick: true,
      });
      popup.createLine({
        text: getString("requesting-citation-single"),
        progress: 0,
      });
      // Toolkit defaults to five seconds unless show(0) is used.
      popup.show(0);
      return popup;
    } catch (error) {
      ztoolkit.log("Could not show CCF progress:", error);
      return undefined;
    }
  }

  private static createBatch() {
    return {
      popup: this.showProgress(),
      total: 0,
      done: 0,
      complete: 0,
      partial: 0,
      unmatched: 0,
      failed: 0,
    };
  }

  private static updateProgress(
    batch: ReturnType<typeof ExampleFactory.createBatch>,
  ) {
    const { popup, total, done, complete, partial, unmatched, failed } = batch;
    const finished = done === total;
    if (finished) this.active = undefined;
    if (!popup) return;
    try {
      const percent = Math.floor((done * 100) / total);
      const text = finished
        ? getString("batch-results", {
            args: { total, complete, partial, unmatched, failed },
          })
        : getString("batch-progress", { args: { done, total, percent } });
      popup.changeLine({
        text,
        progress: percent,
        // Toolkit's legacy tick/cross icons are missing in Zotero 10.
        icon: finished
          ? `chrome://${config.addonRef}/content/icons/favicon@0.5x.png`
          : undefined,
      });
      if (finished) popup.startCloseTimer(failed ? 8000 : 4500);
    } catch (error) {
      // Dismissing a progress window must not interrupt a running batch.
      ztoolkit.log("Could not update CCF progress:", error);
    }
  }

  private static async updateItem(item: Zotero.Item): Promise<Outcome> {
    const delay = this.nextRequest - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    if (!addon.data.alive) return "failed";
    const title = item.getField("title");
    this.nextRequest = Date.now() + 550;
    const [ccfInfo, result] = await Promise.all([
      PaperInfo.getPaperCCFRank(item, title),
      PaperInfo.getPaperCitationNumber(item, title),
    ]);
    if (!addon.data.alive) return "failed";
    const saved = await this.saveCCFInfoToNote(
      item,
      ccfInfo,
      result.citationNumber,
      result.citation,
    );
    return saved ? outcome(ccfInfo, result.citationNumber) : "failed";
  }

  public static async handleGetCCFInfo(items: Zotero.Item[]) {
    const papers = items?.filter((item) => item.isRegularItem?.() !== false);
    if (!papers?.length) return;
    // Manual refreshes and automatic imports share a queue and one counter.
    const batch = (this.active ??= this.createBatch());
    batch.total += papers.length;
    this.updateProgress(batch);
    for (const item of papers) {
      this.pending = this.pending.then(async () => {
        if (!addon.data.alive) return;
        let status: Outcome = "failed";
        try {
          status = await this.updateItem(item);
        } catch (error) {
          ztoolkit.log("Error updating CCF info:", error);
        } finally {
          if (addon.data.alive) {
            batch[status]++;
            batch.done++;
            this.updateProgress(batch);
          }
        }
      });
    }
    await this.pending;
  }

  static closeProgress() {
    const batch = this.active;
    this.active = undefined;
    batch?.popup?.close();
  }

  static registerRightClickMenuItem() {
    const doc = ztoolkit.getGlobal("document");
    const menu = doc.getElementById("zotero-itemmenu");
    if (!menu) return;

    const menuIcon = `chrome://${config.addonRef}/content/icons/favicon@0.5x.png`;
    // Toolkit 5.2 removed Menu. UITool supports the same XUL menu on Zotero 7+
    // and removes the registered element when the toolkit is unregistered.
    ztoolkit.UI.appendElement(
      {
        tag: "menuitem",
        namespace: "xul",
        id: "zotero-itemmenu-get-ccf-info",
        removeIfExists: true,
        enableElementRecord: true,
        attributes: {
          label: getString("get-ccf-info"),
          class: "menuitem-iconic",
          image: menuIcon,
        },
        listeners: [
          {
            type: "command",
            listener: () => {
              const items = ZoteroPane.getSelectedItems();
              void ExampleFactory.handleGetCCFInfo(items);
            },
          },
        ],
      },
      menu,
    );
  }

  static registerNotifier() {
    if (addon.data.notifierID !== undefined) return;

    const callback = {
      notify: async (
        event: string,
        type: string,
        ids: Array<string | number>,
        extraData: { [key: string]: any },
      ) => {
        if (!addon?.data.alive) {
          this.unregisterNotifier(notifierID);
          return;
        }
        addon.hooks.onNotify(event, type, ids, extraData);
      },
    };

    const notifierID = Zotero.Notifier.registerObserver(callback, ["item"]);

    // The observer belongs to the plugin, not to the first main window.
    addon.data.notifierID = notifierID;
  }

  static async exampleNotifierCallback(regularItems: any) {
    // 等待 10s 以防止 Zotero 未完成条目添加
    await new Promise((resolve) => setTimeout(resolve, 10000));
    if (!addon?.data.alive) return;
    await ExampleFactory.handleGetCCFInfo(regularItems);
  }

  static unregisterNotifier(notifierID = addon.data.notifierID) {
    if (notifierID === undefined) return;
    Zotero.Notifier.unregisterObserver(notifierID);
    if (addon.data.notifierID === notifierID) delete addon.data.notifierID;
  }
}
