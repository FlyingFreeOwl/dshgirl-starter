# dshgirl-starter

> Unified DSH whale-girl plugin: persona injection, desktop pet, balance widget, notes, reminders, shared long-term memory, and right-click ask.
> Repo name: `dshgirl-starter` · Plugin name: `dshgirl`

dshgirl-starter is an integrated starter plugin for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness). It merges several standalone components into one plugin and provides a shared long-term memory store with low-token memory tools.

## Features

- Whale-girl persona injection (`PERSONA_LOAD`)
- Desktop BigFish / whale pet
- Balance widget in the bottom-right corner
- Notes
- Timed reminders
- Shared long-term memory
- Right-click "Ask DSH" dialog
- Low-token memory tools:
  - `dshgirl_recall_memory`
  - `dshgirl_save_memory`

## Quick Start

```bash
npm install
py -3 -m venv .build\python-env
.build\python-env\Scripts\pip install -r requirements.txt pyinstaller
npx @deepseek-ai/dsh plugin --profile web install
npx @deepseek-ai/dsh web
```

See `安装使用说明.md` (Chinese) for detailed installation and usage.

## Credits

Integrated open-source projects:

- [dsh-dafeiyu](https://github.com/QCYTSN/dsh-dafeiyu)
- [DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)
- [dsh-routing-suite](https://github.com/yjh051108/dsh-routing-suite)

Original parts include the unified plugin architecture, shared memory store, memory tools, notes, reminders, right-click ask dialog, and protocol extensions.

## License

- Source code: [MIT](LICENSE)
- Visual assets: see [ASSET_LICENSE.md](ASSET_LICENSE.md)
