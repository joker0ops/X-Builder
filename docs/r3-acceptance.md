# R3 桌面版验收矩阵

[验收条件](acceptance.md) · [W13 发布任务](development-plan.md) · [需求追踪](traceability.md) · [R3 运行记录](../evidence/r3/README.md)

**60 组用例均已列出，整体验收仍有未完成项。** Windows x64 的自动化检查以实际运行记录为准。macOS 和 Linux 的本轮桌面回归、三端安装升级与回退、跨系统工程互拷、真实输入法及 5 人可用性测试均未运行。性能按指标单列。

按脚本映射，47 组同时有契约和桌面检查，5 组只有契约检查，7 组只有桌面检查，1 组需人工执行。这里统计的是存在相关断言的组数。单项检查通过不能推定整组通过。

每行对应验收清单的一组用例。契约列链接到 `tests/contracts/*.test.ts`，桌面列链接到 `tests/desktop/*.mjs`。横线表示该层没有直接覆盖该场景的脚本。脚本核对一栏概括断言范围，右栏列出尚需验证的行为或适用限制。

## 查找运行记录

在仓库根目录运行 `npm test` 查看契约测试。桌面测试使用已打包的目录版，例如 `node tests/desktop/documents.mjs`。脚本在临时目录使用合成数据，部分系统文件框、确认框和剪贴板由测试程序应答。按测试脚本名在下表查找 `reports/<报告名前缀>-<平台>.json`，例如 `reports/w02-win32.json`。同名报告重跑会更新，复核历史构建时使用上方的 R3 运行记录。

| 桌面脚本 | 报告名前缀 | 桌面脚本 | 报告名前缀 |
|---|---|---|---|
| `smoke` | `w01` | `integration` | `r1` |
| `documents` | `w02` | `diagram-r2` | `w08-diagram` |
| `workspace` | `w03` | `data-r2` | `w08-data` |
| `diagram` | `w04` | `projects` | `projects` |
| `markdown` | `w05` | `exchange` | `r3-exchange` |
| `json` | `w06` | `agent-bridge` | `r3-bridge` |
| `table` | `w07` | `handoff` | `r3-handoff` |
| `project-proposal` | `r3-project-proposal` | — | — |

按报告中的操作系统、架构、时间、版本和 `appAsarSHA256` 核对构建，再查 `checks`、`errors` 和 `result`。同一版本号下的不同程序摘要应分别记录。正式验收还需按[执行约定](acceptance.md#执行约定)登记提交、前置数据、步骤、预期、实际结果、证据和复核者。缺少实测记录的项目保留为“未运行”。

## 平台、文件与工作台

| 用例 | 需求 | 契约 | 桌面 | 脚本核对 | 待验与限制 |
|---|---|---|---|---|---|
| TC-C01 | U02 | — | [smoke](../tests/desktop/smoke.mjs) | 目录版启动及退出、四类入口、菜单和进程隔离，监测页面请求 | 三端分别安装，断网并移除开发依赖和 Git 后首次启动，核对只读安装目录 |
| TC-C02 | P01、U02 | [open](../tests/contracts/open.test.ts) | [smoke](../tests/desktop/smoke.mjs)、[integration](../tests/desktop/integration.mjs) | 启动参数、第二进程打开文件、相对路径、别名及跨窗口聚焦同一缓冲 | 三端分别在应用退出和运行时从文件管理器打开，验证文件关联 |
| TC-F01 | E01、E02 | [desk](../tests/contracts/desk.test.ts)、[save](../tests/contracts/save.test.ts) | [documents](../tests/desktop/documents.mjs) | 取消首次保存、另存、导出、取消关闭、重开比对原件与副本 | 选取路径和确认由脚本应答，补测系统对话框 |
| TC-F02 | E01 | [open](../tests/contracts/open.test.ts)、[save](../tests/contracts/save.test.ts) | [documents](../tests/desktop/documents.mjs) | UTF-8、BOM、混合换行及无末尾换行，比较原字节和局部改动 | 补测不支持编码的预览及取消，拒绝二进制只覆盖一部分 |
| TC-F03 | E01 | [desk](../tests/contracts/desk.test.ts)、[save](../tests/contracts/save.test.ts) | [documents](../tests/desktop/documents.mjs) | 同大小同时间戳替换、无本地改动时重载、冲突取消、明确保留本地版、过期决定 | 人工核对三方差异显示和其他冲突解决选项 |
| TC-F04 | E01 | [desk](../tests/contracts/desk.test.ts)、[save](../tests/contracts/save.test.ts) | — | 临时文件写完、替换前后注入故障，检查完整字节、重复保存和保存中输入 | 补测桌面保存失败后的提示、重试和未保存标记 |
| TC-F05 | E01 | [desk](../tests/contracts/desk.test.ts)、[recovery](../tests/contracts/recovery.test.ts) | [documents](../tests/desktop/documents.mjs) | 两份草稿、强制结束进程、外部改写、二次启动、独立恢复与另存 | 复核恢复预览和逐份取消后备份是否仍可用 |
| TC-F06 | E01 | — | [workspace](../tests/desktop/workspace.mjs)、[integration](../tests/desktop/integration.mjs) | 两份文本跨保存点撤销、取消关窗和选区，四类标签独立历史 | 补测四类混合标签逐一关闭时中途取消 |
| TC-U01 | U01、E01 | — | [workspace](../tests/desktop/workspace.mjs)、[integration](../tests/desktop/integration.mjs) | 四档窗口和窄屏模拟 2 倍缩放，侧栏开关、命中范围和窗口溢出 | 实屏高 DPI、工具折叠菜单、标题遮挡与内部滚动待目检 |
| TC-U02 | U01 | — | [workspace](../tests/desktop/workspace.mjs)、[integration](../tests/desktop/integration.mjs) | 深色正文对比度、查找与焦点返回、快捷键、模拟中文输入 | 纯键盘插入全程、实际输入法选词、可访问名称和主题切换后的导出颜色待查 |
| TC-U03 | U01、P03 | [desk](../tests/contracts/desk.test.ts)、[find](../tests/contracts/find.test.ts) | [workspace](../tests/desktop/workspace.mjs)、[integration](../tests/desktop/integration.mjs) | 20 份同名长路径、拖动、快速打开、全文定位、选区和视口恢复、快捷键作用域 | 断开智能体后再次验证编辑、查找和关闭命令 |

## 图形编辑器

| 用例 | 需求 | 契约 | 桌面 | 脚本核对 | 待验与限制 |
|---|---|---|---|---|---|
| TC-G01 | G01 | [diagram](../tests/contracts/diagram.test.ts) | [diagram](../tests/desktop/diagram.mjs) | 六个菜单顺序、搜索、单击和拖放创建、右栏和行内改字、加粗 | 三种入口建同一种对象，核对工具条与属性值同步及逐项撤销 |
| TC-G02 | G02 | [diagram](../tests/contracts/diagram.test.ts) | [diagram](../tests/desktop/diagram.mjs) | 端口连线、移动缩放、改端点、组合解组、级联删除后整图比对 | 补测带箭头及标签的组合对象连续变更后的层次 |
| TC-G03 | G03 | — | [diagram](../tests/desktop/diagram.mjs) | 两种缩放下右键 0、4、5、12 像素位移，中键和空格平移、Esc、双击编辑 | 跨平台复查右键菜单和实际指针手势 |
| TC-G04 | G01、G02 | [diagram](../tests/contracts/diagram.test.ts) | [diagram](../tests/desktop/diagram.mjs) | 框选方向、Shift 多选、跨页复制内部边和新 ID、锁定、撤销重做 | 桌面补测双向框选和仅全选图形或连线 |
| TC-G05 | G01 | — | [diagram](../tests/desktop/diagram.mjs) | 混选改字号保留各自填充，单次格式刷保留目标文字 | 补齐字体、线型、箭头各组合，连续刷取消及引用保持 |
| TC-G06 | E02、G01 | [diagram](../tests/contracts/diagram.test.ts)、[desk](../tests/contracts/desk.test.ts) | [diagram](../tests/desktop/diagram.mjs) | 全图及选区 SVG、选区 PNG、预览、超大 PNG 提示与取消、原生图重开 | 补测整图 PNG 和缩小导出，目检文字、图像及辅助线 |
| TC-G07 | G01 | [diagram-r2](../tests/contracts/diagram-r2.test.ts) | [diagram](../tests/desktop/diagram.mjs)、[diagram-r2](../tests/desktop/diagram-r2.mjs) | 搜索替换、代码不执行、图片与子图、循环拒绝、图层、水印转义、多页导出 | 按原菜单在溢出宽度逐项验证禁用、撤销、背景、跨线和完整回路提示 |
| TC-G08 | G01、G02 | [diagram-r2](../tests/contracts/diagram-r2.test.ts) | [diagram-r2](../tests/desktop/diagram-r2.mjs) | 六向对齐、两向等距分布、三种尺寸、锚点、锁定和数量不足，桌面抽测对齐及匹配 | 逐个复核排列菜单，解锁后再编辑 |
| TC-G09 | G02 | [diagram-r2](../tests/contracts/diagram-r2.test.ts) | [diagram-r2](../tests/desktop/diagram-r2.mjs) | 障碍绕行与无解、空白拖放取消、自由端点、折点、自动路线和跨线开关 | 目检吸附及跨线效果、无解提示和移动后手动折点 |
| TC-G10 | G04 | [diagram-r2](../tests/contracts/diagram-r2.test.ts) | [diagram-r2](../tests/desktop/diagram-r2.mjs) | 思维、组织、流程、泳道、用例、类、时序、状态和 UI 各做专用操作，导出 SVG 并重开核对 ID | 对照[编辑器细则](editors.md)第 2.3 节 复核九份导出和各图种其他专用行为 |

## Markdown、JSON 与表格

| 用例 | 需求 | 契约 | 桌面 | 脚本核对 | 待验与限制 |
|---|---|---|---|---|---|
| TC-M01 | M01 | [markdown](../tests/contracts/markdown.test.ts) | [markdown](../tests/desktop/markdown.mjs) | 可视编辑、加粗、源码与分栏切换、只读、重复标题定位和单步撤销 | 复查四种视图中的中文选区与只读状态 |
| TC-M02 | M01 | [markdown](../tests/contracts/markdown.test.ts) | [markdown](../tests/desktop/markdown.mjs) | 任务勾选、组合样式、代码保护、表格及代码退出，点击插入与拖入引用 | 按组件逐项补齐点击和拖放，特别是标题与列表 |
| TC-M03 | M01、M02 | [markdown](../tests/contracts/markdown.test.ts) | [markdown](../tests/desktop/markdown.mjs) | 脚注、数学块、扩展语法、异常围栏和 HTML，检查原字节、资源阻止和降级预览 | 逐类复查未知块转源码及确认导出的降级内容 |
| TC-M04 | M02 | [markdown](../tests/contracts/markdown.test.ts) | [markdown](../tests/desktop/markdown.mjs) | 复制重名图片、相对引用、缺图修复、撤销后保留副本 | 补测移动文档、删除共享资源及跨项目粘贴后的撤销 |
| TC-M05 | M01、M02、E02 | [markdown-r2](../tests/contracts/markdown-r2.test.ts) | [data-r2](../tests/desktop/data-r2.mjs) | Mermaid 流程子集预览和转换、错误定位、引用环、链接与格式刷 | 复核不支持图种的保留提示和移动文件后的嵌入修复 |
| TC-J01 | J01 | [json](../tests/contracts/json.test.ts) | [json](../tests/desktop/json.mjs) | 严格 JSON 另存 JSONC、混合注释两次切换和撤销、网址保留、两种模式拒绝尾逗号 | 核对系统另存对话框和各平台快捷键 |
| TC-J02 | J02 | [json](../tests/contracts/json.test.ts) | [json](../tests/desktop/json.mjs) | 括号引号补全、Tab、中文后错误列、无效树隐藏、取消及确认原文保存 | 补测真实输入法组合期间的补全和错误定位 |
| TC-J03 | J01、J02 | [json](../tests/contracts/json.test.ts) | [json](../tests/desktop/json.mjs) | 大整数、小数尾零、指数和块注释，美化压缩后撤销，列明重复键并禁用格式化 | 复查重复键下其他结构写入入口 |
| TC-J04 | J02 | [json](../tests/contracts/json.test.ts) | [json](../tests/desktop/json.mjs) | 转义键、空键和根路径，树、源码、复制值、数组重排与折叠 | 剪贴板由脚本接收，各系统须核对粘贴出的实际路径 |
| TC-J05 | J02 | [json-r2](../tests/contracts/json-r2.test.ts) | [data-r2](../tests/desktop/data-r2.mjs) | 本地 Schema 的类型、必填、枚举和最大值，外部引用拒绝、失效后可继续编辑 | 限已声明的 Schema 子集，复核真实文件选择与提示 |
| TC-T01 | T01 | [table](../tests/contracts/table.test.ts) | [table](../tests/desktop/table.mjs) | 双击、F2、键入、Tab、Enter 和 Esc，列设置、加行、冻结、宽度、删列引用提示、重开 | 补齐界面增列、删行、确认删列及重开后的对齐 |
| TC-T02 | T01 | [table](../tests/contracts/table.test.ts) | [table](../tests/desktop/table.mjs) | 矩阵尾空列、扩展行列、锁定坐标、取消与整批撤销 | 脚本构造粘贴事件，待用系统剪贴板复核跨应用粘贴 |
| TC-T03 | T01、T02 | [table](../tests/contracts/table.test.ts) | [table](../tests/desktop/table.mjs) | 稳定排序、空值、筛选后粘贴与填充、替换、恢复源顺序并核对行 | 补测排序筛选同时开启时的单格编辑和重开 |
| TC-T04 | T02 | [table](../tests/contracts/table.test.ts) | [table](../tests/desktop/table.mjs) | 七类值校验，前导零、缺失、空串和零分开，错误值重开仍标记 | 桌面重点验证文本和整数，其余类型的逐项确认及取消待核 |
| TC-T05 | T02、E02 | [table](../tests/contracts/table.test.ts)、[desk](../tests/contracts/desk.test.ts) | [table](../tests/desktop/table.mjs) | CSV 与 TSV 字节往返、BOM、多行和不齐行、原生约束及公式形文本安全导出 | 复核各降级出口的损失提示及取消后原件 |
| TC-T06 | T01、T02 | [table-r2](../tests/contracts/table-r2.test.ts) | [data-r2](../tests/desktop/data-r2.mjs) | 空词典、互斥、重叠与漏项反例，外部条件转人工，关闭检查后继续编辑 | 连续域、多列及外部条件由业务人员复核 |

## 项目、术语与关系

| 用例 | 需求 | 契约 | 桌面 | 脚本核对 | 待验与限制 |
|---|---|---|---|---|---|
| TC-P01 | P01、P02 | [project](../tests/contracts/project.test.ts) | [projects](../tests/desktop/projects.mjs) | 打开普通文件未建项、取消建项、首次初始化、重开保留 ID，未自动登记外部文件 | 复核真实目录选择流程及大仓库无隐式扫描 |
| TC-P02 | P02 | [project](../tests/contracts/project.test.ts) | — | 已有内容保留、元数据路径冲突、损坏和未来版本，恢复时复核身份和并发改动 | 补测系统只读目录及桌面诊断、重选、恢复流程 |
| TC-P03 | P03 | [project](../tests/contracts/project.test.ts)、[open](../tests/contracts/open.test.ts) | [projects](../tests/desktop/projects.mjs)、[integration](../tests/desktop/integration.mjs) | 新建登记与移动保留 ID、引用修复、独立副本 ID、删除恢复、路径别名和重复打开 | 补测项目文件与规格区之间复制、另存和删除后的全部引用 |
| TC-P04 | P03、E01 | [project](../tests/contracts/project.test.ts) | — | 文件外移后显式摘要匹配，拒绝近似内容和根目录身份更换 | 编辑中切换两个同名项目、网络盘断开与重连后逐份核对未保存缓冲 |
| TC-S01 | S01 | [project](../tests/contracts/project.test.ts) | — | 跨域同名术语及 JSON 字段引用，改名保留 ID，删除影响和取消 | 补测图元、表格和接口同时引用时的消歧及推断确认 |
| TC-S02 | S02 | [project](../tests/contracts/project.test.ts) | [projects](../tests/desktop/projects.mjs) | 人工边、Markdown 解析边、JSON 锚点、图谱定位、删除投影后两次重建字节一致 | 补齐图形、术语和代码跨文档链路的双向查询 |
| TC-S03 | S02 | [project](../tests/contracts/project.test.ts) | [projects](../tests/desktop/projects.mjs) | 移动修复链接、近似候选拒绝、跳过代码示例，注入中断后重开并恢复、回滚或撤销 | 补测多个近似候选的界面确认和实际进程中断 |
| TC-S04 | S03 | [access](../tests/contracts/access.test.ts) | [projects](../tests/desktop/projects.mjs)、[agent-bridge](../tests/desktop/agent-bridge.mjs) | 硬排除、父目录、否定规则、链接越界、手动打开不扩大授权、按连接撤权 | 复核三端链接类型、路径大小写和连接授权提示 |
| TC-S05 | S03 | [access](../tests/contracts/access.test.ts)、[agent](../tests/contracts/agent.test.ts) | [projects](../tests/desktop/projects.mjs)、[agent-bridge](../tests/desktop/agent-bridge.mjs) | 收紧规则使在途读取、游标、查找、摘要、导出和关系失效，无效规则显示行号 | 补测暂停授权期间普通文档的独立编辑和保存 |

## 可选智能体扩展

| 用例 | 需求 | 契约 | 桌面 | 脚本核对 | 待验与限制 |
|---|---|---|---|---|---|
| TC-A01 | A01 | [agent](../tests/contracts/agent.test.ts)、[access](../tests/contracts/access.test.ts) | [agent-bridge](../tests/desktop/agent-bridge.mjs)、[exchange](../tests/desktop/exchange.mjs) | 限定清单、空白项目、未登记、全部排除、含伪造指令的 README、敏感内容和策略收紧 | 业务方复核观察与推断的表述 |
| TC-A02 | A02 | [agent](../tests/contracts/agent.test.ts) | [exchange](../tests/desktop/exchange.mjs) | 保留订单原话、待确认的重复提交决策、填写策略后更新、新建可编辑 Markdown | 补测保存未完成草稿、重开再澄清及受影响场景，复核决定来源 |
| TC-A03 | A03 | [agent](../tests/contracts/agent.test.ts)、[proposal](../tests/contracts/proposal.test.ts) | [agent-bridge](../tests/desktop/agent-bridge.mjs)、[exchange](../tests/desktop/exchange.mjs) | 拒绝或接受独立组、撤销、竞争提案过期、有本地输入时阻止整批写入 | 人工复查差异视图及旧提案与未保存缓冲的逐项比较 |
| TC-A04 | A04 | [handoff](../tests/contracts/handoff.test.ts) | [handoff](../tests/desktop/handoff.mjs) | 无基线仅计划、独立工作树、基础提交、授权依赖和二次确认，比对原文件与暂存区摘要 | 开发者提交由脚本生成，真实开发环境的隔离边界须另行核实 |
| TC-A05 | A05 | [handoff](../tests/contracts/handoff.test.ts) | [handoff](../tests/desktop/handoff.mjs) | 缺报告、零用例、跳过、超时、失败、自报、原件摘要和独立复验，人工观察单列 | 独立身份及断言是否充分由业务方核实，脚本模拟审查选择 |
| TC-A06 | A06 | [handoff](../tests/contracts/handoff.test.ts) | [handoff](../tests/desktop/handoff.mjs) | 重复扣减触发真实失败，修复后同一断言通过，删除断言及越界受阻，规格或提交变更使旧报告失效 | 删除断言在契约层核对，人工复查语义弱化及规格缺口 |
| TC-A07 | A07 | [agent](../tests/contracts/agent.test.ts)、[proposal](../tests/contracts/proposal.test.ts)、[suggestions](../tests/contracts/suggestions.test.ts)、[term](../tests/contracts/term.test.ts) | [project-proposal](../tests/desktop/project-proposal.mjs)、[exchange](../tests/desktop/exchange.mjs)、[agent-bridge](../tests/desktop/agent-bridge.mjs) | 四种文档的分组和 `mixed` 汇总、错误端点、历史冲突、保存后撤销及 `onDisk` 状态，中断回滚、关系暂存与撤销、桌面定位图元 | 四种文档共同修改在契约层验证，补测各编辑器定位与逐组操作 |
| TC-A08 | A08 | [access](../tests/contracts/access.test.ts) | [projects](../tests/desktop/projects.mjs) | DEV → UAT → DEV、同提交切换、易混分支名、分离头、无仓库、跟踪路径和旧请求冻结 | 用分支键模拟草稿隔离，补测未保存内容的比较、恢复和未安装 Git 的环境 |
| TC-A09 | A01、A03、A07 | [agent](../tests/contracts/agent.test.ts)、[proposal](../tests/contracts/proposal.test.ts)、[bridge](../tests/contracts/bridge.test.ts) | [agent-bridge](../tests/desktop/agent-bridge.mjs)、[exchange](../tests/desktop/exchange.mjs) | 双客户端授权、同键重试、竞争、撤权及离线单节点导出、重复导入、应用与撤销 | 详见下方联机和离线证据边界，跨系统及其他桌面客户端未运行 |
| TC-A10 | A04–A06 | [handoff](../tests/contracts/handoff.test.ts) | [handoff](../tests/desktop/handoff.mjs) | 支付取消冲突按相关性阻断，库存场景从锚点到提交、失败、修复、复验、规格变化和回跳 | 未执行部署，需人工核查部署表述、原件与真实交接责任 |

## 发布与质量预算

| 用例 | 需求 | 契约 | 桌面 | 脚本核对 | 待验与限制 |
|---|---|---|---|---|---|
| TC-C03 | U02 | [desk](../tests/contracts/desk.test.ts)、[project](../tests/contracts/project.test.ts) | — | 构造未来版本图、表和项目元数据，验证只读或拒绝及恢复保护 | 三端实际新装、升级、降级、旧程序打开新版文件和卸载后保留数据均未运行 |
| TC-C04 | E01、U02 | [open](../tests/contracts/open.test.ts)、[save](../tests/contracts/save.test.ts)、[project](../tests/contracts/project.test.ts) | [smoke](../tests/desktop/smoke.mjs)、[documents](../tests/desktop/documents.mjs)、[projects](../tests/desktop/projects.mjs) | 同机 Unicode 与别名路径、字节和换行、相对引用修复及根目录身份保护 | 未在三端互拷同一工程，须核对 Unicode 等价名、大小写冲突及资源路径 |
| TC-C05 | E01、G02、T02 | — | [performance](../tests/desktop/performance.mjs) | 启动、Markdown 与 JSON 打开和输入、原生保存、画布拖动与路由、大表打开和滚动、项目检索 | Windows 安装包对应版首次 9/11、前台复测 11/11。安装首启、系统断网及 macOS 和 Linux 未运行 |
| TC-C06 | U01、U02 | — | — | Windows 包内容可另用安装包核对脚本比对，无法自动判定可用性 | 5 位未参与研发的用户计时任务未运行，三端签名、版本及安装生命周期仍待实机复核 |

## 客户端和交接证据

- **联机提案**　[连接验证说明](r3-bridge.md)列出客户端、版本和协议。核对报告的 `clientMode`、`clients`、`modelTurns` 与 `status`。Windows 样例使用两个独立的 Codex CLI 0.177.4 进程，测试同一节点的竞争提案，首次回执迟到由脚本模拟。未发起模型对话。合成 stdio 客户端运行记录只能证明该模式下的行为。
- **离线交换**　关闭工具桥，限定一个节点和 `diagram.setText`。桌面脚本核对导出范围、重复导入、原对象定位、应用、撤销、重做、保存以及恢复原件。契约测试另查摘要错配、越界、过期、重新授权、同键异载和撤权。过期在验证层构造，撤权后检查应用被拒绝，仍需逐个异常核对桌面缓冲和磁盘原件。
- **开发交接**　[交接复现说明](r3-handoff.md)给出报告格式和复验步骤。查看报告的 `before` 与 `after` 判断原工作区和暂存区有无变化，并核对 `runs` 中两次提交、同一断言及原始输出。首次重复扣减应令断言失败，修复后应通过。独立 Node 进程实际执行断言，业务选择、开发者提交与审查确认由脚本模拟。

## 发布核验

**安装与回退**　按[跨版本和跨系统验收流程](r3-release.md)执行。[Windows 安装包核对脚本](../scripts/check-windows-package.ps1)比较安装包中应用文件、目录版及桌面报告的摘要。安装、文件关联、升级、降级恢复、卸载和签名信任均需在对应系统实际操作。三端分别留存用户文件前后摘要、安装包与版本信息。

**性能**　单独运行 `node tests/desktop/performance.mjs`，报告路径为 `reports/tc-c05-<平台>-<时间戳>.json`。`--smoke` 只检验采集流程，`--only` 只覆盖所选项目。正式测量在 1440×900 窗口进行。启动每轮退出进程，其他项目预热 5 次。每项测量 30 轮，单次耗时取排序后第 29 个样本，帧间隔汇总全部正式轮次再取 P95。检索计时从输入已登记路径的查询词到 50 条匹配结果绘制完成。首次空配置启动与安装首启分列。

**Windows x64 前台复测 11 项均达标。** 安装包对应的目录版程序摘要以 `863a2608e837` 开头。该版本[首次测量](../evidence/r3/tc-c05-win32-1797856717702.json)出现 JSON 输入波动，画布第 17 轮起窗口最小化。3 轮独立 JSON 复测和[同一程序的完整前台复测](../evidence/r3/tc-c05-win32-1797857246679.json)均在预算内。完整前台复测的 JSON 输入、画布拖动帧间隔、松开后路由 P95 分别为 80.40、7.00、29.40 毫秒。该机使用 i5-12400F、31.84 GiB 内存和 NVMe SSD。Chromium 禁用外部域名解析，操作系统网络仍开启。[性能记录](r3-performance.md)保留了此前构建的原始结果、优化和未确认的波动原因。

**可用性**　按[原始任务和计时条件](acceptance.md)准备 5 份独立订单副本，关闭模型和 Git。由 5 位未参与研发的用户独立完成图形、Markdown、表格、JSON、重开核对和 SVG 导出。逐人记录耗时、错误、自行恢复和首次求助位置。至少 4 人在 12 分钟内无帮助完成才满足该项条件。
