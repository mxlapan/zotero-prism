<div align="center">

<img src="addon/content/icons/favicon.png" width="80" height="80" alt="Zotero Prism" />

# Zotero Prism · 棱镜

**为 Zotero 提供文库可视化、AI 问答、全文翻译与阅读管理**

<sub>Reading analytics, an AI copilot and full-text translation for Zotero.</sub>

[![License](https://img.shields.io/badge/license-AGPL--3.0--or--later-informational)](LICENSE)
[![Zotero](https://img.shields.io/badge/Zotero-7%20%2F%208%20%2F%209%20%2F%2010-red)](https://www.zotero.org/)
[![Free](https://img.shields.io/badge/%E5%85%8D%E8%B4%B9%E5%BC%80%E6%BA%90-never%20sold-brightgreen)](#免责声明)

[安装](#安装) · [功能](#功能) · [快捷键](#快捷键) · [设置](#设置) · [关于](#关于) · [免责声明](#免责声明)

</div>

> [!IMPORTANT]
> **本插件免费开源，发布和使用均不收取任何费用。**
> 官方发布渠道仅有本仓库及其 [Releases 页面](https://github.com/mxlapan/zotero-prism/releases)，其他来源的安装包均非作者发布。

<table>
<tr>
<td width="50%" valign="top">
<a href="#spectrum--文库可视化"><img src="docs/images/thumb-spectrum.png" alt="文库可视化" /></a>
<p><b>Spectrum · 文库可视化</b><br />阅读热力、期刊分区、被引数、评分、关系图谱、标注管理</p>
</td>
<td width="50%" valign="top">
<a href="#lens--ai-助手"><img src="docs/images/thumb-lens.png" alt="AI 助手" /></a>
<p><b>Lens · AI 助手</b><br />浮窗问答、阅读器侧边栏、划词解释、AI 笔记、语义检索</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="#refract--翻译"><img src="docs/images/thumb-refract.png" alt="全文翻译" /></a>
<p><b>Refract · 翻译</b><br />阅读器内全文翻译，译文保持原文版式；另有划词翻译与双语对照笔记</p>
</td>
<td width="50%" valign="top">
<a href="#beam--阅读管理"><img src="docs/images/thumb-beam.png" alt="阅读管理" /></a>
<p><b>Beam · 阅读管理</b><br />阅读节律、标注复习、引文缺口、观点矩阵、新文追踪</p>
</td>
</tr>
</table>

四个模块均可在设置中单独关闭。

## 安装

1. 从 [Releases](https://github.com/mxlapan/zotero-prism/releases) 下载最新的 `zotero-prism.xpi`
2. 在 Zotero 中打开「工具 → 插件」，点击右上角的 ⚙，选择「Install Add-on From File」，选中下载的文件即可

支持 Zotero 7、8、9、10。

<details>
<summary>从源码构建</summary>

```bash
npm install
npm run build
npm start
```

</details>

## 功能

### Spectrum · 文库可视化

为文库列表增加阅读热力、期刊分区、被引数等列，并提供条目面板、标注管理与关系图谱。

![文库列表](docs/images/library.png)

<sub>标题底色表示每一页的阅读停留时长，停留越久颜色越深；未读条目以粗体显示。</sub>

- **阅读热力**：按页记录停留时长，仅在窗口处于前台时计时；既可显示为标题底色，也可单独成列
- **期刊分区**：使用 easyScholar 完整数据集；未配置密钥时，改用内置分区表（涵盖 CCF、中科院分区及 JCR 常见期刊）
- **被引数**：数据来自 Semantic Scholar、OpenAlex 与 Crossref，首选数据源不可用时自动切换
- **标签分列**：「标签」列显示全部标签，「#标签」列仅显示以 `#` 开头的标签。导入元数据时常附带大量关键词，分列之后，自建标签不会被淹没

<table>
<tr>
<td width="50%" valign="top">

<img src="docs/images/item-pane.png" alt="条目面板" />

**条目面板**：「探索」分区显示阅读时长、覆盖率与按颜色统计的标注；另有「反向链接」（引用了本文标注的笔记）与「附件」两个分区。

</td>
<td width="50%" valign="top">

<img src="docs/images/annotations.png" alt="标注管理" />

**标注管理**（`Ctrl/Cmd + Shift + H`）：汇总全部文献的标注，支持按颜色筛选与 `&&` / `||` 组合搜索，点击即可跳转至原文。

</td>
</tr>
</table>

![关系图谱](docs/images/graph.png)

<sub>关系图谱（工具 → 棱镜 Prism → 关系图谱）：连线依据 Zotero 的「相关条目」、共有标签与已获取的引文关系。标签越少见，连线越强；被三成以上条目共用的标签（如阅读状态）不参与连线。</sub>

<details>
<summary>其他功能</summary>

| 功能 | 说明 |
| --- | --- |
| 评分列 | 点击第 N 颗星即评 N 分，再次点击清除 |
| 未读加粗 | 阅读时长不足 90 秒视为未读，也可手动标记 |
| 标注密度列 | 以条形图显示每页的标注字数 |
| #标签规则 | 支持 `#` 前缀（显示时去除 `#`）、`~` 排除与 `/^#(.+)/` 正则，并可用 `from=to,` 重命名 |
| 被引数细分 | 将 Semantic Scholar 的被引数细分为 Highly Influential / Background / Methods / Results |
| 嵌套标签 | 以 `#方法/问卷` 的形式组成标签树，点击筛选，右键可重命名或删除整个分支 |
| 视图组 | 保存、切换与删除列布局（工具 → 棱镜 Prism → 视图组） |
| 快速筛选 | 按条目类型筛选（工具 → 棱镜 Prism → 快速筛选），清除筛选时一并删除临时检索 |
| 标签组 | 将当前打开的阅读标签页保存为命名组，之后可一键恢复 |
| 文献矩阵 | 按颜色或标签规则将多篇文献的标注整理成表格，可导出为笔记或生成 AI 综述 |
| 标注颜色命名 | 为每种高亮颜色命名，文献矩阵与 AI 功能均使用该名称 |
| 附件分区 | 打开附件、在新窗口中打开、预览首页文本 |

</details>

### Lens · AI 助手

在 Zotero 中直接向大模型提问。浮窗、阅读器侧边栏与划词弹窗均可使用，回答可保存为笔记。

![浮窗问答](docs/images/ai-panel.png)

<sub>浮窗问答（`Ctrl/Cmd + /`），选择「问本文」后提问。发送给模型的全文附有页码标记，因此回答中的 (p. N) 与原文页码一致；公式以 LaTeX 渲染。</sub>

<table>
<tr>
<td width="50%" valign="top">

<img src="docs/images/ai-sidebar.png" alt="阅读器侧边栏" />

**阅读器侧边栏**：上方选择上下文（本页 / 全文 / 选中内容 / 元数据 / 无上下文），下方为快捷命令。图为在第 5 页执行「总结本页」的结果。

</td>
<td width="50%" valign="top">

<img src="docs/images/ai-outline.png" alt="AI 大纲笔记" />

**AI 大纲笔记**：右键条目，选择「棱镜 Prism → AI 大纲 → 笔记」。每条要点前的页码均可点击，跳转至 PDF 对应页。

</td>
</tr>
</table>

- **划词弹窗**：翻译、解释、追问；结果显示在独立面板中，可拖动标题栏移动、拖动右下角调整大小，生成完成后可直接修改，再复制或「存为批注」（以修改后的内容为评论，在选中文字上生成标注）
- **解释 / 翻译标注**：右键标注选择「棱镜：解释这条标注」或「棱镜：翻译这条标注」，结果同样在面板中显示，确认或修改后点击「写入标注」才会写入评论
- **标注弹窗**：点击高亮后弹出的标注框可拖动顶部横条移动，拖动右下角调整宽度与评论区高度，尺寸会记住
- **AI 笔记**：总结、大纲、按模板填写笔记（兼容 Better Notes 模板）、文献鸟瞰（生成 Markdown 文件，可在 Obsidian 中打开）、推荐标签；生成完成后自动打开
- **AI 标注**：由模型挑选关键句，在 PDF 上生成真实的高亮标注；无法定位的句子改为页内便签
- **语义检索**：在本地建立索引，结合向量检索与 BM25；未配置 Embedding 或尚未建立索引时，改用关键词检索
- **编辑回答**：浮窗与侧边栏中的回答均可选中复制；点击「编辑」可修改回答，之后存为笔记、复制或继续追问都使用修改后的内容
- **回答存档**：一键保存为子笔记，同时记录所用模型、提示词与来源；也可追加到当前笔记
- **模型接入**：支持 OpenAI / DeepSeek / 硅基流动 / Kimi / 智谱 / Ollama / LM Studio / 中转服务及 Anthropic，可保存多套配置
- **网页联动**：安装插件自带的浏览器扩展后，在已登录的 ChatGPT / Claude / Gemini / 豆包 / Kimi / DeepSeek / 千问 / 元宝 / 智谱网页中点击「Connect」，即可通过网页版问答

<details>
<summary>自定义提示词</summary>

内置 12 条提示词，也可自行添加。提示词中的 `${...}` 会作为 JavaScript 执行，例如：

```
回答下面这篇论文的问题，引用时标注页码。

问题：${P.question}

--- 论文 ---
${await P.fullText()}
```

可用变量与函数：`P.question` `P.selection` `P.item` `P.items` `P.meta()` `P.abstract()`
`await P.fullText()` `await P.pageText()` `await P.pages(3,6)` `await P.annotations()`
`await P.search(q)` `await P.libraryTags()` `P.itemsMeta()`，以及 `Zotero`、`ZoteroPane` 对象。

</details>

### Refract · 翻译

在阅读器中将整篇 PDF 译为中文。译文逐行对应原文位置，分栏、行距与缩进保持不变。

![并排对照](docs/images/reader-compare.png)

<sub>按 `Ctrl/Cmd + Shift + B` 开始翻译或切换回原文。图为「并排对照原文」模式：左侧为译文，右侧为原文及你的高亮，滚动任意一侧即可对齐另一侧。可在棱镜菜单切换「同步滚动」。开启并排对照后，打开其他有译文的 PDF 时也会自动并排；关闭后不再自动并排，其他 PDF 中已打开的分栏不受影响。</sub>

<table>
<tr>
<td width="50%" valign="top">

<img src="docs/images/selection-translate.png" alt="划词翻译" />

**划词翻译**：选中文字后，在弹出的选区菜单中点击「翻译」。

</td>
<td width="50%" valign="top">

<img src="docs/images/bilingual-note.png" alt="双语对照笔记" />

**双语对照笔记**：逐段中英对照，每段附有页码链接，点击即可跳回 PDF。

</td>
</tr>
</table>

- **译文自动保存**：翻译结果随文献保存，重新打开 PDF 时直接显示上次的译文，无需重新解析和请求（可在设置中关闭）。若打开时仍显示原文，可从阅读器的棱镜菜单选择「恢复本地译文」，只加载与当前 PDF 匹配的副本。永久删除文献时，保存的译文与公式标记一并删除；移到回收站时保留
- **编辑译文**：双击译文段落，或右键选择「棱镜：编辑这段译文」，即可修改；修改随译文一起保存，重新翻译时保留，也可一键恢复机器译文
- **选中与复制**：在译文上拖选时显示选区，复制得到的是选区内的译文；右键也可单独复制某一段
- **高亮对应到译文**：原文中的高亮与下划线显示在对应的译文句子上，而不是停留在原文的位置
- **仅译正文**：页眉页脚、期刊名、DOI、版权声明、邮箱、作者与单位、页码及表格数据均保留原文（可关闭）
- **跳过公式与参考文献**：公式整块跳过；自 References 起至文末均不翻译
- **手动保护公式**：若公式被误译，右键译文块选择「棱镜：标记为公式（不翻译）」。跨多行的公式可在棱镜菜单选择「框选公式（不翻译）」，拖框覆盖同一页内各块的中心，松开确认，Esc 取消。标记保存在本机，重开或重新翻译同一附件时仍生效。选错时使用「撤销上次公式标记」；如标记后重新翻译过，撤销后可选择「补译未完成的段落」翻译该处
- **个人术语库**：为术语指定固定译法，全文翻译、划词翻译、标注与摘要翻译统一使用，跨文献通用。可在阅读器中选中术语后通过弹窗或右键菜单「加入术语库」，或使用棱镜菜单中的「AI 提取术语」从当前文献中提取并逐条确认；在「设置 → 翻译 → 术语库」中检索、编辑、删除，支持 CSV / TSV / JSON 导入导出。术语库变更后，棱镜菜单中的「按术语库更新译文」仅重新翻译受影响的段落，手动修改的译文保持不变
- **18 种翻译引擎**：免密钥的 Google、火山翻译、MyMemory；需填写密钥的 DeepL、微软、Google Cloud、Amazon Translate、Yandex Cloud、百度（支持学术论文、生物医药等领域翻译）、有道、腾讯云、阿里云、火山引擎、彩云小译、小牛；自行部署的 DeepLX、LibreTranslate；以及你配置的 AI 模型。免密钥引擎出错时，剩余段落自动改由其他免密钥引擎完成；AI 模型与需要密钥的引擎不会自动换用其他引擎，未完成的段落保留原文，可在棱镜菜单中选择「补译未完成的段落」，由当前选用的引擎继续翻译
- **术语注释**（可选）：在难懂术语首次出现处显示简短说明，如「激发效应〔新碳输入促进旧碳分解〕」；译文中找不到对应译法时改为悬停显示。每篇文献额外请求一次 AI 模型，适用于任意翻译引擎。注释不写入译文，可随时在棱镜菜单中显示或隐藏，无需重新翻译
- **标题与摘要批量翻译**：结果可保存为笔记、追加到摘要或写入 Extra 字段
- **版面重建服务**（可选）：调用 pdf2zh / MinerU / Doc2X 生成重新排版的译文 PDF，并附加到条目下

<details>
<summary>排版与断句细节</summary>

- 分栏位置由三类信号共同判定（行的投票、空白通道、栏的起始位置），两栏基线不齐或标题横跨整页时同样适用
- 被分栏或换页截断的段落，先拼接成完整句子再送翻译，连字符自动接合，译文再按原比例分回两处；是否为同一段依据版面判断（末行排满、句子未结束、下一栏首行无缩进），中日韩文同样适用，中间隔着图表标题也能接上
- 编号列表的悬挂缩进不会被误判为新段落；旋转排版的文字（如 arXiv 页边编号）不参与排版
- 空间不足时自动缩小字号，中文断行遵循避头尾规则；字号、行距与字体均可调整
- 对照笔记可选择逐段或逐句配对；逐句模式下仍按段落发送请求，避免免费引擎因上千次请求而变慢
- 按住 `Ctrl/Cmd` 点击可查看单个文本块的原文；译文按段缓存在本地，换用其他引擎完成的段落同样命中缓存；AI 译文按模型分别缓存，更换模型后不会显示旧模型的译文
- 某个免密钥引擎连接失败或连续超时后，十分钟内直接改用其他免密钥引擎，不再逐段等待超时
- 使用 AI 模型翻译时，模型不接受的参数（如部分新模型的温度）会自动去掉后重试，并在本次运行期间记住；DeepSeek、通义千问、豆包、GLM、Kimi 等模型自动关闭思考，GPT-5 系列与通过 Anthropic 接口调用的 Claude 5 系列改用较低的思考强度
- AI 模型漏译的段落会再次请求；回答因达到最大 tokens 而中断时，未完成的部分拆成更小的批次重新翻译
- 术语匹配忽略大小写（词内含大写的术语如 pH、CUE 除外），空格与连字符视为等同，并匹配英文常规复数；重叠时取最长的术语
- 术语的使用方式因引擎而异：AI 模型将段落中出现的术语及译法随请求发送，由模型结合上下文使用；DeepL 将术语库同步为账户中的术语表（源语言为「自动检测」时仅对英文原文生效）；微软翻译使用动态词典标记；其余引擎默认在发送前将术语替换为指定译法（可关闭）。翻译缓存按段落所含术语区分，修改译法后不会读到旧缓存

</details>

### Beam · 阅读管理

统计阅读情况，安排标注复习，查找文库中缺少的文献，并追踪新发表的论文。

![仪表盘](docs/images/dashboard.png)

<sub>仪表盘（`Ctrl/Cmd + Shift + D`）：阅读节律、今日待复习的卡片、「继续阅读」书架与引文缺口雷达。</sub>

| 功能 | 说明 |
| --- | --- |
| **阅读节律** | 今日阅读分钟数、连续阅读天数、近 12 周的活跃热力图，以及「继续阅读」书架 |
| **标注复习** | 新标注自动加入复习队列，按 1、3、7、16、35、90 天的间隔出现；点击卡片即可跳转到对应页 |
| **引文缺口雷达** | 统计被你的文献反复引用、而文库中尚未收录的论文，可按 DOI 一键导入 |
| **观点 × 证据矩阵** | 由 AI 提取论点，再逐篇判断文献对其支持、反驳、不明确或未涉及 |
| **新文追踪** | 追踪某篇文献的新增引用或某个 arXiv 检索式，有新结果时生成一篇摘要笔记 |

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl/Cmd + /` | 浮窗问答 |
| `Ctrl/Cmd + Shift + D` | 仪表盘 |
| `Ctrl/Cmd + Shift + H` | 标注管理 |
| `Ctrl/Cmd + Shift + B` | 全文翻译 / 切换原文（B 即 bilingual） |

## 设置

<p align="center"><img src="docs/images/settings.png" width="598" alt="设置" /></p>

位于「设置 → Prism」，共分五页：

| 分页 | 内容 |
| --- | --- |
| 通用 | 各模块开关、快捷键一览 |
| AI | 模型、密钥、温度、系统提示词、配置档、Embedding、索引、网页联动、提示词库 |
| 翻译 | 引擎与密钥、目标语言、仅译正文、跳过公式、术语注释、并发数、覆盖层排版、术语库、版面重建服务 |
| 文库 | 列开关、热力颜色、#标签规则、分区数据与 easyScholar 密钥、被引数据源、颜色命名 |
| 实验室 | 阅读目标、复习节奏、缺口阈值、追踪列表 |

<details>
<summary>数据存放位置</summary>

| 位置 | 内容 |
| --- | --- |
| `<数据目录>/prism/reading.json` | 每页阅读时长 |
| `<数据目录>/prism/rhythm.json` | 每日统计 |
| `<数据目录>/prism/review.json` | 复习卡片 |
| `<数据目录>/prism/index.json` | 语义索引 |
| `<数据目录>/prism/references.json` | 参考文献缓存 |
| `<数据目录>/prism/citations.json` `ranks.json` `translation-cache.json` | 被引、分区与翻译缓存 |
| `<数据目录>/prism/translations/` | 全文译文，每个附件一个文件 |
| `<数据目录>/prism/glossary.json` | 术语库 |
| `<数据目录>/prism/formulas.json` | 手动标记的公式区域 |
| Zotero 同步设置 | 标注颜色命名 |
| 条目的 Extra 字段 | `prism-rating` / `prism-read` |

</details>

<details>
<summary>代码结构</summary>

```
src/
├── lib/            markdown（markdown-it + KaTeX + hljs）、向量索引、力导向图
├── utils/          偏好、存储、HTTP（含 SSE 流式）、文本切分、条目与 PDF 访问、DOM
└── modules/
    ├── spectrum/   列、阅读计时、被引、分区、颜色、标注管理、面板分区、图谱、标签页
    ├── lens/       模型接入、网页联动、提示词、检索、对话、浮窗、侧边栏、AI 应用
    ├── refract/    翻译引擎、版面分析、覆盖层、元数据翻译、版面重建服务
    ├── beam/       复习、引文缺口、观点矩阵、追踪、仪表盘
    ├── reader.ts   阅读器集成（划词、工具栏、右键菜单、阅读计时）
    ├── menus.ts    菜单
    ├── keys.ts     快捷键
    └── prefsPane.ts 设置界面
```

</details>

## 关于

Zotero Prism（棱镜）由 mxlapan 开发，使用 TypeScript 编写。

插件不含广告，不做推广。源代码全部公开，欢迎审阅与指正；问题与建议请提交至 [Issues](https://github.com/mxlapan/zotero-prism/issues)。

本页截图均取自专门的演示文库：条目为虚构数据，阅读器中的 PDF 是一篇以 CC BY 4.0 协议发布的 arXiv 论文；AI 截图中的回答由 deepseek-v4-pro 生成，未作修改。

## 免责声明

**一、免费原则**

本插件没有付费版本，也不发放激活码或会员资格。作者拒绝任何个人或机构以任何形式出售本插件，包括原样或修改后出售、捆绑进付费产品或付费社群；严禁将本插件用于商业牟利。

**二、合法使用原则**

使用本插件翻译和处理文献时，请遵守所在地的法律法规、文献的版权与许可条款，以及所调用的翻译服务和大模型服务的使用条款。

**三、免责原则**

本插件按现状提供，不附带任何形式的担保。AI 生成的回答、摘要、标签与译文可能存在错误，引用前请核对原文。因使用本插件造成的数据丢失或其他后果，作者不承担责任；建议定期备份 Zotero 数据目录。

**四、安全原则**

作者保证经官方渠道发布的安装包不含恶意代码，也不含任何统计或数据收集代码。插件仅在执行你发起或设定的任务时联网：查询被引数、分区、参考文献与新文时，发送 DOI、arXiv 编号、标题或刊名；翻译、提问与建立语义索引时，发送相应的文本。发送对象仅限于[致谢](#致谢)中列出的数据来源，以及你在设置中选定的翻译与模型服务。API 密钥仅保存在本机的 Zotero 偏好中。对于第三方修改或转发的版本，作者不作任何保证。

## 许可证

本项目以 [AGPL-3.0-or-later](LICENSE) 协议开源，Copyright © 2026 mxlapan。名称与图标的使用说明见 [NOTICE.md](NOTICE.md)。

## 致谢

- [zotero-plugin-toolkit](https://github.com/windingwind/zotero-plugin-toolkit) / [zotero-plugin-scaffold](https://github.com/northword/zotero-plugin-scaffold)
- Zotero 插件生态中已有许多优秀作品，它们的设计为本项目带来了诸多启发
- 数据来源：Semantic Scholar、OpenAlex、Crossref、arXiv、easyScholar
