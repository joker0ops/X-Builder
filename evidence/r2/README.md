# R2 专业创作与项目验收

2026-12-20 在 Windows 11 x64 10.0.26100 上核验 X-Builder 0.5.0 开发版。运行环境是 Node.js 24.19.0 和 Electron 45.8.1。[使用指南](../../docs/desktop-guide.md) · [项目入门](../../docs/r2-project.md) · [验收定义](../../docs/acceptance.md)

**Windows 本机回归通过。** `npm run verify` 退出码为 0，包括类型检查、84 项契约测试、文档检查、生产构建、目录打包与 11 组桌面脚本。契约测试没有跳过项。桌面报告记录了 72 个检查步骤，一个用例可能对应多个步骤。见[运行日志](verify-r2.txt)和[安装包核对](windows-package.json)。

| 范围 | 实际检查 | 报告 |
|---|---|---|
| R1 回归 | 离线启动与文件分发、草稿和冲突恢复、标签与窗口、搜索和主题、四类编辑器与混合工作台 | [W01](w01-win32.json) · [W02](w02-win32.json) · [W03](w03-win32.json) · [W04](w04-win32.json) · [W05](w05-win32.json) · [W06](w06-win32.json) · [W07](w07-win32.json) · [联合回归](r1-win32.json) |
| W08 图形 | G07–G10。代码块与水印、图层、对齐、手工折点、嵌图与成环检测。九种模板逐个执行专用操作，导出 SVG，保存后重开核对 ID | [13 个步骤](w08-diagram-win32.json) · [时序图重开](diagram-r2.png) |
| W08 文档和数据 | J05、M05、T06、E02。Schema 错误定位、Mermaid 修复和转换、双文件互引、格式刷、Markdown 表格往返、词典与决策规则 | [5 个步骤](w08-data-win32.json) |
| W09 项目及词典 | P01–P04、S01。建项取消、已存在目录、登记和移动、单个管理文件恢复、重连摘要、同名词条的 ID 与删除影响、非空文件夹保护 | [桌面场景](projects-win32.json) · [项目契约](../../tests/contracts/project.test.ts) |
| W10 关系和分支 | S02–S05、A08。图谱定位和重建、模拟跨文件中断后恢复或回滚、撤销、规则预览和收紧、游标与多种读取方式失效、临时仓库 DEV → UAT → DEV | [图谱现场](r2-graph.png) · [9 个项目与分支步骤](projects-win32.json) · [本地受控读取测试](../../tests/contracts/access.test.ts) |

九种实际导出样本包括[思维导图](w08-mind-win32.svg)、[组织图](w08-org-win32.svg)、[流程图](w08-flow-win32.svg)、[泳道图](w08-swimlane-win32.svg)、[用例图](w08-usecase-win32.svg)、[类图](w08-class-win32.svg)、[时序图](w08-sequence-win32.svg)、[状态图](w08-state-win32.svg)和 [UI 设计](w08-ui-win32.svg)。时序图截图隐藏了本机临时文件路径。归档的报告对应同一份应用代码，图形脚本在隐藏截图路径后单独复跑。

## 如何复核

1. 在项目根目录用 Node.js 24 和 npm 安装锁定依赖。运行 `npm run verify`。项目及分支测试使用本机 Git 和临时目录，新报告写入 `reports/`。
2. 在 Windows 上运行 `npm run dist -- --prepackaged release/win-unpacked`，再执行 `./scripts/check-windows-package.ps1`。程序从 NSIS 文件提取 `app.asar`，核对其 SHA-256 与目录版、11 份通过报告中的值一致。
3. 启动目录版或打开安装包。当前产物使用 Electron 默认图标，未签名。安装、卸载、系统关联、签名与升级路径待实测。

## 验收边界

- 测试使用真实 Electron 目录包、独立用户配置、临时文件和 Git 仓库。选择器和确认框使用模拟应答。中断恢复在契约层注入失败，未进行真实网络盘拔线、断电和跨机器并发写入试验。
- Schema、Mermaid、决策规则和自动避障有明确的支持范围，见[数据手册](../../docs/r2-data.md)和[图形手册](../../docs/r2-diagram.md)。日志与本机快照含明文。
- R2 验证了本机读取策略和测试客户端。尚未提供 R3 的模型调用、MCP、Skill、真实智能体互操作或远程写入。
- 本轮仅核验 Windows x64。macOS、Linux 保留独立验收项。现有 CI 的三端作业都调用 `npm run test:desktop`，已纳入 R2 脚本。
