// Shared by tools/list and admission to the desktop. The application validates
// document-specific targets, arguments, preconditions and the current grant.
type Schema = {
  type: string | string[], enum?: string[], const?: number, pattern?: string,
  minLength?: number, maxLength?: number, minimum?: number, maximum?: number,
  items?: Schema, minItems?: number, maxItems?: number,
  properties?: Record<string, Schema>, required?: string[], additionalProperties?: false,
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function object(properties: Record<string, Schema>, optional: string[] = []): Schema {
  return { type: 'object', properties, additionalProperties: false,
    required: Object.keys(properties).filter(key => !optional.includes(key)) }
}
function list(items: Schema, minItems = 0, maxItems = 1000): Schema {
  return { type: 'array', items, minItems, maxItems }
}
function text(maxLength: number, minLength = 1): Schema {
  return { type: 'string', minLength, maxLength }
}
function choice(...values: string[]): Schema {
  return { type: 'string', enum: values }
}

const id = text(256)
const requestId = { type: 'string', pattern: '^[A-Za-z0-9_.-]{1,100}$' }
const group = { type: 'string', pattern: '^[\\p{L}\\p{N}_.-]{1,80}$' }
const version = { contractVersion: { type: 'integer', const: 1 } }
const base = { ...version, projectId: id, contextEpoch: { type: 'integer', minimum: 0 } }
const page = { cursor: text(1024), limit: { type: 'integer', minimum: 1, maximum: 200 } }
const hash = { type: 'string', pattern: '^[0-9a-f]{64}$' }
const data = { type: 'object' }
const operation = object({
  op: choice('diagram.addNode', 'diagram.setText', 'diagram.moveNode', 'diagram.connect', 'diagram.removeNode',
    'markdown.insertBlock', 'markdown.replaceBlock', 'markdown.linkDocument',
    'json.add', 'json.replace', 'json.remove', 'table.addRow', 'table.setCell', 'table.removeRow',
    'link.propose', 'term.propose', 'document.proposeNew'),
  group, dependsOn: list(group, 0, 200), target: data, args: data, expect: data,
}, ['dependsOn', 'expect'])

function tool(name: string, description: string, inputSchema: Schema) {
  return { name, description, inputSchema }
}
export const tools = [
  tool('xb_capabilities', '查询契约版本、配对状态、当前获准的操作和限制。', object(version)),
  tool('xb_project_select', '请用户在桌面核对配对码并选择当前、打开或新建的项目。', object({
    ...version, requestId, purpose: text(512), action: choice('current', 'open', 'new'),
  })),
  tool('xb_context', '查看授权范围和工作树上下文。', object(base)),
  tool('xb_inventory', '按页列出已授权的文档摘要。', object({ ...base, ...page }, Object.keys(page))),
  tool('xb_document_read', '按文档 ID 读取已保存的授权内容。', object({
    ...base, docId: id, ...page,
  }, Object.keys(page))),
  tool('xb_find', '在已授权的文档中查找关键词。', object({
    ...base, term: text(1024), ...page,
  }, Object.keys(page))),
  tool('xb_links', '查询已授权的直接关系。', object({
    ...base, docId: id, direction: choice('in', 'out', 'both'), relation: id, ...page,
  }, ['direction', 'relation', ...Object.keys(page)])),
  tool('xb_propose', '提交分组修改建议，等待人工审阅。', object({
    ...base, requestId, reason: text(2048),
    documents: list(object({ docId: id, diskHash: hash, operations: list(operation, 1, 200) }), 1, 50),
  })),
  tool('xb_proposal_status', '查询提案的分组和持久化状态。', object({ ...base, proposalId: id })),
  tool('xb_handoff_read', '按交接 ID 读取用户确认的规格。', object({ ...base, handoffId: id })),
  tool('xb_report', '对指定交接附上外部执行报告，供用户核对。', object({
    ...base, requestId, handoffId: id, candidateCommit: { type: 'string', pattern: '^[0-9a-f]{40}([0-9a-f]{24})?$' },
    specHash: hash, config: text(4096), environment: text(4096),
    results: list(object({
      id: choice('build', 'unit', 'integration', 'static', 'security'),
      status: choice('passed', 'failed', 'timeout', 'skipped', 'cancelled', 'not_run'),
      command: text(4096, 0), startedAt: text(4096, 0), finishedAt: text(4096, 0), exitCode: { type: ['integer', 'null'] },
      cases: list(text(4096), 0, 128), assertions: list(text(4096), 0, 128), failure: text(4096, 0),
    }), 0, 5),
    evidence: list(object({ name: text(1024), sha256: hash }), 0, 32),
  })),
]

export const initialTools = tools.slice(0, 2).map(tool => tool.name)

// Only the JSON Schema keywords emitted above are supported here.
export function accepts(schema: Schema, value: unknown): boolean {
  if (Array.isArray(schema.type)) return value === null || Number.isSafeInteger(value)
  if (schema.type === 'integer') {
    return typeof value === 'number' && Number.isSafeInteger(value) &&
      (schema.const === undefined || value === schema.const) &&
      value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity)
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') return false
    const length = [...value].length
    return length >= (schema.minLength ?? 0) && length <= (schema.maxLength ?? Infinity) &&
      (!schema.enum || schema.enum.includes(value)) && (!schema.pattern || new RegExp(schema.pattern, 'u').test(value))
  }
  if (schema.type === 'array') {
    return Array.isArray(value) && value.length >= schema.minItems! && value.length <= schema.maxItems! &&
      value.every(item => accepts(schema.items!, item))
  }
  if (schema.type !== 'object' || !record(value)) return false
  if (!schema.properties) return true
  return schema.required!.every(key => Object.hasOwn(value, key)) &&
    Object.keys(value).every(key => Object.hasOwn(schema.properties!, key) && accepts(schema.properties![key], value[key]))
}
