# OpenDive

[![CI](https://github.com/tanveerhashmi947-cmyk/opendive/actions/workflows/ci.yml/badge.svg)](https://github.com/tanveerhashmi947-cmyk/opendive/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**OpenDive** is an MIT-licensed, model-agnostic (**BYOK**), zero-runtime-dependency open-source alternative to OpenAI Skydive. It lets you control and receive on-screen visual guidance on **Android** and **Desktop** (Linux, macOS, Windows roadmap) through pluggable AI vision providers and OS device drivers—protected by a deterministic human-in-the-loop safety gate and an instant `SIGINT` kill-switch.

## Architecture

```mermaid
flowchart LR
    CLI["CLI / Host App (src/cli.ts)"] --> Agent["Core Agent Loop (src/core/agent.ts)"]
    Agent -->|"1. captureScreen()"| Driver["DeviceDriver Plugin (src/drivers/*)"]
    Driver -->|"ScreenFrame (PNG)"| Agent
    Agent -->|"2. decideNextAction()"| Provider["ModelProvider Plugin (src/providers/*)"]
    Provider -->|"Strict JSON AgentAction"| Agent
    Agent -->|"3. evaluateActionSafety()"| Safety["Safety Gate (src/core/safety.ts)"]
    Safety -->|"Low Risk"| Exec["4. executeAction()"]
    Safety -->|"High Risk (Pay/Delete/Send/OTP)"| Human["Human Confirmation (y/N)"]
    Human -->|"Approved"| Exec
    Human -->|"Declined"| Block["Blocked & Stopped"]
    Exec --> Driver
```

## 1-Command Quickstart

Requires **Node.js >= 20** and a **Gemini API key** (or your own `ModelProvider`).

```bash
git clone https://github.com/tanveerhashmi947-cmyk/opendive.git && cd opendive && npm install && npm run build && GEMINI_API_KEY="your-key" node dist/src/cli.js --driver desktop --goal "Open Settings and check Wi-Fi" --dry-run
```

For Android over USB or wireless ADB (`adb connect 192.168.1.42:5555`):

```bash
GEMINI_API_KEY="your-key" node dist/src/cli.js --driver android-adb --serial 192.168.1.42:5555 --goal "Open Play Store and search for Signal"
```

## CLI Flags

| Flag | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `--driver` | `android-adb \| desktop` | `desktop` | Target device/OS driver |
| `--goal` | `string` | *(required)* | Natural-language task for the agent |
| `--serial` | `string` | *(auto)* | Android ADB device serial or wireless `host:port` |
| `--model` | `string` | `gemini-2.5-flash` | Gemini model ID for the default vision provider |
| `--max-steps` | `number` | `20` | Maximum capture-decide-execute iterations |
| `--step-delay` | `number` | `500` | Delay between steps in milliseconds |
| `--dry-run` | `boolean` | `false` | Plan and log actions without sending OS/device input |
| `-h`, `--help` | `boolean` | `false` | Show CLI usage help |
| `-v`, `--version` | `boolean` | `false` | Print version (`0.1.0`) |

## Safety Gate & Kill-Switch

- **Deterministic Safety Gate (`src/core/safety.ts`)**: Auto-pauses and requires explicit `y/N` confirmation before any action matching destructive deletions, financial/UPI/checkout flows, outbound messages/emails, or password/OTP entry. Non-mutating actions (`annotate`, `wait`, `done`) always pass.
- **Fail-Closed Default**: If `runOpenDiveAgent()` is called programmatically without a `confirmAction` handler, high-risk actions are automatically blocked.
- **Instant Kill-Switch**: Press `Ctrl+C` (`SIGINT`) at any time to fire the `AbortController`, aborting in-flight API calls and halting execution immediately.

## Add Your Own Provider or OS Driver

OpenDive's core loop (`src/core/`) never imports a specific model or OS tool. You can add a new provider or driver in **under 80 lines** without touching `src/core/`.

### Add a ModelProvider (`src/providers/my-provider.ts`)

```ts
import type { AgentAction, ModelDecisionInput, ModelProvider } from "../types.js";

export class MyCustomProvider implements ModelProvider {
  public readonly name = "my-custom-vlm";

  public async decideNextAction(input: ModelDecisionInput): Promise<AgentAction> {
    const res = await fetch("http://localhost:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: input.signal,
      body: JSON.stringify({
        model: "qwen2.5-vl",
        stream: false,
        messages: [
          {
            role: "user",
            content: `Goal: ${input.goal}. Return a single OpenDive JSON action.`,
            images: [input.frame.imageBase64],
          },
        ],
      }),
    });
    const data = (await res.json()) as { message: { content: string } };
    return JSON.parse(data.message.content) as AgentAction;
  }
}
```

### Add a DeviceDriver (`src/drivers/my-driver.ts`)

```ts
import type { AgentAction, DeviceDriver, ScreenFrame } from "../types.js";

export class MyOsDriver implements DeviceDriver {
  public readonly name = "my-os-driver";
  public readonly platform = "windows" as const;

  public async captureScreen(): Promise<ScreenFrame> {
    // Capture screenshot via your OS bridge and return PNG base64 + dimensions
    throw new Error("Implement OS screen capture");
  }

  public async executeAction(action: AgentAction): Promise<void> {
    // Dispatch click, swipe, type, key, annotate, wait, or done
    console.log("Dispatching:", action.type);
  }
}
```

## Contributing & Roadmap

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for the 5-minute offline setup and PR guidelines.
- Browse [docs/ISSUES_ROADMAP.md](docs/ISSUES_ROADMAP.md) for 10 scoped `good first issue` tickets.

## License

MIT © 2026 Azhar Hashmi
