window.__ModuleLoader__.load({ id: 'dsh-whale-persona', factory: (require) => {
  const module = { exports: {} }
  const exports = module.exports
  const React = require('react')
  const { useEffect, useState } = React
  const CONFIG_ENDPOINT = '/plugins/dsh-whale-persona/config'

  const rowStyle = {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 20,
  }
  const textStyle = { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }

  function PersonaToggleRow() {
    const [status, setStatus] = useState('loading')
    const [enabled, setEnabled] = useState(true)
    const [busy, setBusy] = useState(false)
    const writable = status === 'ready' && !busy

    useEffect(() => {
      let active = true
      fetch(CONFIG_ENDPOINT, { cache: 'no-store' })
        .then(async (response) => {
          if (!response.ok) throw new Error(`settings request failed: ${response.status}`)
          return response.json()
        })
        .then((next) => { if (active) { setEnabled(next.enabled !== false); setStatus('ready') } })
        .catch(() => { if (active) setStatus('unavailable') })
      return () => { active = false }
    }, [])

    const write = async (next) => {
      setBusy(true)
      try {
        const response = await fetch(CONFIG_ENDPOINT, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ enabled: next }),
        })
        if (!response.ok) throw new Error(`settings write failed: ${response.status}`)
        const updated = await response.json()
        setEnabled(updated.enabled !== false)
        setStatus('ready')
      } catch {
        setStatus('unavailable')
      } finally {
        setBusy(false)
      }
    }

    return React.createElement('div', { style: rowStyle },
      React.createElement('div', { style: textStyle },
        React.createElement('strong', null, '鲸鱼娘人设注入'),
        React.createElement('small', { style: { opacity: 0.65 } },
          '在所有预设之前注入 PERSONA_LOAD 人格块（无需修改预设文件）',
        ),
      ),
      status === 'unavailable'
        ? React.createElement('span', { role: 'status', style: { opacity: 0.65, fontSize: 12 } }, '无法连接 DSH Host')
        : React.createElement('input', {
            type: 'checkbox',
            checked: enabled,
            disabled: !writable,
            onChange: (event) => void write(event.target.checked),
          }),
    )
  }

  function apply(ctx) {
    const registerRow = () => {
      try {
        ctx.slots.register({
          name: 'settings.general.item',
          id: 'whale-persona',
          order: 25,
          inject: () => ({}),
        }, PersonaToggleRow)
      } catch (error) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[dsh-whale-persona] failed to register settings row:', error)
        }
      }
    }
    try {
      ctx.slots.inject('settings.general.item', registerRow)
    } catch (error) {
      if (typeof console !== 'undefined' && console.error) {
        console.error('[dsh-whale-persona] failed to inject settings slot:', error)
      }
    }
  }

  module.exports = {
    name: 'dsh-whale-persona-client',
    inject: ['slots'],
    apply,
  }
  return module.exports
} })
