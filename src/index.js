import Schema from '@deepseek-ai/schemastery'
import { apply as applyDafeiyu, Config as DafeiyuConfig, inject as dafeiyuInject } from './dafeiyu.js'
import { apply as applyPersona, Config as PersonaConfig, inject as personaInject } from './persona.js'
import balanceWidget from './balance-widget.js'

export const name = 'dshgirl'

// Union of all service requirements from the merged components.
export const inject = [...new Set([
  ...(dafeiyuInject || []),
  ...(personaInject || []),
  ...(balanceWidget.inject || []),
])]

export const Config = Schema.object({
  dafeiyu: DafeiyuConfig,
  persona: PersonaConfig,
})

export function apply(ctx, config = {}) {
  // Desktop pet / BigFish companion
  applyDafeiyu(ctx, config.dafeiyu ?? {})

  // Whale-girl persona injection
  applyPersona(ctx, config.persona ?? {})

  // Balance widget
  balanceWidget.apply(ctx, config.widget ?? {})
}
