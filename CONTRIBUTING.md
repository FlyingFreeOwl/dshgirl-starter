# Contributing

Thanks for your interest in dshgirl!

## Development

```bash
npm install
py -3 -m venv .build\python-env
.build\python-env\Scripts\pip install -r requirements.txt pyinstaller
```

## Helper

If you change `runtime/helper.py`, rebuild the helper before testing the desktop pet:

```bash
powershell -ExecutionPolicy Bypass -File scripts\build-helper.ps1
```

## Pull Requests

- Keep changes focused.
- Update `CHANGELOG.md` for user-visible changes.
- Do not commit:
  - `node_modules/`
  - `.build/`
  - `runtime/bin/` (built helper binaries)
  - local DSH runtime data
