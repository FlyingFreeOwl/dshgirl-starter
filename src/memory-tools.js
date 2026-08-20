import { defineTool } from '@deepseek-ai/dsh-tools'

function resultText(results) {
  if (!Array.isArray(results) || results.length === 0) {
    return '没有找到相关长期记忆。'
  }
  const lines = results.map((item, index) => {
    const kind = item.kind === 'note' ? '记事' : item.kind === 'ask' ? '历史问答' : '长期记忆'
    return `${index + 1}. [${kind}] ${item.summary}\n   ${item.snippet}`
  })
  return lines.join('\n')
}

export function registerMemoryTools(ctx, memoryStore) {
  ctx.tools.register(defineTool({
    name: 'dshgirl_recall_memory',
    description: 'Search the dshgirl shared long-term memory. Use this when the user asks about something from the past, their preferences, previous conversations, notes, or anything that might have been remembered earlier. Returns a small compact list of matching memories.',
    parameters: {
      keyword: {
        type: 'string',
        required: true,
        description: 'Keyword or phrase to search in memories, notes, and past Q&A.',
      },
      limit: {
        type: 'integer',
        description: 'Maximum number of results to return. Default 3, max 5.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          results: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                kind: { type: 'string', required: true },
                key: { type: 'string', required: true },
                summary: { type: 'string', required: true },
                snippet: { type: 'string', required: true },
                updatedAt: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: resultText(value.results) }],
    },
    execute: async (args) => {
      const limit = Math.min(5, Math.max(1, Number(args.limit) || 3))
      return { results: memoryStore.searchMemories(args.keyword, limit) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'dshgirl_save_memory',
    description: 'Save a concise fact into the dshgirl shared long-term memory. Use this when the user explicitly asks you to remember something, states a durable preference, or reveals an important fact that other DSH sessions should know later. Do NOT save secrets, API keys, or passwords.',
    parameters: {
      key: {
        type: 'string',
        required: true,
        description: 'Stable memory key, e.g. "preference:language" or "fact:project-path".',
      },
      value: {
        type: 'string',
        required: true,
        description: 'Short memory value, ideally under 200 characters.',
      },
      scope: {
        type: 'string',
        description: 'Memory scope. Default "global" for cross-session sharing.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          id: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.ok ? '已保存到长期记忆。' : '保存失败。' }],
    },
    execute: async (args) => {
      const memory = memoryStore.remember(args.key, args.value, args.scope || 'global')
      return { ok: true, id: memory.id }
    },
  }))
}
