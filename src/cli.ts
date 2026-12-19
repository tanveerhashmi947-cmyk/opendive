#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { runOpenDiveAgent } from "./core/agent.js";
import { AndroidAdbDriver } from "./drivers/android-adb.js";
import { DesktopBridgeDriver } from "./drivers/desktop-bridge.js";
import { GeminiVisionProvider } from "./providers/gemini-vision.js";
import type {
  ActionStepRecord,
  AgentAction,
  DeviceDriver,
  SafetyDecision,
} from "./types.js";

const VERSION = "0.1.0";

const HELP_TEXT = `OpenDive v${VERSION} — Open-source BYOK Android & Desktop screen-control agent

Usage:
  opendive --driver <android-adb|desktop> --goal "<task>" [options]

Options:
  --driver <name>       Target driver: "android-adb" or "desktop" (default: "desktop")
  --goal "<task>"       Natural-language goal for the agent to execute (required)
  --serial <adb-id>     Android ADB serial or host:port for wireless ADB
  --model <name>        Gemini model ID (default: "gemini-2.5-flash")
  --max-steps <n>       Maximum capture-decide-execute iterations (default: 20)
  --step-delay <ms>     Delay between steps in milliseconds (default: 500)
  --dry-run             Plan and log actions without executing OS/device input
  -h, --help            Show this help message
  -v, --version         Show version number

Environment:
  GEMINI_API_KEY        Required API key for the default Gemini Vision provider
`;

function createDriver(driverName: string, serial?: string): DeviceDriver {
  switch (driverName) {
    case "android-adb":
      return new AndroidAdbDriver({ serial });
    case "desktop":
      return new DesktopBridgeDriver();
    default:
      throw new Error(
        `Unknown driver "${driverName}". Supported drivers: "android-adb", "desktop".`,
      );
  }
}

function printStepTelemetry(record: ActionStepRecord): void {
  const prefix = `[step ${record.step}][${record.status.toUpperCase()}]`;
  const { action } = record;
  console.log(`${prefix} ${action.type} — ${action.reason}`);
}

async function promptSafetyConfirmation(
  action: AgentAction,
  safety: SafetyDecision,
  signal: AbortSignal,
): Promise<boolean> {
  if (signal.aborted) {
    return false;
  }

  console.log("");
  console.log("============================================================");
  console.log(`[SAFETY GATE] High-risk action detected (${safety.category ?? "review"})`);
  console.log(`Reason:  ${safety.reason}`);
  console.log(`Rules:   ${safety.matchedRules.join(", ")}`);
  console.log(`Action:  ${JSON.stringify(action)}`);
  console.log("============================================================");

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question(
      "[SAFETY GATE] Approve this action? (y/N): ",
      { signal },
    );
    const normalized = answer.trim().toLowerCase();
    return normalized === "y" || normalized === "yes";
  } catch {
    return false;
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      driver: { type: "string", default: "desktop" },
      goal: { type: "string" },
      serial: { type: "string" },
      model: { type: "string" },
      "max-steps": { type: "string", default: "20" },
      "step-delay": { type: "string", default: "500" },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  if (values.help) {
    console.log(HELP_TEXT);
    return;
  }

  if (values.version) {
    console.log(VERSION);
    return;
  }

  if (!values.goal || values.goal.trim().length === 0) {
    console.error("Error: --goal is required.\n");
    console.error(HELP_TEXT);
    process.exitCode = 1;
    return;
  }

  const maxSteps = Number.parseInt(values["max-steps"], 10);
  if (!Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new Error(`Invalid --max-steps value: "${values["max-steps"]}".`);
  }

  const stepDelayMs = Number.parseInt(values["step-delay"], 10);
  if (!Number.isInteger(stepDelayMs) || stepDelayMs < 0) {
    throw new Error(`Invalid --step-delay value: "${values["step-delay"]}".`);
  }

  const driver = createDriver(values.driver, values.serial);
  const provider = new GeminiVisionProvider({ model: values.model });

  const abortController = new AbortController();
  const onSigint = (): void => {
    if (!abortController.signal.aborted) {
      console.error("\n[KILL-SWITCH] SIGINT received — aborting immediately...");
      abortController.abort();
    }
  };
  process.on("SIGINT", onSigint);

  try {
    console.log(
      `OpenDive v${VERSION} | driver=${driver.name} | provider=${provider.name} | maxSteps=${maxSteps} | dryRun=${values["dry-run"]}`,
    );
    console.log(`Goal: ${values.goal}`);
    console.log("Press Ctrl+C at any time to trigger the instant kill-switch.\n");

    const result = await runOpenDiveAgent({
      goal: values.goal,
      driver,
      provider,
      maxSteps,
      dryRun: values["dry-run"],
      stepDelayMs,
      signal: abortController.signal,
      onStep: printStepTelemetry,
      confirmAction: (action, safety) =>
        promptSafetyConfirmation(action, safety, abortController.signal),
    });

    console.log(`\n[RESULT] status=${result.status} | steps=${result.steps.length}`);
    console.log(`Summary: ${result.summary}`);

    if (result.status === "blocked" || result.status === "aborted") {
      process.exitCode = 2;
    }
  } finally {
    process.off("SIGINT", onSigint);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[ERROR] ${message}`);
  process.exitCode = 1;
});
