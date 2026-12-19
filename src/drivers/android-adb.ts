import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AgentAction, DeviceDriver, ScreenFrame } from "../types.js";

const execFileAsync = promisify(execFile);

export interface AndroidAdbDriverOptions {
  /** Optional USB serial or wireless ADB address (e.g. "192.168.1.42:5555"). */
  serial?: string;
  /** Path to the adb binary (defaults to "adb" on PATH). */
  adbPath?: string;
}

const ANDROID_KEYEVENT_MAP: Record<string, string> = {
  ENTER: "KEYCODE_ENTER",
  RETURN: "KEYCODE_ENTER",
  BACK: "KEYCODE_BACK",
  HOME: "KEYCODE_HOME",
  TAB: "KEYCODE_TAB",
  BACKSPACE: "KEYCODE_DEL",
  DEL: "KEYCODE_DEL",
  DELETE: "KEYCODE_FORWARD_DEL",
  ESCAPE: "KEYCODE_ESCAPE",
  ESC: "KEYCODE_ESCAPE",
  SPACE: "KEYCODE_SPACE",
  UP: "KEYCODE_DPAD_UP",
  DOWN: "KEYCODE_DPAD_DOWN",
  LEFT: "KEYCODE_DPAD_LEFT",
  RIGHT: "KEYCODE_DPAD_RIGHT",
  APP_SWITCH: "KEYCODE_APP_SWITCH",
  RECENTS: "KEYCODE_APP_SWITCH",
  POWER: "KEYCODE_POWER",
  VOLUME_UP: "KEYCODE_VOLUME_UP",
  VOLUME_DOWN: "KEYCODE_VOLUME_DOWN",
};

function parsePngDimensions(buffer: Buffer): { width: number; height: number } | null {
  // PNG signature (8 bytes) + IHDR length/type (8 bytes) + width (4) + height (4)
  if (buffer.length < 24) {
    return null;
  }
  if (
    buffer[0] !== 0x89 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x4e ||
    buffer[3] !== 0x47
  ) {
    return null;
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

function escapeAdbInputText(text: string): string {
  // adb shell input text expects %s for spaces and backslash escaping for shell characters.
  return text
    .replace(/\\/g, "\\\\")
    .replace(/ /g, "%s")
    .replace(/(["'`$&|;<>()!*?#~])/g, "\\$1");
}

function resolveAndroidKeycode(key: string): string {
  const normalized = key.trim().toUpperCase();
  if (normalized.startsWith("KEYCODE_") || /^\d+$/.test(normalized)) {
    return normalized;
  }
  return ANDROID_KEYEVENT_MAP[normalized] ?? normalized;
}

export class AndroidAdbDriver implements DeviceDriver {
  public readonly name = "android-adb";
  public readonly platform = "android" as const;
  private readonly serial?: string;
  private readonly adbPath: string;
  private width = 1080;
  private height = 2400;

  public constructor(options: AndroidAdbDriverOptions = {}) {
    this.serial = options.serial?.trim() || undefined;
    this.adbPath = options.adbPath?.trim() || "adb";
  }

  private buildArgs(args: string[]): string[] {
    return this.serial ? ["-s", this.serial, ...args] : args;
  }

  private async runAdbText(args: string[]): Promise<string> {
    try {
      const { stdout } = await execFileAsync(
        this.adbPath,
        this.buildArgs(args),
        { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
      );
      return stdout.trim();
    } catch (error: unknown) {
      const err = error as NodeJS.ErrnoException & { stderr?: string };
      if (err.code === "ENOENT") {
        throw new Error(
          `ADB binary "${this.adbPath}" not found on PATH. Install Android Platform Tools and ensure "adb" is accessible.`,
        );
      }
      const stderr = err.stderr?.trim() || err.message;
      throw new Error(`ADB command failed (${args.join(" ")}): ${stderr}`);
    }
  }

  private async runAdbBuffer(args: string[]): Promise<Buffer> {
    try {
      const { stdout } = await execFileAsync(
        this.adbPath,
        this.buildArgs(args),
        { encoding: "buffer", maxBuffer: 32 * 1024 * 1024 },
      );
      return stdout;
    } catch (error: unknown) {
      const err = error as NodeJS.ErrnoException & { stderr?: Buffer | string };
      if (err.code === "ENOENT") {
        throw new Error(
          `ADB binary "${this.adbPath}" not found on PATH. Install Android Platform Tools and ensure "adb" is accessible.`,
        );
      }
      const stderrText = Buffer.isBuffer(err.stderr)
        ? err.stderr.toString("utf8").trim()
        : err.stderr?.trim() || err.message;
      throw new Error(`ADB binary command failed (${args.join(" ")}): ${stderrText}`);
    }
  }

  public async init(): Promise<void> {
    const output = await this.runAdbText(["shell", "wm", "size"]);
    const overrideMatch = output.match(/Override size:\s*(\d+)x(\d+)/i);
    const physicalMatch = output.match(/Physical size:\s*(\d+)x(\d+)/i);
    const match = overrideMatch ?? physicalMatch;

    if (!match || !match[1] || !match[2]) {
      throw new Error(
        `Unable to parse Android display resolution from "adb shell wm size": ${output}`,
      );
    }

    this.width = Number.parseInt(match[1], 10);
    this.height = Number.parseInt(match[2], 10);
  }

  public async captureScreen(): Promise<ScreenFrame> {
    const pngBuffer = await this.runAdbBuffer(["exec-out", "screencap", "-p"]);
    if (pngBuffer.length === 0) {
      throw new Error("ADB screencap returned an empty PNG buffer.");
    }

    const dims = parsePngDimensions(pngBuffer);
    if (dims) {
      this.width = dims.width;
      this.height = dims.height;
    }

    return {
      imageBase64: pngBuffer.toString("base64"),
      mimeType: "image/png",
      width: this.width,
      height: this.height,
      timestampMs: Date.now(),
      ...(this.serial ? { metadata: { serial: this.serial } } : {}),
    };
  }

  public async executeAction(action: AgentAction): Promise<void> {
    switch (action.type) {
      case "click":
        await this.runAdbText([
          "shell",
          "input",
          "tap",
          String(Math.round(action.x)),
          String(Math.round(action.y)),
        ]);
        return;

      case "swipe":
        await this.runAdbText([
          "shell",
          "input",
          "swipe",
          String(Math.round(action.x1)),
          String(Math.round(action.y1)),
          String(Math.round(action.x2)),
          String(Math.round(action.y2)),
          String(Math.max(50, Math.round(action.durationMs ?? 300))),
        ]);
        return;

      case "type": {
        const escaped = escapeAdbInputText(action.text);
        await this.runAdbText(["shell", "input", "text", escaped]);
        if (action.submit) {
          await this.runAdbText(["shell", "input", "keyevent", "KEYCODE_ENTER"]);
        }
        return;
      }

      case "key":
        await this.runAdbText([
          "shell",
          "input",
          "keyevent",
          resolveAndroidKeycode(action.key),
        ]);
        return;

      case "annotate":
        console.log(
          `[ANNOTATE][android] (${Math.round(action.x)}, ${Math.round(action.y)}) "${action.label}" — ${action.reason}`,
        );
        return;

      case "wait":
        await new Promise<void>((resolve) =>
          setTimeout(resolve, Math.max(0, action.durationMs)),
        );
        return;

      case "done":
        return;
    }
  }
}
