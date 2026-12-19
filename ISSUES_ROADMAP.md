# OpenDive Issues Roadmap (`good first issue`)

Below are 10 scoped, non-trivial starter tickets designed for external contributors. Each ticket can be implemented cleanly using OpenDive's plugin interfaces (`ModelProvider`, `DeviceDriver`) or modular core hooks.

---

### 1. Claude Computer Use Provider (`src/providers/claude-vision.ts`)
- **Labels**: `good first issue`, `provider`, `help wanted`
- **Scope**: Implement `ModelProvider` using native `fetch()` against the Anthropic Messages API (`ANTHROPIC_API_KEY`, default `claude-sonnet-4-20250514`).
- **Acceptance Criteria**:
  - Sends base64 PNG `image` content block and enforces strict JSON `AgentAction` output.
  - Passes `AbortSignal` to `fetch()`.
  - Includes offline unit tests mocking `globalThis.fetch` and wires `--provider claude` in `src/cli.ts`.

### 2. Local Ollama VLM Provider (`src/providers/ollama-vision.ts`)
- **Labels**: `good first issue`, `provider`, `local-ai`
- **Scope**: Implement a 100% offline/local `ModelProvider` calling Ollama's `/api/chat` endpoint (`OLLAMA_HOST`, default `http://127.0.0.1:11434`, e.g. `qwen2.5vl` or `llama3.2-vision`) with `format: "json"`.
- **Acceptance Criteria**:
  - Works with zero external API keys.
  - Validates JSON output into `AgentAction` and supports `AbortSignal`.
  - Includes offline unit tests.

### 3. OpenAI Realtime / Vision Provider (`src/providers/openai-realtime.ts`)
- **Labels**: `good first issue`, `provider`
- **Scope**: Implement `ModelProvider` using native `fetch()` against OpenAI's Responses / Chat Completions Vision API (`OPENAI_API_KEY`) with structured JSON outputs (`response_format: { type: "json_object" }`), plus an optional WebSocket hook for low-latency Realtime API sessions.
- **Acceptance Criteria**:
  - Strict JSON validation into `AgentAction`.
  - Respects `AbortSignal` and includes offline unit tests.

### 4. Windows Native Desktop Driver (`src/drivers/windows-native.ts`)
- **Labels**: `good first issue`, `driver`, `windows`
- **Scope**: Implement `DeviceDriver` (`platform: "windows"`) using zero runtime npm dependencies via PowerShell (`System.Drawing.Bitmap` / `CopyFromScreen` for capture, `user32.dll` `SetCursorPos`/`mouse_event` and `SendKeys` for input).
- **Acceptance Criteria**:
  - Captures PNG screenshots with accurate DPI-aware dimensions.
  - Executes `click`, `swipe`, `type`, and `key` cleanly with descriptive errors on permission issues.
  - Integrates into `DesktopBridgeDriver` or `--driver windows`.

### 5. macOS `cliclick` Driver Enhancement (`src/drivers/macos-cliclick.ts`)
- **Labels**: `good first issue`, `driver`, `macos`
- **Scope**: Build a dedicated macOS driver combining `screencapture`, `cliclick` (with Retina display coordinate scaling via `system_profiler SPDisplaysDataType`), and AppleScript fallback for keyboard input.
- **Acceptance Criteria**:
  - Automatically converts physical screenshot pixels to logical macOS points on Retina displays.
  - Detects missing Accessibility/Screen Recording permissions and prints actionable macOS System Settings instructions.

### 6. Standalone Kotlin Android APK (`AccessibilityService` + `MediaProjection`)
- **Labels**: `good first issue`, `android`, `kotlin`
- **Scope**: Create an optional `android-app/` Kotlin module that captures frames via `MediaProjection` and dispatches gestures via `AccessibilityService.dispatchGesture()`, exposing a local loopback HTTP/WebSocket bridge so users don't need a laptop or ADB cable.
- **Acceptance Criteria**:
  - Includes persistent foreground notification with a hardware/notification kill-switch.
  - Compatible with the `DeviceDriver` contract.

### 7. Electron / Tauri Click-Through Annotation Overlay
- **Labels**: `good first issue`, `ui`, `desktop`
- **Scope**: Build a lightweight transparent, always-on-top, click-through overlay window that renders `annotate` actions (`x`, `y`, `label`, `color`) directly on the user's screen as pulsing callout rings and arrows for Skydive-style visual guidance.
- **Acceptance Criteria**:
  - Consumes `onStep` telemetry events over local IPC/WebSocket.
  - Never steals focus or blocks mouse clicks (`ignoreMouseEvents: true`).

### 8. Adaptive Frame-Diff Skipper
- **Labels**: `good first issue`, `core`, `performance`
- **Scope**: Add an optional lightweight frame-comparison utility (using pure Node `Buffer` hashing/byte-sampling) before calling `provider.decideNextAction()` so unchanged screens during page loads wait briefly instead of wasting vision API tokens.
- **Acceptance Criteria**:
  - Configurable `--skip-unchanged` flag and max consecutive skip cap.
  - Zero external npm dependencies and full unit test coverage.

### 9. Local Voice Streaming Loop (STT + TTS)
- **Labels**: `good first issue`, `voice`, `ux`
- **Scope**: Add an optional voice interaction adapter allowing users to speak goals and confirm `[SAFETY GATE]` prompts verbally (e.g., via local `whisper.cpp` / OS speech recognition and OS TTS like `say` / `espeak-ng`).
- **Acceptance Criteria**:
  - Pluggable confirmation handler implementing `ConfirmationHandler`.
  - Falls back cleanly to terminal `y/N` prompt if audio tools are unavailable.

### 10. Multilingual Safety-Gate Tests (`tests/safety-i18n.test.ts`)
- **Labels**: `good first issue`, `security`, `testing`
- **Scope**: Expand `src/core/safety.ts` and add a comprehensive test suite covering destructive, financial, messaging, and credential phrasing across Hindi/Hinglish (e.g. `"bhugtan"`, `"paise bhejo"`, `"hatao"`), Spanish, Arabic, French, and Chinese UI labels.
- **Acceptance Criteria**:
  - Zero false positives on benign navigation labels.
  - 100% pass rate on `npm test` offline.
