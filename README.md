# X-Builder 多类型文档编辑器

为 Windows、macOS 和 Linux 设计的桌面工作台。用户可以单独编辑图形、Markdown、JSON 和表格，也能将它们组织为一个项目，按需把选定的内容交给外部智能体。

**[打开可交互原型](docs/workbench.html)**　·　[增补版 PRD](docs/PRD.md)　·　[开发方案](docs/development-plan.md)　·　[验收清单](docs/acceptance.md)　·　[需求追踪表](docs/traceability.md)

当前交付包含设计文档、离线原型、测试脚本和示例文件。解压后用桌面浏览器打开 `docs/workbench.html`，无需安装依赖、联网或登录。当前没有桌面安装包，也未连接真实的 Skill 或模型。

![订单处理泳道图，左侧图形库，中间画布，右侧属性](checks/flow.png)

## 先试一次完整编辑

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
| [桌面版验收](docs/acceptance.md) | 60 组待执行测试的操作、预期、准备数据和性能测量条件 |

产品行为以增补版 PRD 为准，标明的“修正”替代对应原句。编辑器细则、接口、开发任务和验收按该约定细化。有矛盾时只暂停受影响项，列出原句、影响和需要决定的问题。订单示例中的库存、付款、编号和超时策略只用于展示。用户没有确认的业务选择不能变成通用产品规则。

## 交给开发智能体

实施顺序为 R0 三端外壳和文档服务，R1 四类独立编辑器，R2 专业创作及项目关系，R3 智能体扩展和发布。Electron、TypeScript、React 和 Vite 是拟用技术栈，先验证三端打包、输入和文件行为，再锁定版本。不要把原型浏览器缓存迁入正式存储层。当前交付入口仅为本 README 链接的文件及 `prototype/`、`checks/`、`fixtures/`。不读取其他项目或历史草案推导需求。

按功能查找任务时，先看[需求追踪表](docs/traceability.md)。例如图形连接和避障涉及 G02，可沿表查到实现任务与测试。开发任务表或验收映射变更后，可运行 `node checks/documents.cjs --write-index` 重建索引。

下面这段可以直接作为第一项开发任务。

> 读取 README、增补版 PRD、开发方案第 1、2、6、7、8 节和 TC-C01、TC-C02。只实施 W01。先列出目标、允许修改的模块、候选运行时和可验证的风险，再创建最小桌面工程。实现隔离的窗口、受限 preload、系统文件打开事件和可打包的启动入口。用临时普通文件验证冷启动、已启动状态下的再次打开和取消。禁止自动创建项目、连接模型、扫描其他目录或覆盖用户文件。提供实际命令、退出码、产物路径和逐平台证据。依赖完整编辑器的验收项保留未运行。后续开发使用 W 编号定位任务，使用 TC 编号定位测试，分开记录事实、假设、待决定项和未验证范围。

## 复建与检查

仅在修改原型或复测时需要 Node.js。所有命令都在本目录执行。`prototype/frame.html` 是窗口外壳，`workspace.js` 管理标签和演示存储，`diagram.js`、`templates.js`、`markdown.js`、`data.js` 提供编辑功能。修改源文件后重建单页，直接修改生成页会在下次构建时被覆盖。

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

浏览器试验不能验证正式应用的系统集成、跨平台兼容性、业务规则完整性或模型输出正确性。桌面版的 60 组用例仍需针对真实构建逐项执行。
