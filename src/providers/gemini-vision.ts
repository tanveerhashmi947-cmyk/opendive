import type {
  ActionStepRecord,
  AgentAction,
  ModelDecisionInput,
  ModelProvider,
} from "../types.js";

export interface GeminiVisionProviderOptions {
  apiKey?: string;
  model?: string;
  endpointBaseUrl?: string;
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_ENDPOINT_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

const SYSTEM_INSTRUCTION = `You are OpenDive, a precise vision-based UI guidance and control agent.
Given a screenshot, screen dimensions, platform, recent action history, and the user's goal, decide the SINGLE best next action.

Respond ONLY with a valid JSON object matching ONE of these exact action schemas:
1. {"type":"click","x":number,"y":number,"button":"left"|"right"|"middle","reason":string}
2. {"type":"swipe","x1":number,"y1":number,"x2":number,"y2":number,"durationMs":number,"reason":string}
3. {"type":"type","text":string,"submit":boolean,"reason":string}
4. {"type":"key","key":string,"reason":string}
5. {"type":"annotate","x":number,"y":number,"label":string,"color":string,"reason":string}
6. {"type":"wait","durationMs":number,"reason":string}
7. {"type":"done","summary":string,"reason":string}

Rules:
- Coordinates (x, y) MUST be integers within [0, width] and [0, height] of the provided screenshot.
- Always explain clearly in "reason" what UI element you are targeting and why (especially if it involves deletion, payment/UPI, sending messages, or credentials).
- Use "annotate" when the user asks for visual guidance or when highlighting a target before acting.
- Return "done" as soon as the user's goal is achieved.`;

function formatHistory(history: readonly ActionStepRecord[]): string {
  if (history.length === 0) {
    return "None (first step).";
  }
  const recent = history.slice(-8);
  return recent
    .map(
      (entry) =>
        `Step ${entry.step} [${entry.status}]: ${JSON.stringify(entry.action)}`,
    )
    .join("\n");
}

function assertNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid Gemini action: "${field}" must be a finite number.`);
  }
  return Math.round(value);
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Invalid Gemini action: "${field}" must be a non-empty string.`);
  }
  return value;
}

export function parseAgentActionJson(rawText: string): AgentAction {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse Gemini JSON action: ${message}`);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Invalid Gemini action: response must be a JSON object.");
  }

  const obj = parsed as Record<string, unknown>;
  const type = obj.type;
  const reason = assertString(obj.reason, "reason");

  switch (type) {
    case "click": {
      const button =
        obj.button === "left" || obj.button === "right" || obj.button === "middle"
          ? obj.button
          : "left";
      return {
        type: "click",
        x: assertNumber(obj.x, "x"),
        y: assertNumber(obj.y, "y"),
        button,
        reason,
      };
    }
    case "swipe":
      return {
        type: "swipe",
        x1: assertNumber(obj.x1, "x1"),
        y1: assertNumber(obj.y1, "y1"),
        x2: assertNumber(obj.x2, "x2"),
        y2: assertNumber(obj.y2, "y2"),
        durationMs:
          typeof obj.durationMs === "number" && Number.isFinite(obj.durationMs)
            ? Math.max(50, Math.round(obj.durationMs))
            : 300,
        reason,
      };
    case "type":
      return {
        type: "type",
        text: assertString(obj.text, "text"),
        submit: Boolean(obj.submit),
        reason,
      };
    case "key":
      return {
        type: "key",
        key: assertString(obj.key, "key"),
        reason,
      };
    case "annotate":
      return {
        type: "annotate",
        x: assertNumber(obj.x, "x"),
        y: assertNumber(obj.y, "y"),
        label: assertString(obj.label, "label"),
        ...(typeof obj.color === "string" && obj.color.trim().length > 0
          ? { color: obj.color.trim() }
          : {}),
        reason,
      };
    case "wait":
      return {
        type: "wait",
        durationMs: Math.max(100, assertNumber(obj.durationMs, "durationMs")),
        reason,
      };
    case "done":
      return {
        type: "done",
        summary: assertString(obj.summary, "summary"),
        reason,
      };
    default:
      throw new Error(`Invalid Gemini action: unsupported action type "${String(type)}".`);
  }
}

export class GeminiVisionProvider implements ModelProvider {
  public readonly name: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpointBaseUrl: string;

  public constructor(options: GeminiVisionProviderOptions = {}) {
    const resolvedKey = options.apiKey ?? process.env.GEMINI_API_KEY;
    if (!resolvedKey || resolvedKey.trim().length === 0) {
      throw new Error(
        "Missing GEMINI_API_KEY. Set the GEMINI_API_KEY environment variable or pass apiKey to GeminiVisionProvider.",
      );
    }
    this.apiKey = resolvedKey.trim();
    this.model = options.model?.trim() || DEFAULT_GEMINI_MODEL;
    this.endpointBaseUrl = (
      options.endpointBaseUrl ?? DEFAULT_ENDPOINT_BASE
    ).replace(/\/+$/, "");
    this.name = `gemini-vision (${this.model})`;
  }

  public async decideNextAction(
    input: ModelDecisionInput,
  ): Promise<AgentAction> {
    const url = `${this.endpointBaseUrl}/${encodeURIComponent(this.model)}:generateContent`;

    const promptText = [
      `Goal: ${input.goal}`,
      `Platform: ${input.driverPlatform}`,
      `Screen dimensions: ${input.frame.width}x${input.frame.height}`,
      `Action history:\n${formatHistory(input.history)}`,
      "Return the next single JSON action.",
    ].join("\n\n");

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": this.apiKey,
      },
      signal: input.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }],
        },
        contents: [
          {
            role: "user",
            parts: [
              { text: promptText },
              {
                inlineData: {
                  mimeType: input.frame.mimeType,
                  data: input.frame.imageBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      }),
    });

    const payload = (await response.json()) as GeminiGenerateContentResponse;

    if (!response.ok) {
      const apiMessage = payload.error?.message ?? response.statusText;
      throw new Error(
        `Gemini API request failed (${response.status}): ${apiMessage}`,
      );
    }

    const candidateText = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("")
      .trim();

    if (!candidateText) {
      throw new Error("Gemini API returned an empty response payload.");
    }

    return parseAgentActionJson(candidateText);
  }
}
