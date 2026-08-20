import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Schema from '@deepseek-ai/schemastery'
import { CompanionReducer } from './companion-reducer.js'
import { HelperProcess } from './helper-process.js'
import { MemoryStore } from './memory-store.js'
import { ReminderScheduler } from './reminder-scheduler.js'
import { AskService } from './ask-service.js'
import { registerMemoryTools } from './memory-tools.js'
import {
  CompanionMessageKind,
  CompanionState,
  createMessage,
} from './protocol.js'

const require = createRequire(import.meta.url)
const pkg = require('../package.json')
const here = dirname(fileURLToPath(import.meta.url))
const buildPythonPath = resolve(here, '..', '.build', 'python-env', 'Scripts', 'python.exe')

export const name = 'dsh-dafeiyu'
// The plugin's feature is built on session events, and mounting requires the
// settings service (used to read live config). Keep the declared inject in
// sync with those real hard dependencies instead of listing a service that
// is never consumed directly.
export const inject = ['sessions', 'settings', 'agents', 'agentDefaultModel', 'tools']
export const CONFIG_ENDPOINT = '/plugins/dsh-dafeiyu/config'
export const Config = Schema.object({
  enabled: Schema.boolean().default(true).description('启用桌面大肥鱼'),
  scale: Schema.number().min(0.7).max(1.4).step(0.05).default(1).role('slider').description('角色大小'),
  bubbleScale: Schema.number().min(0.8).max(1.2).step(0.05).default(1).role('slider').description('气泡大小'),
  activityLevel: Schema.union([
    Schema.const('quiet').description('安静'),
    Schema.const('normal').description('标准'),
    Schema.const('lively').description('活泼'),
  ]).default('normal').description('空闲微动作频率'),
  reducedMotion: Schema.boolean().default(false).description('减少走动、循环帧和程序化晃动'),
  bubbleMode: Schema.union([
    Schema.const('always').description('常驻显示'),
    Schema.const('hidden').description('完全隐藏'),
    Schema.const('custom').description('自定义显示状态'),
  ]).default('always').description('气泡显示模式'),
  bubbleStates: Schema.array(Schema.string()).default(['SUCCESS', 'ERROR', 'WAITING']).description('自定义模式下显示气泡的状态'),
  includeSubagents: Schema.boolean().default(false).description('允许子 Agent 抢占宠物状态'),
  memoryTool: Schema.boolean().default(true).description('向 DSH 提供长期记忆查询/保存工具'),
  memoryAutoRecall: Schema.boolean().default(true).description('用户提到过去/记忆时自动注入少量记忆摘要'),
  memoryAutoStore: Schema.boolean().default(true).description('用户明确要求记住时自动保存长期记忆'),
}).description('由 DeepSeek Harness 状态驱动的桌面大肥鱼伴侣')

const defaults = Object.freeze({
  enabled: true,
  scale: 1,
  bubbleScale: 1,
  activityLevel: 'normal',
  reducedMotion: false,
  bubbleMode: 'always',
  bubbleStates: ['SUCCESS', 'ERROR', 'WAITING'],
  includeSubagents: false,
  memoryTool: true,
  memoryAutoRecall: true,
  memoryAutoStore: true,
})

function publicConfig(config = {}) {
  return {
    enabled: config.enabled ?? defaults.enabled,
    scale: config.scale ?? defaults.scale,
    bubbleScale: config.bubbleScale ?? defaults.bubbleScale,
    activityLevel: config.activityLevel ?? defaults.activityLevel,
    reducedMotion: config.reducedMotion ?? defaults.reducedMotion,
    bubbleMode: config.bubbleMode ?? defaults.bubbleMode,
    bubbleStates: Array.isArray(config.bubbleStates) ? config.bubbleStates : defaults.bubbleStates,
    includeSubagents: config.includeSubagents ?? defaults.includeSubagents,
    memoryTool: config.memoryTool ?? defaults.memoryTool,
    memoryAutoRecall: config.memoryAutoRecall ?? defaults.memoryAutoRecall,
    memoryAutoStore: config.memoryAutoStore ?? defaults.memoryAutoStore,
  }
}

function localSettingsScope(value) {
  return {
    get: () => value,
    watch: () => () => {},
  }
}

function jsonResponse(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

async function readPatch(req) {
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 8192) throw new Error('request body is too large')
    chunks.push(chunk)
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('patch must be an object')
  const allowed = new Set(Object.keys(defaults))
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new Error('patch contains an unknown setting')
  return value
}

export function createConfigHandler(settings) {
  return async (req, res) => {
    if (!isLoopback(req.socket?.remoteAddress)) {
      jsonResponse(res, 403, { error: 'local access only' })
      return
    }
    const origin = req.headers?.origin
    if (origin) {
      let originHost
      try { originHost = new URL(origin).host } catch {}
      if (!originHost || originHost !== req.headers.host) {
        jsonResponse(res, 403, { error: 'origin mismatch' })
        return
      }
    }
    if (req.method === 'GET') {
      jsonResponse(res, 200, settings.get())
      return
    }
    if (req.method !== 'PATCH') {
      jsonResponse(res, 405, { error: 'method not allowed' })
      return
    }
    try {
      await settings.update(await readPatch(req))
      jsonResponse(res, 200, settings.get())
    } catch (error) {
      jsonResponse(res, 400, { error: error instanceof Error ? error.message : String(error) })
    }
  }
}

function mount(ctx, config = {}, eventCtx = ctx) {
  const logger = ctx.logger ?? console
  const base = publicConfig(config)
  const settings = ctx.settings?.register?.('dsh-dafeiyu', Config, {
    base,
    applies: 'live',
  }) ?? localSettingsScope(base)

  let bridge
  let reducer
  let restartTimer
  const memoryStore = new MemoryStore()
  if (base.memoryTool !== false && eventCtx.tools?.register) {
    registerMemoryTools(eventCtx, memoryStore)
  }
  const askService = new AskService({ logger, memoryStore })
  const reminderScheduler = new ReminderScheduler({
    store: memoryStore,
    logger,
    onTrigger: (reminder) => {
      bridge?.send(createMessage(CompanionMessageKind.REMINDER_TRIGGER, { reminder }))
    },
  })

  const stopRuntime = (reason = 'settings-change') => {
    bridge?.stop(reason)
    bridge = undefined
    reducer = undefined
  }

  const restartRuntime = (next) => {
    stopRuntime('settings-change')
    startRuntime(next)
  }

  const applyLiveSettings = (next) => {
    for (const message of reducer.setIncludeSubagents(next.includeSubagents === true)) bridge.send(message)
    bridge.send(createMessage(CompanionMessageKind.CONFIG, {
      scale: next.scale ?? defaults.scale,
      bubbleScale: next.bubbleScale ?? defaults.bubbleScale,
      activityLevel: next.activityLevel ?? defaults.activityLevel,
      reducedMotion: next.reducedMotion === true,
      bubbleMode: next.bubbleMode ?? defaults.bubbleMode,
      bubbleStates: Array.isArray(next.bubbleStates) ? next.bubbleStates : defaults.bubbleStates,
    }))
  }

  const scheduleRestart = (next) => {
    if (restartTimer) clearTimeout(restartTimer)
    restartTimer = setTimeout(() => {
      restartTimer = undefined
      restartRuntime(next)
    }, 400)
    restartTimer.unref?.()
  }

  const startRuntime = (resolved) => {
    if (resolved.enabled === false) {
      logger.info?.('dsh-dafeiyu is disabled')
      return
    }
    const helperConfig = config.helper ?? {}
    bridge = new HelperProcess({
      ...helperConfig,
      onMessage: handleHelperMessage,
      usePython: existsSync(buildPythonPath),
      env: {
        ...helperConfig.env,
        DSH_DAFEIYU_USE_PYTHON: existsSync(buildPythonPath) ? '1' : (helperConfig.env?.DSH_DAFEIYU_USE_PYTHON ?? '0'),
        DSH_DAFEIYU_PYTHON: existsSync(buildPythonPath) ? buildPythonPath : (helperConfig.env?.DSH_DAFEIYU_PYTHON ?? ''),
        DSH_DAFEIYU_SCALE: String(resolved.scale ?? defaults.scale),
        DSH_DAFEIYU_BUBBLE_SCALE: String(resolved.bubbleScale ?? defaults.bubbleScale),
        DSH_DAFEIYU_ACTIVITY_LEVEL: String(resolved.activityLevel ?? defaults.activityLevel),
        DSH_DAFEIYU_REDUCED_MOTION: resolved.reducedMotion === true ? '1' : '0',
        DSH_DAFEIYU_BUBBLE_MODE: String(resolved.bubbleMode ?? defaults.bubbleMode),
        DSH_DAFEIYU_BUBBLE_STATES: (Array.isArray(resolved.bubbleStates) ? resolved.bubbleStates : defaults.bubbleStates).join(','),
        DSH_DAFEIYU_WEBUI_URL: String(config.webuiUrl ?? process.env.DSH_DAFEIYU_WEBUI_URL ?? 'http://127.0.0.1:3080/'),
      },
    }, logger)
    reducer = new CompanionReducer({ includeSubagents: resolved.includeSubagents === true })
    bridge.start()
    bridge.send(createMessage(CompanionMessageKind.HELLO, {
      state: CompanionState.IDLE,
      host: 'deepseek-harness',
      pluginVersion: pkg.version,
      message: 'BigFish connected to DSH',
    }))
    bridge.send(createMessage(CompanionMessageKind.STATE, {
      state: CompanionState.IDLE,
      phase: 'plugin-start',
      stage: '等待任务',
      message: '我在这儿等新任务哦',
      detail: 'DSH · 等待下一次任务',
    }))
    logger.info?.('dsh-dafeiyu companion bridge started')
  }

  const handleHelperMessage = (message) => {
    const requestId = message.requestId
    const reply = (kind, payload = {}) => {
      bridge?.send(createMessage(kind, { ...payload, requestId }))
    }
    const fail = (error) => {
      logger.error?.('dshgirl helper request failed', error)
      reply(CompanionMessageKind.ERROR_RESULT, { error: error instanceof Error ? error.message : String(error) })
    }
    try {
      switch (message.kind) {
        case CompanionMessageKind.ASK: {
          const question = String(message.question || '').trim()
          if (!question) return fail(new Error('question is empty'))
          askService.ask(eventCtx, question)
            .then(({ sessionId, answer }) => {
              memoryStore.saveConversationMemory({ question, answer, sessionId })
              reply(CompanionMessageKind.ASK_RESULT, { answer, sessionId })
            })
            .catch(fail)
          return
        }
        case CompanionMessageKind.NOTE_ADD: {
          const note = memoryStore.addNote({
            title: message.title,
            content: message.content,
            tags: message.tags,
            scope: message.scope,
          })
          reply(CompanionMessageKind.NOTE_ADDED, { note })
          return
        }
        case CompanionMessageKind.NOTE_LIST: {
          const notes = memoryStore.listNotes(message.scope)
          reply(CompanionMessageKind.NOTE_LIST_RESULT, { notes })
          return
        }
        case CompanionMessageKind.NOTE_GET: {
          const note = memoryStore.getNote(message.id)
          reply(CompanionMessageKind.NOTE_GET_RESULT, { note })
          return
        }
        case CompanionMessageKind.NOTE_DELETE: {
          const ok = memoryStore.deleteNote(message.id)
          reply(CompanionMessageKind.NOTE_DELETED, { ok })
          return
        }
        case CompanionMessageKind.REMINDER_ADD: {
          const reminder = memoryStore.addReminder({
            noteId: message.noteId,
            content: message.content,
            remindAt: message.remindAt,
            repeat: message.repeat,
          })
          reply(CompanionMessageKind.REMINDER_ADDED, { reminder })
          return
        }
        case CompanionMessageKind.REMINDER_LIST: {
          const reminders = memoryStore.listReminders(message.includeDone === true)
          reply(CompanionMessageKind.REMINDER_LIST_RESULT, { reminders })
          return
        }
        case CompanionMessageKind.REMINDER_DONE: {
          const ok = memoryStore.markReminderDone(message.id)
          reply(CompanionMessageKind.REMINDER_DONE_RESULT, { ok })
          return
        }
        case CompanionMessageKind.REMINDER_DELETE: {
          const ok = memoryStore.deleteReminder(message.id)
          reply(CompanionMessageKind.REMINDER_DELETED, { ok })
          return
        }
        case CompanionMessageKind.MEMORY_WRITE: {
          const memory = memoryStore.remember(message.key, message.value, message.scope)
          reply(CompanionMessageKind.MEMORY_WRITE_RESULT, { memory })
          return
        }
        case CompanionMessageKind.MEMORY_RECALL: {
          const memories = memoryStore.recall(message.keyword, message.scope)
          reply(CompanionMessageKind.MEMORY_RECALL_RESULT, { memories })
          return
        }
        case CompanionMessageKind.MEMORY_LIST: {
          const memories = memoryStore.listMemories(message.scope)
          reply(CompanionMessageKind.MEMORY_LIST_RESULT, { memories })
          return
        }
        default:
          logger.debug?.(`dshgirl unhandled helper message: ${message.kind}`)
      }
    } catch (error) {
      fail(error)
    }
  }

  startRuntime(settings.get())
  reminderScheduler.start()

  // The companion intentionally observes every DSH session. Loader entries may
  // live inside a scoped composition, so use the unscoped root bus and dispose
  // the registrations explicitly with this plugin's lifecycle.
  // Never let an exception from this optional companion escape into the shared
  // session bus: a throw here could stop every other subscriber from seeing
  // the event, which would look exactly like "installing the pet broke other
  // plugins".
  const textFromContent = (content) => Array.isArray(content)
    ? content.filter((block) => block && block.type === 'text' && typeof block.text === 'string').map((block) => block.text).join(' ')
    : ''
  const MEMORY_RECALL_RE = /之前|上次|以前|还记得|我的偏好|记住|回忆|remember|preference|history/i
  const MEMORY_STORE_RE = /记住|记得|以后要用|别忘了|please remember|remember this/i

  const offEvent = eventCtx.on('session/event', (session, event) => {
    try {
      if (bridge && reducer) {
        for (const message of reducer.handle(session, event)) bridge.send(message)
      }

      // Low-cost auto recall: only on explicit memory-related wording, and only
      // injects at most two short summaries.
      if (event.type === 'user/message' && base.memoryAutoRecall !== false) {
        const text = textFromContent(event.data.message?.content)
        if (text && MEMORY_RECALL_RE.test(text)) {
          const agent = eventCtx.agents?.get?.(session.id)
          const results = memoryStore.searchMemories(text, 2)
          if (agent && results.length) {
            const block = '【长期记忆参考】\n' + results.map((item) => `- ${item.summary}：${item.snippet}`).join('\n')
            agent.inject({
              id: `dshgirl-recall-${Date.now()}-${Math.random().toString(16).slice(2)}`,
              role: 'user',
              content: [{ type: 'text', text: block }],
              source: { kind: 'plugin', plugin: 'dshgirl', form: 'recall' },
            })
          }
        }
      }

      // Low-cost auto store: only when the user explicitly asks DSH to remember.
      if (event.type === 'turn/end' && base.memoryAutoStore !== false) {
        const messages = session.deriveMessages()
        const lastUser = [...messages].reverse().find((m) => m.role === 'user')
        const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
        const question = textFromContent(lastUser?.content)
        const answer = textFromContent(lastAssistant?.content)
        if (question && answer && MEMORY_STORE_RE.test(`${question}\n${answer}`)) {
          memoryStore.saveConversationMemory({ question, answer, sessionId: session.id })
        }
      }
    } catch (error) {
      logger.error?.('dsh-dafeiyu failed to handle session event', error)
    }
  }, { global: true })
  const offDisposed = eventCtx.on('session/disposed', (session) => {
    if (!bridge || !reducer) return
    try {
      for (const message of reducer.disposeSession(session)) bridge.send(message)
    } catch (error) {
      logger.error?.('dsh-dafeiyu failed to dispose session', error)
    }
  }, { global: true })

  const unwatch = settings.watch((next) => {
    // Disabling is the only path that tears the helper down.  Every other
    // setting is applied live through a CONFIG message, so sliders never
    // restart the pet.  Starting a previously-disabled runtime is debounced
    // to avoid spawning repeatedly while settings settle.
    if (next.enabled === false) {
      if (restartTimer) {
        clearTimeout(restartTimer)
        restartTimer = undefined
      }
      stopRuntime('settings-change')
      return
    }
    if (!bridge) {
      scheduleRestart(next)
      return
    }
    if (restartTimer) {
      clearTimeout(restartTimer)
      restartTimer = undefined
    }
    applyLiveSettings(next)
  })
  if (eventCtx.webServer?.register) {
    const webDisposers = []
    const readJsonBody = async (req) => {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 1024 * 1024) throw new Error('body too large')
        chunks.push(chunk)
      }
      if (!chunks.length) return {}
      return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    }
    const wrap = (handler) => async (req, res) => {
      try {
        await handler(req, res)
      } catch (error) {
        jsonResponse(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    }

    webDisposers.push(eventCtx.webServer.register({ kind: 'exact', path: CONFIG_ENDPOINT, handler: createConfigHandler(settings) }))
    webDisposers.push(eventCtx.webServer.register({
      kind: 'exact',
      path: '/plugins/dshgirl/notes',
      handler: wrap(async (req, res) => {
        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          const note = memoryStore.addNote(body)
          jsonResponse(res, 200, { ok: true, note })
          return
        }
        jsonResponse(res, 200, { ok: true, notes: memoryStore.listNotes() })
      }),
    }))
    webDisposers.push(eventCtx.webServer.register({
      kind: 'exact',
      path: '/plugins/dshgirl/reminders',
      handler: wrap(async (req, res) => {
        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          const reminder = memoryStore.addReminder(body)
          jsonResponse(res, 200, { ok: true, reminder })
          return
        }
        jsonResponse(res, 200, { ok: true, reminders: memoryStore.listReminders(true) })
      }),
    }))
    webDisposers.push(eventCtx.webServer.register({
      kind: 'exact',
      path: '/plugins/dshgirl/memories',
      handler: wrap(async (req, res) => {
        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          const memory = memoryStore.remember(body.key, body.value, body.scope)
          jsonResponse(res, 200, { ok: true, memory })
          return
        }
        jsonResponse(res, 200, { ok: true, memories: memoryStore.listMemories() })
      }),
    }))
    webDisposers.push(eventCtx.webServer.register({
      kind: 'exact',
      path: '/plugins/dshgirl/memories/recall',
      handler: wrap(async (req, res) => {
        const body = await readJsonBody(req)
        jsonResponse(res, 200, { ok: true, memories: memoryStore.recall(body.keyword, body.scope) })
      }),
    }))
    webDisposers.push(eventCtx.webServer.register({
      kind: 'exact',
      path: '/plugins/dshgirl/ask',
      handler: wrap(async (req, res) => {
        if (req.method !== 'POST') {
          jsonResponse(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        const question = String(body.question || '').trim()
        if (!question) throw new Error('question is empty')
        const { sessionId, answer } = await askService.ask(eventCtx, question, { cwd: body.cwd || process.cwd() })
        memoryStore.saveConversationMemory({ question, answer, sessionId })
        jsonResponse(res, 200, { ok: true, sessionId, answer })
      }),
    }))
    eventCtx.effect(() => () => {
      for (const dispose of webDisposers) {
        try { dispose() } catch {}
      }
    }, 'dshgirl: web endpoints')
  }
  ctx.effect(() => () => {
    if (restartTimer) clearTimeout(restartTimer)
    restartTimer = undefined
    offEvent?.()
    offDisposed?.()
    unwatch()
    reminderScheduler.stop()
    stopRuntime('dsh-host-stop')
  })
}

export function apply(ctx, config = {}) {
  if (typeof ctx.inject === 'function') {
    ctx.inject(['settings'], (settingsCtx) => mount(settingsCtx, config, ctx))
    return
  }
  mount(ctx, config)
}

export {
  CompanionMessageKind,
  CompanionReducer,
  CompanionState,
  HelperProcess,
}
