# 本机 MCP 连接与验证

## 使用

在 X-Builder 打开项目，进入“智能体协作 → 客户端连接”，开启工具桥。复制面板生成的配置到 MCP 客户端。运行适配器需要本机 Node.js 24。配置中的 `stdio.cjs` 和 `--directory` 都用面板给出的绝对路径。后者指向应用的私有状态目录，不能填写项目目录或网络共享地址。

1. 客户端通过 [MCP stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 初始化，发送 `notifications/initialized`，再调用 `xb_capabilities`，参数为 `{"contractVersion":1}`。记录 `pairingCode` 的六位字符串。此时只能发现能力、请求配对和选项目。
2. 调用 `xb_project_select`，例如 `{"contractVersion":1,"requestId":"choose-1","action":"current","purpose":"核对库存文案"}`。桌面用户比对客户端显示的六位码后确认。名称和版本由客户端自述，不能单凭名称信任客户端。码有效期五分钟，使用一次即失效。拒绝后先重新查询能力取得新码。`open`、`new` 由桌面用户另行选择目录。
3. 在“交给智能体”中按连接选择接收方，填入必填的“目的”，勾选文档、对象范围和允许建议的操作。点击“预览授权范围”，核对已保存内容后确认授权。同一连接的新授权会取代旧授权。配对、预览和正式授权各自独立。
4. 客户端重新查询 `xb_capabilities` 和 `tools/list`，以当前的 `tools` 和 `allowedOps` 为准。查询和提案沿用返回的 `projectId` 与 `contextEpoch`。典型调用可按 `xb_inventory`、`xb_document_read`、`xb_propose`、`xb_proposal_status` 顺序进行。桌面用户在“提案审阅”中比较新旧内容，选择应用、拒绝或撤销。文档修改应用到编辑器缓冲，关系和新建规格暂存在会话中。选择“保存整批”后再核对磁盘结果。
5. 在授权记录撤销一份授权，或断开指定连接。停止工具桥撤销所有连接。断开后新进程须重新配对并获得授权。

协议协商支持 `2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`。实际验证版本见下文。`tools/call` 的 `result.content[0].text` 为 UTF-8 JSON 字符串，业务错误带 `result.isError=true`。重试时沿用同一个请求 ID 和相同负载。收到 `DENIED`、`CONTEXT_CHANGED` 或 `POLICY_CHANGED` 就停止读取，重新确认上下文和授权。应用未启动、桥已停止或本机端点不可用时，适配器在标准错误写 `HOST_OFFLINE` 并退出。

## 工具参数

完整 JSON Schema 由 [schema.ts](../packages/bridge/src/schema.ts) 生成并严格检查外层字段，桌面服务另行检查授权、数据类型、定位和前提。所有工具都要求 `contractVersion: 1`。下表第三行开始另需 `projectId` 与非负整数 `contextEpoch`。写操作的 `requestId` 限 1–100 个英数、下划线、点或连字符。分页参数为可选字符串 `cursor`、1–200 的整数 `limit`，默认 50。文档正文按安全文本边界续读。

| 工具 | 其余字段 |
|---|---|
| `xb_capabilities` | 无 |
| `xb_project_select` | `requestId`、`purpose`、`action` 取 `current`、`open` 或 `new` |
| `xb_context` | 无 |
| `xb_inventory` | 分页参数 |
| `xb_document_read` | `docId`、分页参数 |
| `xb_find` | `term`、分页参数 |
| `xb_links` | `docId`，可选 `direction` 取 `in`、`out` 或 `both`，可选 `relation`、分页参数 |
| `xb_propose` | `requestId`、`reason`、`documents`，各文档带 `docId`、`diskHash`、`operations`。操作组可附 `dependsOn`。见[提案示例](agent-interface.md#31-一份提案的完整例子) |
| `xb_proposal_status` | `proposalId` |
| `xb_handoff_read` | `handoffId`，需另授交接权限 |
| `xb_report` | `requestId`、`handoffId`、`candidateCommit`、`specHash`、`config`、`environment`、`results`、`evidence` 在同一层，需另授报告权限 |

## 连接边界

- 本地适配器只中继字节流，标准输出只承载 MCP。桌面进程处理每条连接的协议状态、随机身份和配对码，不接受客户端传入的会话身份。每条连接一次执行一个工具请求。并行操作可用独立连接。客户端取消进行中的调用时会断开该连接，迟到的答复无法进入另一会话。
- Windows 使用 `\\.\pipe\` 下的随机管道。开始处理应用消息前，系统 Windows PowerShell 以固定脚本设置并复核[管道访问控制](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights)，仅允许当前用户且拒绝网络登录。无法设置时启动失败。Unix 使用 `/tmp` 下的独立随机目录和 socket，权限分别为 `0700` 与 `0600`。本机端点文件 `xb-bridge/endpoint` 只含随机标识，不接受外部主机、任意路径或 URL。不开放 HTTP 或 TCP 监听。
- 传输上限为每条请求 512 KiB、每条响应 512 KiB（含封装）。报告由应用另限 256 KiB。超长输入直接断开，超长响应返回 `LIMIT_EXCEEDED`。最多 16 条并存连接。单连接突发上限 60 条消息，此后每秒补充 10 条额度。桌面端的配对提示允许突发 8 次，此后每 5 秒补充一次。
- 初始化前无活动 15 秒、等待配对时无活动 5 分钟、配对后无活动 30 分钟或单次请求超过 90 秒均断开。大对象应缩小范围或分页，收到部分内容时不得整体替换。外部工具已获得的内容无法通过撤销追回。

## 重跑与证据

[协议测试](../tests/contracts/bridge.test.ts) 默认只使用 Node 标准库和项目已有的 tsx。下面的 PowerShell 另装官方 MCP TypeScript SDK 到独立临时目录，在同一次测试中增加两个独立的 `Client` 和 `StdioClientTransport` 实例。项目依赖及锁文件保持不变。

```powershell
$dir = Join-Path ([IO.Path]::GetTempPath()) ('xb-sdk-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $dir | Out-Null
npm install --prefix $dir --ignore-scripts --no-audit --no-fund @modelcontextprotocol/sdk@1.32.3
$env:XB_MCP_SDK = Join-Path $dir 'node_modules/@modelcontextprotocol/sdk'
node --import tsx --test tests/contracts/bridge.test.ts
Remove-Item Env:XB_MCP_SDK
```

本次 Windows 实测为 Node.js v24.19.0、SDK 1.32.3，4 项通过，0 项失败，0 项跳过。SDK 场景使用真实适配器源文件和测试用的桌面回调。两个连接均记录了协议协商结果、配对和断开；未配对的第二个连接读取被拒绝。测试输出中的诊断记录如下。

```json
{"sdk":"1.32.3","node":"v24.19.0","platform":"win32","protocols":["2025-11-25","2025-11-25"],"prompts":2,"disconnected":2,"deniedBeforePair":true,"initial":["xb_capabilities","xb_project_select"],"enabled":["xb_capabilities","xb_project_select","xb_context","xb_document_read","xb_propose","xb_report"],"calls":["xb_project_select","xb_capabilities","xb_propose","xb_project_select","xb_document_read","xb_context"]}
```

[桌面验证](../tests/desktop/agent-bridge.mjs) 使用打包的 Electron 程序、随附适配器与两个独立客户端。由系统文件框和配对确认的测试替身提供临时目录和确认结果。编辑器授权、读取、提案计算、审阅界面、撤销、失效和磁盘状态均经过桌面程序。运行 `node tests/desktop/agent-bridge.mjs`，报告写入 `reports/r3-bridge-<platform>.json`。已安装 Codex CLI 时默认使用 [Codex app-server](https://developers.openai.com/codex/app-server) 的 `mcpServer/tool/call` 和临时用户目录。环境变量 `XB_TEST_CODEX=1` 强制使用真实客户端，`0` 强制使用合成 stdio。未安装 CLI 且未指定该变量时只跑合成模式，报告中的 `clientMode` 会标出区别。真实客户端失败不会自动降级。

在 Windows x64 上，X-Builder 0.6.0（Electron 45.8.1）与两个独立的 Codex CLI 0.177.4 进程通过了 6 项桌面检查。首次授权时，两个客户端都只获准读取同一图形节点并建议修改文字，无法读取未授权文档、关联关系或对方的提案。第一份提案从 pending 进入 applied，撤销后为 undone。第二份从 pending 进入 stale。图形的磁盘文件始终与基线一致。随后撤销第二个客户端的授权，另授完整词典与新增规格权限，验证 `term.propose` 和 `document.proposeNew` 的提交、人工步骤模拟、状态查询和保存后的幂等重试。

TC-A09 在调用方模拟首次回执迟到。调用方超过等待期限后，在同一连接上用原请求 ID 和原负载重试，收到相同的提案 ID。复用原请求 ID 改传其他内容会收到 `REQUEST_ID_REUSED`。此场景保留 MCP 连接，主动取消在途请求导致断开的行为由协议测试单独验证。

验证范围仅限本机工具互操作。测试不发起模型对话，也不证明模型生成质量、其他客户端版本兼容性或其他操作系统上的运行结果。
