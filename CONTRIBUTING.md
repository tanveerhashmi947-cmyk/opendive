# Contributing to OpenDive

Thank you for helping build an open, model-agnostic, safety-first screen-control agent!

## 5-Minute Offline Local Setup

You do **not** need an API key, an Android phone, or a GUI display to develop and run the full test suite.

```bash
git clone https://github.com/tanveerhashmi947-cmyk/opendive.git
cd opendive
npm install
npm run lint
npm test
```

All unit tests in `tests/` run 100% offline using mock `DeviceDriver` and mock `ModelProvider` implementations via Node's built-in `node:test` runner.

## Engineering Guardrails

- **Zero runtime npm dependencies**: Use Node >= 20 built-in modules (`node:fs/promises`, `node:child_process`, `node:util`, `node:readline/promises`, `node:test`, `node:assert/strict`, native `fetch`).
- **Strict TypeScript**: Code must pass `npm run lint` (`tsc --noEmit`) with `"strict": true` and ESM `.js` relative imports (`NodeNext`).
- **Plugin isolation**: New AI providers belong in `src/providers/` implementing `ModelProvider`; new OS/device targets belong in `src/drivers/` implementing `DeviceDriver`. Avoid modifying `src/core/` unless fixing a core bug or extending the shared contract.
- **No hardcoded secrets**: Always read API keys from environment variables or constructor options.

## Branch Naming Rules

Create a focused branch from `main` using one of these prefixes:

- `feat/<short-topic>` — new provider, driver, or capability (e.g. `feat/ollama-vision-provider`)
- `fix/<short-topic>` — bug fix or safety-gate correction (e.g. `fix/adb-text-escaping`)
- `docs/<short-topic>` — documentation or roadmap updates
- `test/<short-topic>` — new or expanded unit tests
- `chore/<short-topic>` — CI, build, or tooling maintenance

## Conventional Commits

Follow [Conventional Commits](https://www.conventionalcommits.org/):

- `feat: add local Ollama VLM provider`
- `fix: escape parentheses in Android ADB text input`
- `test: add multilingual safety gate coverage`
- `docs: document wireless ADB pairing steps`

## Pull Request Checklist

- [ ] `npm run lint` passes with zero errors.
- [ ] `npm test` passes with zero failures.
- [ ] Zero new runtime dependencies added to `package.json`.
- [ ] Zero `TODO` stubs, placeholder logic, or hardcoded credentials.
- [ ] New providers/drivers include offline unit tests using mocks.
- [ ] Safety-sensitive behavior is documented and preserves the human-in-the-loop gate.
