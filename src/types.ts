export type DevicePlatform = "android" | "linux" | "macos" | "windows" | "mock";

export interface ScreenFrame {
  /** Base64-encoded screenshot payload (without data URI prefix). */
  imageBase64: string;
  mimeType: "image/png" | "image/jpeg";
  width: number;
  height: number;
  timestampMs: number;
  metadata?: Record<string, string>;
}

export interface ClickAction {
  type: "click";
  x: number;
  y: number;
  button?: "left" | "right" | "middle";
  reason: string;
}

export interface SwipeAction {
  type: "swipe";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  durationMs?: number;
  reason: string;
}

export interface TypeAction {
  type: "type";
  text: string;
  submit?: boolean;
  reason: string;
}

export interface KeyAction {
  type: "key";
  key: string;
  reason: string;
}

export interface AnnotateAction {
  type: "annotate";
  x: number;
  y: number;
  label: string;
  color?: string;
  reason: string;
}

export interface WaitAction {
  type: "wait";
  durationMs: number;
  reason: string;
}

export interface DoneAction {
  type: "done";
  summary: string;
  reason: string;
}

export type AgentAction =
  | ClickAction
  | SwipeAction
  | TypeAction
  | KeyAction
  | AnnotateAction
  | WaitAction
  | DoneAction;

export type SafetyCategory =
  | "destructive"
  | "financial"
  | "messaging"
  | "credential";

export interface SafetyDecision {
  requiresConfirmation: boolean;
  riskLevel: "low" | "high";
  category?: SafetyCategory;
  reason: string;
  matchedRules: string[];
}

export type ConfirmationHandler = (
  action: AgentAction,
  safety: SafetyDecision,
) => Promise<boolean>;

export type StepStatus =
  | "executed"
  | "dry_run"
  | "blocked"
  | "aborted"
  | "completed";

export interface ActionStepRecord {
  step: number;
  timestampMs: number;
  action: AgentAction;
  safety: SafetyDecision;
  status: StepStatus;
  confirmedByHuman?: boolean;
}

export interface ModelDecisionInput {
  goal: string;
  frame: ScreenFrame;
  history: readonly ActionStepRecord[];
  driverPlatform: DevicePlatform;
  signal?: AbortSignal;
}

export interface ModelProvider {
  readonly name: string;
  decideNextAction(input: ModelDecisionInput): Promise<AgentAction>;
}

export interface DeviceDriver {
  readonly name: string;
  readonly platform: DevicePlatform;
  init?(): Promise<void>;
  captureScreen(): Promise<ScreenFrame>;
  executeAction(action: AgentAction): Promise<void>;
  dispose?(): Promise<void>;
}

export interface OpenDiveAgentOptions {
  goal: string;
  driver: DeviceDriver;
  provider: ModelProvider;
  maxSteps?: number;
  dryRun?: boolean;
  stepDelayMs?: number;
  signal?: AbortSignal;
  confirmAction?: ConfirmationHandler;
  onStep?: (record: ActionStepRecord) => void | Promise<void>;
}

export type AgentRunStatus =
  | "completed"
  | "blocked"
  | "aborted"
  | "max_steps_reached";

export interface AgentRunResult {
  status: AgentRunStatus;
  summary: string;
  steps: ActionStepRecord[];
}
