import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type {
  AgentAction,
  DeviceDriver,
  DevicePlatform,
  ScreenFrame,
} from "../types.js";

const execFileAsync = promisify(execFile);

const XDOTOOL_KEY_MAP: Record<string, string> = {
  ENTER: "Return",
  RETURN: "Return",
  TAB: "Tab",
  ESCAPE: "Escape",
  ESC: "Escape",
  BACKSPACE: "BackSpace",
  DELETE: "Delete",
  DEL: "Delete",
  SPACE: "space",
  UP: "Up",
  DOWN: "Down",
  LEFT: "Left",
  RIGHT: "Right",
  HOME: "Home",
  END: "End",
};

function detectPlatform(): DevicePlatform {
  switch (process.platform) {
    case "linux":
      return "linux";
    case "darwin":
      return "macos";
    case "win32":
      return "windows";
    default:
      return "linux";
  }
}

function parsePngDimensions(buffer: Buffer): { width: number; height: number } {
  if (
    buffer.length < 24 ||
    buffer[0] !== 0x89 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x4e ||
    buffer[3] !== 0x47
  ) {
    throw new Error("Captured desktop screenshot is not a valid PNG image.");
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

async function commandExists(command: string): Promise<boolean> {
  try {
    await execFileAsync("which", [command]);
    return true;
  } catch {
    return false;
  }
}

function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export class DesktopBridgeDriver implements DeviceDriver {
  public readonly name = "desktop-bridge";
  public readonly platform: DevicePlatform;
  private hasMacCliclick = false;

  public constructor() {
    this.platform = detectPlatform();
  }

  public async init(): Promise<void> {
    if (this.platform === "linux") {
      const [hasScrot, hasXdotool] = await Promise.all([
        commandExists("scrot"),
        commandExists("xdotool"),
      ]);
      const missing: string[] = [];
      if (!hasScrot) missing.push("scrot");
      if (!hasXdotool) missing.push("xdotool");
      if (missing.length > 0) {
        throw new Error(
          `Missing required Linux desktop tool(s): ${missing.join(", ")}. Install them with e.g. "sudo apt install ${missing.join(" ")}".`,
        );
      }
      return;
    }

    if (this.platform === "macos") {
      const hasScreencapture = await commandExists("screencapture");
      if (!hasScreencapture) {
        throw new Error(
          'macOS "screencapture" utility was not found on PATH.',
        );
      }
      this.hasMacCliclick = await commandExists("cliclick");
      return;
    }

    if (this.platform === "windows") {
      throw new Error(
        "Windows native desktop driver is not bundled in v0.1.0 yet. See docs/ISSUES_ROADMAP.md (#4 Windows native driver) or use --driver android-adb.",
      );
    }

    throw new Error(
      `Unsupported desktop platform "${process.platform}". Supported desktop targets in v0.1.0: Linux (scrot + xdotool) and macOS (screencapture).`,
    );
  }

  public async captureScreen(): Promise<ScreenFrame> {
    const tempFile = join(tmpdir(), `opendive-frame-${randomUUID()}.png`);

    try {
      if (this.platform === "linux") {
        await execFileAsync("scrot", ["-o", tempFile]);
      } else if (this.platform === "macos") {
        await execFileAsync("screencapture", ["-x", tempFile]);
      } else {
        throw new Error(
          `Screen capture is not implemented for platform "${this.platform}".`,
        );
      }

      const buffer = await readFile(tempFile);
      const { width, height } = parsePngDimensions(buffer);

      return {
        imageBase64: buffer.toString("base64"),
        mimeType: "image/png",
        width,
        height,
        timestampMs: Date.now(),
      };
    } finally {
      await rm(tempFile, { force: true }).catch(() => undefined);
    }
  }

  public async executeAction(action: AgentAction): Promise<void> {
    if (action.type === "done") {
      return;
    }

    if (action.type === "wait") {
      await new Promise<void>((resolve) =>
        setTimeout(resolve, Math.max(0, action.durationMs)),
      );
      return;
    }

    if (action.type === "annotate") {
      console.log(
        `[ANNOTATE][${this.platform}] (${Math.round(action.x)}, ${Math.round(action.y)}) "${action.label}" — ${action.reason}`,
      );
      return;
    }

    if (this.platform === "linux") {
      await this.executeLinuxAction(action);
      return;
    }

    if (this.platform === "macos") {
      await this.executeMacAction(action);
      return;
    }

    throw new Error(
      `Desktop input execution is not supported on platform "${this.platform}".`,
    );
  }

  private async executeLinuxAction(
    action: Exclude<AgentAction, { type: "done" | "wait" | "annotate" }>,
  ): Promise<void> {
    switch (action.type) {
      case "click": {
        const buttonCode =
          action.button === "right" ? "3" : action.button === "middle" ? "2" : "1";
        await execFileAsync("xdotool", [
          "mousemove",
          "--sync",
          String(Math.round(action.x)),
          String(Math.round(action.y)),
          "click",
          buttonCode,
        ]);
        return;
      }

      case "swipe":
        await execFileAsync("xdotool", [
          "mousemove",
          "--sync",
          String(Math.round(action.x1)),
          String(Math.round(action.y1)),
          "mousedown",
          "1",
          "mousemove",
          "--sync",
          String(Math.round(action.x2)),
          String(Math.round(action.y2)),
          "mouseup",
          "1",
        ]);
        return;

      case "type":
        await execFileAsync("xdotool", [
          "type",
          "--clearmodifiers",
          "--delay",
          "12",
          "--",
          action.text,
        ]);
        if (action.submit) {
          await execFileAsync("xdotool", ["key", "Return"]);
        }
        return;

      case "key": {
        const mapped = XDOTOOL_KEY_MAP[action.key.trim().toUpperCase()] ?? action.key;
        await execFileAsync("xdotool", ["key", mapped]);
        return;
      }
    }
  }

  private async executeMacAction(
    action: Exclude<AgentAction, { type: "done" | "wait" | "annotate" }>,
  ): Promise<void> {
    switch (action.type) {
      case "click": {
        if (!this.hasMacCliclick) {
          throw new Error(
            'macOS pointer actions require "cliclick" (install with "brew install cliclick") or use --dry-run / annotate guidance mode.',
          );
        }
        const verb = action.button === "right" ? "rc" : "c";
        await execFileAsync("cliclick", [
          `${verb}:${Math.round(action.x)},${Math.round(action.y)}`,
        ]);
        return;
      }

      case "swipe": {
        if (!this.hasMacCliclick) {
          throw new Error(
            'macOS drag/swipe actions require "cliclick" (install with "brew install cliclick").',
          );
        }
        await execFileAsync("cliclick", [
          `dd:${Math.round(action.x1)},${Math.round(action.y1)}`,
          `du:${Math.round(action.x2)},${Math.round(action.y2)}`,
        ]);
        return;
      }

      case "type": {
        const escaped = escapeAppleScriptString(action.text);
        const script = action.submit
          ? `tell application "System Events" to keystroke "${escaped}" & return`
          : `tell application "System Events" to keystroke "${escaped}"`;
        await execFileAsync("osascript", ["-e", script]);
        return;
      }

      case "key": {
        const upper = action.key.trim().toUpperCase();
        const keyCode =
          upper === "ENTER" || upper === "RETURN"
            ? 36
            : upper === "TAB"
              ? 48
              : upper === "ESCAPE" || upper === "ESC"
                ? 53
                : upper === "BACKSPACE" || upper === "DEL"
                  ? 51
                  : null;
        if (keyCode !== null) {
          await execFileAsync("osascript", [
            "-e",
            `tell application "System Events" to key code ${keyCode}`,
          ]);
          return;
        }
        const escaped = escapeAppleScriptString(action.key);
        await execFileAsync("osascript", [
          "-e",
          `tell application "System Events" to keystroke "${escaped}"`,
        ]);
        return;
      }
    }
  }
}
