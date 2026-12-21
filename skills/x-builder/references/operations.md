# R3 文档操作字段

本页细化外部接口第 3 节中 `proposal.documents[].operations[]` 的四类编辑器操作和项目建议。手工回传不支持新建文档。先核对当前能力、文档版本、授权范围与允许的操作。提交只建立预览，保存由用户决定。

每项必须含 `op`、`group`、`target`、`args`。下表标“省略”的操作不接受 `expect`，其余必须完整填写。组名由 1 至 80 个中文等各语言文字、数字、下划线、点或短横线组成。可选 `dependsOn` 是同一份提案内的前置组名数组。字段大小写固定，禁止增加字段。除坐标、尺寸、偏移、数组、对象和明确标出的 `null`，字段值均为字符串。

同一批的定位和前提都取自**收到的原始内容**。全篇授权的 `anchor` 是 `{}`，`content` 是源码字符串。局部授权见各节。偏移量以 UTF-16 码元计，从 0 起，左闭右开。对字符串取 SHA-256 时使用 UTF-8、64 位小写十六进制摘要。不要格式化源码或重算磁盘版本。碰到目标重叠、重复键、过期版本或不完整输入，应重新读取完整范围。操作失败时整批不生效。

## 图形

| op | target | expect | args |
|---|---|---|---|
| diagram.addNode | pageId | 省略 | kind, text, x, y, w, h |
| diagram.setText | pageId, nodeId 或 pageId, edgeId | text | text |
| diagram.moveNode | pageId, nodeId | x, y | x, y |
| diagram.connect | pageId | 省略 | from, to, text |
| diagram.removeNode | pageId, nodeId | text, edgeIds | {} |

`{pageId,nodeId}` 仅返回节点的 `id,kind,text,x,y,w,h`，只允许改该节点文字或位置。缺少文字视为空字符串。坐标是绝对世界坐标，尺寸须大于零，数值均须有限且绝对值至多一千万。新增图元使用编辑器既有种类（如 `process`、`decision`），不接受图片或子图资源。新增对象 ID 由应用生成。同一批只能引用原有对象。

`from`、`to` 各为 `{"nodeId":"b","port":"right"}` 形式，端口可选 left、right、top、bottom。端点须为同页的两个不同节点。`edgeIds` 是与被删节点相连的**全部**连线 ID 数组，无连线填 `[]`。预览列出一并删除的连线。遇到锁定对象、组合移动、泳道成员联动或自连时先回编辑器处理。

```json
{"op":"diagram.setText","group":"stock","target":{"pageId":"page1","nodeId":"b"},"expect":{"text":"库存充足？"},"args":{"text":"可售库存 ≥ 购买数量？"}}
```

## Markdown

| op | target | expect | args |
|---|---|---|---|
| markdown.replaceBlock | start, end | hash, before, after | text |
| markdown.insertBlock | start, end | hash, before, after | text |
| markdown.linkDocument | start, end | hash, before, after | path, label |

区间必须精确对应一个编辑器块，块尾的行分隔符不计入区间。围栏、表格等多行块必须完整定位。不要凭标题文字定位。`hash` 是块源码的摘要。`before` 和 `after` 分别取紧邻区间之前最后 16 个、之后最前 16 个 Unicode 码点，包含换行，不足取全部。局部授权 `{start,end}` 仅返回该块源码，使用原文绝对偏移，`before` 和 `after` 都填空字符串。

插入和添加链接都接在目标块后，空块原地填入。新增链接用 `linkDocument`，`path` 使用目标文档相对路径，如 `./订单 1.md`，不预先转义，不允许上跳、绝对路径、URL 或片段。每块每批只修改一次。以下示例以单块 `# 商品` 为输入。

```json
{"op":"markdown.replaceBlock","group":"title","target":{"start":0,"end":4},"expect":{"hash":"3dfe0607ab09b4e307958d20939d2abfa6d26578b27c3ecbcf1d8260c1e5f264","before":"","after":""},"args":{"text":"# 商品数量"}}
```

## JSON 与 JSONC

| op | target | expect | args |
|---|---|---|---|
| json.add | pointer | parentHash | raw |
| json.replace | pointer | raw, parentHash | raw |
| json.remove | pointer | raw, parentHash | {} |

`pointer` 使用 JSON Pointer，键中的 `~` 和 `/` 分别写成 `~0` 和 `~1`。数组添加在基线下标前插入，用 `-` 追加。对象添加要求键名未占用。根值只可替换。`raw` 是完整值源码的字符串，保留引号、转义、长整数、小数尾零、指数及内部注释，不带外围空白。`parentHash` 对父容器的原始源码求摘要，包含括号。替换根值时对根值本身求摘要。

局部授权 `{pointer}` 返回该值的源码字符串，仅允许对同一非空指针做 `json.replace`，此时 `parentHash` 对授权值本身求摘要。下例为整文 `{"qty":2}`。

```json
{"op":"json.replace","group":"qty","target":{"pointer":"/qty"},"expect":{"raw":"2","parentHash":"1fc7d7d333dc4a41f0fcbde36745f2fabc441a6ae0e846ffcd32ceb4438dcc2a"},"args":{"raw":"3"}}
```

## 原生表格、CSV 与 TSV

| op | target | expect | args |
|---|---|---|---|
| table.addRow | {} | 省略 | cells |
| table.setCell | rowId, columnId | value, type | value |
| table.removeRow | rowId | cells | {} |

`cells` 是列 ID 到原始字符串的对象，删除时须列出原行全部已填键。新增行追加在末尾，应用分配行 ID 并使用列默认值。`value` 是字符串，包括整数、小数和布尔值。期望值中 `null` 表示原本没有该键，`""` 表示空串。原生表格的新值可用 `null` 删除该键。类型按列定义填写 text、integer、decimal、boolean、date、enum 或 reference。锁定、类型、必填、枚举和长度约束均生效。

局部授权 `{rowId}` 返回该行 `{id,cells,types}`，其中 `types` 按列 ID 列出类型。只允许改这一行的单元格或删除这一行。CSV/TSV 首行为列名，按源记录从 `r1`、`c1` 开始计数，各列为 text。带换行的引号字段仍只占一条记录。临时 ID 只用于本次磁盘版本，禁止推断下一版本的行列。

```json
{"op":"table.setCell","group":"qty","target":{"rowId":"r1","columnId":"qty"},"expect":{"value":"2","type":"integer"},"args":{"value":"3"}}
```

## 项目建议

只有相应名称出现在 `allowedOps` 时才能提交。三类操作均省略 `expect`，继续使用来源文档的 `docId` 和 `diskHash`。每项关系或新文档建议单独提交一份提案。项目建议暂存在本次会话中，保存和撤销写入均由用户决定。

| op | target | args | 条件 |
|---|---|---|---|
| link.propose | to, source, target | relation | 两份不同文档均须全篇授权。`to` 为目标 docId，`source` 与 `target` 为原有锚点，空字符串代表整篇 |
| term.propose | {} | id, domain, name, definition | 全篇授权项目词典，使用 `glossaryId` 指定的文档。可一次提出多个新词，不能和对同一词典的普通表格操作一起应用 |
| document.proposeNew | directoryId | name, kind, text | 仅限已连接并获准新建规格的客户端。以全篇授权的文档为依据，目录 ID 从 `xb_context` 的 `grant.directoryId` 取得 |

关系类型可用「说明」「依赖」「实现」「验证」「术语」「引用」。不允许重复提交已存在的关系。锚点可用唯一原句、`@偏移`、JSON Pointer、图元 ID 或表格的 `行ID::列ID`。请用户核对两端语义。

词条 ID 由 1–100 个字母、数字、下划线、点或短横线构成，不能与既有行列 ID 冲突。领域和名称限 1–256 字符、单行、无首尾空白，定义不能为空。同域同名会被拒绝。不同领域同名时先向用户指出歧义。

新文档只能在已授权的规格目录内新建。`name` 只填文件名，`kind` 取 md、json、jsonc、xtable、xdiagram，须与小写扩展名一致。`text` 为不超过 256 KiB 的完整 UTF-8 源文，不能含敏感数据或外部依赖。文件名冲突时停止，等用户决定新名称。禁止建议覆盖或删除原件。

```json
{"op":"link.propose","group":"规格依赖","target":{"to":"替换为目标文档的真实标识","source":"","target":""},"args":{"relation":"依赖"}}
```

```json
{"op":"term.propose","group":"库存词典","target":{},"args":{"id":"reserved","domain":"库存","name":"已预留量","definition":"仍被有效订单占用的库存"}}
```

```json
{"op":"document.proposeNew","group":"验收草稿","target":{"directoryId":"specs"},"args":{"name":"库存验收.md","kind":"md","text":"# 库存验收\n\n重复下单时的预期行为待确认。\n"}}
```
