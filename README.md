# Zotero CCF Info

[![zotero target version](https://img.shields.io/badge/Zotero-10-green?style=flat-square&logo=zotero&logoColor=CC2936)](https://www.zotero.org) [![Using Zotero Plugin Template](https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?style=flat-square&logo=github)](https://github.com/windingwind/zotero-plugin-template) <img src="https://img.shields.io/github/stars/TimeTrapzz/zotero-ccf-info?style=social" alt="GitHub stars">

This is a plugin for easily obtaining the ccf rating of a paper, the corresponding conference/journal and the number of citations in [Zotero](https://www.zotero.org/).

> [!IMPORTANT]
> **Maintenance notice:** I no longer use Zotero myself. This project is now
> maintained entirely by OpenAI Codex on a best-effort basis. I no longer
> personally test each release in Zotero. Reproducible bug reports and community
> contributions are welcome.
>
> **维护说明：** 由于本人已不再使用 Zotero，本项目现由 OpenAI Codex 全权负责日常维护，
> 本人不再亲自测试每次发布。维护以尽力而为为原则，欢迎提交可复现的 Bug 和 PR。

# Usage

You can obtain the CCF information of the corresponding paper by selecting one or more entries and clicking "Get CCF Info" in the right-click menu.

![image](https://github.com/user-attachments/assets/5a2b939b-1a20-4b93-ba36-5170124be886)

# Citation counts / 引用次数

CCF lookups send the paper title to the [DBLP publication search API](https://blog.dblp.org/2026/12/16/introducing-our-new-dedicated-home-for-automated-api-access-to-dblp/).
The plugin matches the title against up to 200 hits and looks up the venue
in its local CCF catalog. Batch updates run one paper at a time.

For a missing DBLP match or a CoRR-only record, the plugin checks explicit
NeurIPS venue metadata in Zotero. For unresolved OpenReview forum or PDF
links it sends only the note ID from the link to the OpenReview v2 API. A matching
title and accepted main-conference venue ID are required to change the result.
If access is denied or the record is inconclusive, the DBLP result is kept.

The **Citations** column uses AMiner first. If its search endpoint returns
HTTP 404 or 410, the plugin queries [OpenAlex](https://help.openalex.org/api/authentication/)
by DOI, or by title if no valid DOI is available. These requests also apply to
automatic imports. OpenAlex limits anonymous usage. Check the **CCF Info &
Citations** child note for the source, retrieval time, matched title and record
link (when available). Existing notes remain readable. Refresh a paper to retry
a failed lookup.

Counts can differ across databases and versions of a paper. Both sources
require an exact title match after normalizing case, whitespace and common
typographic differences. DOI lookups also require a matching DOI. Title
searches inspect up to 100 AMiner records or 10 OpenAlex records.

| Display       | Meaning                                                        |
| ------------- | -------------------------------------------------------------- |
| `0`           | The source returned zero citations for a matching title.       |
| `Not Found`   | No matching title was found on the returned page.              |
| `Unavailable` | A matching record has a missing or invalid citation count.     |
| `Ambiguous`   | Matching titles have conflicting citation counts.              |
| `Error: ...`  | The request failed or the source returned an invalid response. |

For a discrepancy, check the matched title and source link in the note, then
search the full paper title in [Google Scholar](https://scholar.google.com/).
Report an incorrect title match separately from a difference between databases.
Google Scholar is not queried automatically; see its
[access guidance](https://scholar.google.com/intl/en/scholar/help.html#export).

**中文说明** 插件将标题发送至 DBLP 新版检索接口，根据匹配的会议或期刊查询本地 CCF 目录。
DBLP 未匹配或仅有 CoRR 记录时，插件会检查条目中的 NeurIPS 会议信息。仍无法判断且条目链接指向
OpenReview 论坛或 PDF 时，插件仅向 OpenReview v2 接口发送论文 ID。只有标题匹配且记录确认主会录用时
才会更新评级。接口不可用或证据不足时保留原结果。
引用次数优先查询 AMiner。若接口返回 404 或 410，插件会用 DOI 查询 OpenAlex，
没有有效 DOI 时按标题查询。自动导入条目也会执行这些查询。OpenAlex 对匿名访问有额度限制。
不同数据库的引用统计可能不同，请在“CCF Info & Citations”子笔记中核对来源、查询时间和匹配记录。
对已有错误的条目，右键选择“获取 CCF 信息”可重新查询。标题未匹配显示 `Not Found`，
引用数缺失显示 `Unavailable`，同名记录的引用数冲突显示 `Ambiguous`，只有来源明确返回零才显示 `0`。

# Add missing journal/conference information

If an officially ranked journal or conference is missing, add it to
`ccfRankList` in `src/modules/getPaperInfo.ts`. The format is as follows:

```json
{
  "/conf/icml": {
    "rank": "A",
    "abbr": "ICML",
    "full": "International Conference on Machine Learning",
    "url": "/conf/icml",
    "dblp": "/conf/icml/icml"
  }
}
```

Notable venues that are not in the CCF catalog belong in the separate
`notableVenues` list. They are displayed as `CCF-None <venue>` and must not be
assigned an unofficial CCF rank.

Then, you can submit a PR to add the missing information.

# Contributors

- [TimeTrapzz](https://github.com/TimeTrapzz): Zotero Plugin Rewrite and Adaptation
- [tojunfeng](https://github.com/tojunfeng): Plugin Core Logic Implementation
