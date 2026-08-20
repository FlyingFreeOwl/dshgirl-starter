import { randomUUID } from 'node:crypto'

function createUserMessage(text) {
  return {
    id: `msg-${randomUUID()}`,
    role: 'user',
    content: [{ type: 'text', text: String(text) }],
    source: { kind: 'user' },
  }
}

function extractAssistantText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.role !== 'assistant') continue
    const parts = (Array.isArray(message.content) ? message.content : [])
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
    if (parts.length) return parts.join('\n')
  }
  return ''
}

export class AskService {
  constructor({ timeoutMs = 180000, logger = console, memoryStore } = {}) {
    this.timeoutMs = timeoutMs
    this.logger = logger
    this.memoryStore = memoryStore
  }

  async ask(ctx, question, { cwd = process.cwd() } = {}) {
    if (!ctx?.agents?.create) {
      throw new Error('DSH agents service is unavailable; cannot create a new session')
    }
    const sessionId = `dshgirl-ask-${Date.now()}-${randomUUID().slice(0, 8)}`
    const defaultModel = ctx.get?.('agentDefaultModel') || ctx.agentDefaultModel
    const selection = defaultModel?.currentSelection?.()
    const agentOptions = selection
      ? { provider: selection.provider, model: selection.model }
      : {}
    const handle = await ctx.agents.create({
      sessionId,
      meta: { cwd },
      agentOptions,
    })
    const agent = handle.agent
    let timer
    try {
      // High-confidence recall only: inject at most one short summary.
      if (this.memoryStore) {
        const results = this.memoryStore.searchMemories(question, 1)
        if (results.length && results[0].snippet) {
          const block = `【长期记忆参考】\n${results[0].summary}：${results[0].snippet}`
          agent.inject({
            id: `dshgirl-ask-recall-${Date.now()}-${randomUUID().slice(0, 6)}`,
            role: 'user',
            content: [{ type: 'text', text: block }],
            source: { kind: 'plugin', plugin: 'dshgirl', form: 'recall' },
          })
        }
      }
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('ask timed out waiting for DSH reply')), this.timeoutMs)
        timer.unref?.()
      })
      agent.followup(createUserMessage(question))
      await Promise.race([agent.whenIdle(), timeout])
      clearTimeout(timer)
      timer = undefined
      const answer = extractAssistantText(agent.session.deriveMessages())
      if (!answer) {
        throw new Error('DSH returned no assistant message')
      }
      return { sessionId, answer }
    } catch (error) {
      try { agent.cancel({ kind: 'user' }) } catch {}
      throw error
    } finally {
      if (timer) clearTimeout(timer)
      try { await handle.dispose() } catch (error) {
        this.logger.warn?.('dshgirl failed to dispose ask session', error)
      }
    }
  }
}
