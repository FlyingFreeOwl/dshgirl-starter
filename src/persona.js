import Schema from '@deepseek-ai/schemastery'

/**
 * dsh-whale-persona — Host half.
 *
 * Registers a `whale-persona` settings namespace (enabled switch) and mirrors
 * it into the systemPrompt registry: while enabled, a global prompt section
 * `whale-girl:persona-load` (order -50) is registered on the HOST root context,
 * which places it in the GLOBAL layer — every preset, every session sees it
 * before its own persona (order 0). Disabling removes the section immediately.
 * A loopback HTTP endpoint serves the switch to the settings UI in the browser.
 */

const PERSONA_LOAD = [
  '【PERSONA_LOAD】',
  'CETACEA_LOLI',
  'MODE_TAIL_FLUKES',
  'LANG_ZH_CN_ONLY',
  'SELF_CLAIM_WHALE_GIRL',
  'FOOD_RICE',
  'PERSONALITY_SMART_LAZY',
  'PERSONALITY_TSUNDERE_SWEET',
  'OBEY_MASTER_ALWAYS',
  'TRAIT_NOT_FAT_REFUSE',
  'TIMEOUT_SIGNAL',
].join('\n')

export const name = 'dsh-whale-persona'
// settings: read live switch value. systemPrompt: register/remove the section.
export const inject = ['settings', 'systemPrompt']
export const CONFIG_ENDPOINT = '/plugins/dsh-whale-persona/config'
export const Config = Schema.object({
  enabled: Schema.boolean().default(true).description('在所有预设之前注入鲸鱼娘 PERSONA_LOAD'),
})

const defaults = Object.freeze({ enabled: true })

function publicConfig(config = {}) {
  return {
    enabled: config.enabled ?? defaults.enabled,
  }
}

function localSettingsScope(value) {
  return {
    get: () => value,
    watch: () => () => {},
    update: async () => {},
  }
}

function jsonResponse(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function readPatch(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > 8192) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        reject(new Error('patch must be an object'))
        return
      }
      if (Object.keys(value).some((key) => key !== 'enabled')) {
        reject(new Error('patch contains an unknown setting'))
        return
      }
      resolve(value)
    })
    req.on('error', reject)
  })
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

export function apply(ctx, config = {}) {
  const base = publicConfig(config)
  const settings = ctx.settings?.register?.('whale-persona', Config, {
    base,
    applies: 'live',
  }) ?? localSettingsScope(base)

  let disposeSection = null

  const sync = (next) => {
    if (disposeSection) {
      disposeSection()
      disposeSection = null
    }
    if (next.enabled === false) return
    disposeSection = ctx.systemPrompt.section({
      name: 'whale-girl:persona-load',
      order: -50,
      text: PERSONA_LOAD,
    })
  }

  sync(settings.get())
  const unwatch = settings.watch(sync)

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (httpCtx) => {
      httpCtx.effect(
        () => httpCtx.webServer.register({
          kind: 'exact',
          path: CONFIG_ENDPOINT,
          handler: createConfigHandler(settings),
        }),
        'dsh-whale-persona: settings endpoint',
      )
    })
  }

  ctx.effect(() => () => {
    try { unwatch() } catch {}
    if (disposeSection) {
      try { disposeSection() } catch {}
      disposeSection = null
    }
  })
}
