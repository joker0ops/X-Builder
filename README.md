# X-Builder 多类型文档编辑器

X-Builder 是面向 Windows、macOS 和 Linux 的本地桌面工作台。0.6.0 开发版可在同一窗口编辑图形、Markdown、JSON 和表格。你可以直接打开文件，或在项目中管理词典、跨文档引用和 Git 分支。智能体通过本机 MCP 或手工交换提出建议，用户在原编辑器审阅、撤销和保存。

**[打开可交互原型](docs/workbench.html)**　·　[增补版 PRD](docs/PRD.md)　·　[开发方案](docs/development-plan.md)　·　[验收清单](docs/acceptance.md)　·　[需求追踪表](docs/traceability.md)

## 桌面版 0.6.0 · R3

按 **Ctrl+Shift+I**（macOS 菜单映射为 **⌘+Shift+I**）打开“智能体协作”。可以先在本机整理一份需求草稿，或只选中图里的一个节点，请外部工具给出改字建议。文档编辑无需安装智能体。用[交付流程示例](docs/r3-guide.md#第一次试用)可在本机试完导出、审阅、撤销和保存。

| 任务 | 入口与说明 |
|---|---|
| 按对象分享、审阅提案、处理保存冲突 | [协作入门与操作边界](docs/r3-guide.md) |
| 连接 MCP 客户端、核对版本与授权 | [本机连接](docs/r3-bridge.md) · [通用 Skill](skills/x-builder/SKILL.md) · [17 项操作](skills/x-builder/references/operations.md) |
| 选择规格、检查候选改动与验证报告 | [开发交接](docs/r3-handoff.md) · [报告字段](skills/x-builder/references/handoff.md) |
| 核对支持的系统与未验事项 | [Windows 运行记录](evidence/r3/README.md) · [60 组验收矩阵](docs/r3-acceptance.md) · [性能实测](docs/r3-performance.md) |

本轮在 Windows x64 验证。macOS 和 Linux 仍需实机验收，安装包未签名。工具桥默认关闭，应用不代替用户向外部发送文件，也不主动执行仓库命令。

![在图形编辑器中核对智能体提出的节点文字修改](evidence/r3/r3-review.png)

### 项目与专业编辑

![从笔记追踪交付说明和业务词典的双向关系](evidence/r2/r2-graph.png)

从欢迎页的“新建项目”开始。试着新建一份 Markdown 说明和一份 JSON 数据，互相关联，再移动文件检查引用。也可直接在图形编辑器选择九种模板，绘制流程、泳道、时序图和可跳转的 UI 页面。

| 想做的事 | 操作指南 |
|---|---|
| 画图、避障、格式刷、图层、组件、预览与导出 | [图形编辑器](docs/r2-diagram.md) · [时序图实机截图](evidence/r2/diagram-r2.png) |
| 转换 Mermaid、引用本地图形、校验 JSON Schema、检查决策表 | [Markdown、JSON 和表格](docs/r2-data.md) |
| 导入资料、移动并修复链接、关联词条、撤销与中断恢复 | [项目和图谱](docs/r2-project.md) |
| 预览允许读取的文档、收紧规则、切换 Git 分支 | [读取规则和分支](docs/r2-policy.md) |

[Windows R2 验收与未测范围](evidence/r2/README.md) · [桌面格式与限制](docs/desktop-guide.md)

### 独立文件示例

![Windows 桌面版打开订单流程、表格、JSON 和 Markdown](evidence/r1/r1-mixed-diagram.png)

| 试用文档 | 可以在桌面程序里完成的操作 | 实机界面 |
|---|---|---|
| [交付流程](fixtures/delivery/交付流程.xdiagram) | 从图形库拖入判断节点，从端口拖出连线，双击改字。按住 Shift 多选，跨页粘贴，导出 SVG 或 PNG | [画布](evidence/r1/r1-mixed-diagram.png) |
| [交付说明](fixtures/delivery/交付说明.md) | 直接编辑标题，勾选任务，插入表格，定位大纲。在可视、源码、分栏和只读间切换 | [Markdown](evidence/r1/r1-mixed-markdown.png) |
| [配送数据](fixtures/delivery/配送数据.json) | 美化或压缩，查看诊断，从结构树定位原文、复制 JSON Pointer。需要注释时另存为 .jsonc | [JSON](evidence/r1/r1-mixed-json.png) |
| [出库订单](fixtures/delivery/出库订单.xtable) | 以 F2 编辑单元格，设置字段类型、筛选、排序、粘贴矩阵。导出时选择原始顺序或可见行 | [表格](evidence/r1/r1-mixed-table.png) |

点击首页卡片新建同类型文档，点击卡片右侧文件夹打开已有文件。进入工作台后从顶栏“新建”切换文档类型。Ctrl+Shift+N 打开独立窗口。打开同一文件会定位到原窗口，保留尚未保存的修改。

[查看 R1 历史验收记录](evidence/r1/README.md) · [文档格式与已知限制](docs/desktop-guide.md)

### 运行桌面版

Windows 本机开发包可直接启动 `release/win-unpacked/X-Builder.exe`，需保留其同目录文件。也可使用 `release/` 下对应版本的 x64 安装包。开发包未签名，安装、卸载与系统默认关联仍待实测。macOS 和 Linux 待各自验收。

从干净检出构建需 Node.js 24 和 npm。首次安装需下载锁定的依赖及 Electron 运行时。在项目根目录运行以下命令。

```sh
npm ci
npm start
```

- `npm run examples` 在系统临时目录复制四份示例后打开桌面版。可放心修改副本，需长期保留时请另存。
- `npm run check` 进行严格类型检查、文档服务契约测试和需求文档检查。
- `npm run verify` 加上生产构建、目录打包、独立临时用户配置下的桌面回归。`reports/` 保存本次结果，`evidence/` 保存已归档的阶段记录。
- `npm run test:r3` 仅运行打包版的协作、双客户端、交接和项目建议回归。`XB_TEST_CODEX=1` 要求真实 Codex CLI，未安装时会失败。默认模式可在缺少 CLI 时使用合成客户端。
- `npm run test:performance` 独立执行 TC-C05 性能测量。按[复现说明](docs/r3-performance.md)核对测试包、设备与原始样本。
- `npm run dist -- --prepackaged release/win-unpacked` 以已验证的 Windows 目录构建本地安装包。首次打包还需下载平台工具。没有自动发布步骤。Windows x64 可用 `./scripts/check-windows-package.ps1` 比对安装包内的应用代码、适配器和 Skill 与十五份桌面报告。

当前基础工作台支持 UTF-8 普通文件（读取上限 8 MiB），可从文件菜单、系统启动参数或拖入窗口打开。按 Ctrl+S 手动保存，Ctrl+Shift+S 另存，导出副本不改变原路径。切换标签保留各自的撤销历史。Ctrl+B 显示打开文件树，Ctrl+P 快速定位，Ctrl+Shift+P 打开命令，Ctrl+Shift+F 仅搜索打开的文档。macOS 对应主键为 Cmd。使用外部客户端前请阅读授权预览。

独立文件模式下主窗口正常退出把文件路径和源码视口写入本机应用数据，重启未指定文件时尝试恢复。崩溃恢复稿可能包含原文和未保存内容，以本地明文保存在用户配置目录。外部改动触发版本检查。请先用测试文件验证保存与恢复，勿将恢复稿作为备份。

## 体验离线原型

桌面程序与浏览器原型独立。用桌面浏览器打开 `docs/workbench.html` 即可体验设计中的部分交互，无需安装依赖、联网或登录。

![订单处理泳道图，左侧图形库，中间画布，右侧属性](checks/flow.png)

### 先试一次原型编辑

工作台首次打开时有四个示例标签。下面的操作都可以在浏览器中完成。

| 标签 | 可以试的操作 | 查看界面 |
|---|---|---|
| 订单处理流程 | 双击“库存充足？”改为“可售库存够吗？”，拖动节点观察连线。用右侧属性改颜色，在“文件”菜单导出 PNG 或 SVG | [泳道图](checks/flow.png) |
| 订单业务说明 | 直接点正文输入，从左侧插入表格，选中文字加粗。在右上角切换编辑、源码、分栏和阅读 | [Markdown](checks/md.png) |
| 订单接口 | 展开右侧结构树，定位商品数量，修改后格式化。临时删掉一个引号观察诊断，撤销后再试注释 | [JSON](checks/api.png) |
| 订单字段表 | 搜索“购买数量”，双击单元格修改，按列排序。分别导出所有行和按当前视图排列的可见行 | [表格](checks/fields.png) |

- 右上角点**新建**。除四类空白文档，还有[六款可编辑模板](checks/templates.png)，可单独预览[思维导图](checks/template-mind.png)、[流程图](checks/template-flowchart.png)、[组织结构图](checks/template-org.png)、[UML 类图](checks/template-class.png)、[用例图](checks/template-usecase.png)和 [UI 线框图](checks/template-wireframe.png)。线框图中的按钮是设计图元。
- 左下角打开[文档关系](checks/relations.png)，查看入向与出向引用，添加或移除关联，点相邻文档跳转。语义词典可按表格编辑。演示关系只在本次页面会话内保留。
- 顶栏软盘或 Ctrl+S 保存当前标签到**当前浏览器的本地存储**。刷新可重开已保存的副本。移动页面、更换浏览器、清理缓存或隐私模式可能使副本不可用。重要内容请用下载按钮或 Ctrl+Shift+S 留存。打开文件会创建副本，不会写回磁盘原件。
- 用“新建 → 打开本地文件的副本”试用[订单示例](fixtures/order.json)和[字段表](fixtures/order-fields.csv)。找到第一件商品的数量，把 2 改成 3 后下载、重开，检查第二件仍为 1 且编号 `000012` 不丢首零。
- “智能体”仅生成包含当前文档和问题的演示 JSON，可包括尚未保存的内容与图片。没有后台发送、工作区扫描或命令执行。分享前自行检查敏感信息。

**原型限制**　导入只接受不超过 2 MiB 的 UTF-8 文件。支持 .md、.markdown、.json、.jsonc、.csv、.tsv，以及演示版 .xdiagram 和 .xtable。表格导入上限为 2,000 行、100 列，分隔文本首行为表头。图形导入上限为 1,000 个节点、2,000 条边。原型使用简化图表格式。Markdown 局部转换和图形避障只覆盖演示场景，复杂 Markdown 不保证无损往返。分栏和阅读模式支持 2–8 个节点的简单无环 Mermaid 流程图，方向为 LR 或 TD，其他语法保留源码。正式文件格式、三端文件服务、崩溃恢复和权限控制见下文。

## 文档如何配合

| 文件 | 用来回答的问题 |
|---|---|
| [原始 PRD](docs/PRD.original.md) | 原文具体写了什么。保留原始字节，仅供追溯 |
| [增补版 PRD](docs/PRD.md) | 要做什么，什么行为已修正。按原顺序保留全部原文，新增规则标为“补充”或“修正” |
| [编辑器细则](docs/editors.md) | 各视图、菜单、图元、输入、快捷键、格式转换和边界如何工作 |
| [开发方案](docs/development-plan.md) | 如何从空工程开始。含技术选型、数据结构、文件安全、三端差异和 W01–W13 的依赖 |
| [智能体接口](docs/agent-interface.md) | 如何限权读取、定位、提案、撤销、离线交换、处理分支、交接代码与验证结果 |
| [桌面版验收](docs/acceptance.md) | 60 组计划测试的操作、预期、准备数据和性能测量条件 |

产品行为以增补版 PRD 为准，标明的“修正”替代对应原句。编辑器细则、接口、开发任务和验收按该约定细化。有矛盾时只暂停受影响项，列出原句、影响和需要决定的问题。订单示例中的库存、付款、编号和超时策略只用于展示。用户没有确认的业务选择不能变成通用产品规则。

## 交给开发智能体

实施顺序为 R0 三端外壳和文档服务，R1 四类独立编辑器，R2 专业创作及项目关系，R3 智能体扩展和发布。Electron、TypeScript、React 和 Vite 的版本见 `package-lock.json`。代码位于 `apps/desktop/`、`packages/` 和 `tests/`。原型浏览器缓存与正式存储分离。开发依据限于本仓库当前需求与代码。

按功能查找任务时，先看[需求追踪表](docs/traceability.md)。例如图形连接和避障涉及 G02，可沿表查到实现任务与测试。开发任务表或验收映射变更后，可运行 `node checks/documents.cjs --write-index` 重建索引。

每次先查看 `evidence/` 的平台记录和对应任务的剩余子项，再依据开发方案第 7、8 节执行。区分桌面打包实测、测试替身和未运行项。跨平台结果分别记录。

## 离线原型的复建与检查

所有命令都在本目录执行。`prototype/frame.html` 是窗口外壳，`workspace.js` 管理标签和演示存储，`diagram.js`、`templates.js`、`markdown.js`、`data.js` 提供编辑功能。修改源文件后重建单页，直接修改生成页会在下次构建时被覆盖。

```sh
node prototype/build.cjs
node checks/documents.cjs
```

上述两条不依赖 npm 包。第二条核对原始文件摘要、原文顺序、链接、Markdown 表格、JSON 示例、需求与用例对应关系，以及生成页与源码的一致性。

浏览器检查使用 Playwright Core 和本地 Chrome。可在单独的测试目录安装 `playwright-core@1.62.1`，将 `XB_PLAYWRIGHT` 指向安装后的 playwright-core 包目录，`XB_CHROME` 指向 Chrome 可执行文件。若已在本目录安装可省略前者。以下为 Windows PowerShell 示例，请按本机安装位置调整。

```powershell
$env:XB_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node checks/smoke.cjs
node checks/storage.cjs
node checks/features.cjs
node checks/look.cjs
```

本次验证使用 Windows、Node.js 24.19.0、Playwright Core 1.62.1 和本机 Chrome。各测试打开独立浏览器环境，不使用个人浏览器配置。截图脚本和功能测试会更新 `checks/` 下的 PNG。

| 检查 | 本次范围 |
|---|---|
| smoke | 四编辑器操作、下载、保存后刷新、导入、词典、关系与 1024、1280、1440、1920 四档宽度的页面溢出检查 |
| storage | 8 项保存与历史测试，含双窗口先后提交的版本冲突、单条损坏缓存隔离、放弃修改和撤销重做。未模拟完全同时落盘 |
| features | 六模板编辑后下载重开与内容比对、PNG/SVG、关系增删、Mermaid、JSON/JSONC、表格源顺序与当前视图导出 |
| look | 采集四个界面和[较窄窗口](checks/small.png)供目视核对 |

浏览器试验不能验证正式应用的系统集成、跨平台兼容性、业务规则完整性或模型输出正确性。桌面版的阶段覆盖范围见各版验收记录，未测项仍需针对目标平台的真实构建逐项执行。
