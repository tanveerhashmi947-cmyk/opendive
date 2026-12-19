import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runOpenDiveAgent } from "../src/core/agent.js";
import { evaluateActionSafety } from "../src/core/safety.js";
import type {
  ActionStepRecord,
  AgentAction,
  DeviceDriver,
  ModelDecisionInput,
  ModelProvider,
  ScreenFrame,
} from "../src/types.js";

const MOCK_FRAME: ScreenFrame = {
  imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  mimeType: "image/png",
  width: 1080,
  height: 2400,
  timestampMs: 1_700_000_000_000,
};

class MockDeviceDriver implements DeviceDriver {
  public readonly name = "mock-driver";
  public readonly platform = "mock" as const;
  public readonly executedActions: AgentAction[] = [];
  public initCalled = false;
  public disposeCalled = false;

  public async init(): Promise<void> {
    this.initCalled = true;
  }

  public async captureScreen(): Promise<ScreenFrame> {
    return { ...MOCK_FRAME, timestampMs: Date.now() };
  }

  public async executeAction(action: AgentAction): Promise<void> {
    this.executedActions.push(action);
  }

  public async dispose(): Promise<void> {
    this.disposeCalled = true;
  }
}

class SequenceModelProvider implements ModelProvider {
  public readonly name = "mock-sequence-provider";
  private readonly actions: AgentAction[];
  private index = 0;
  private readonly onDecide?: (
    stepIndex: number,
    input: ModelDecisionInput,
  ) => void | Promise<void>;

  public constructor(
    actions: AgentAction[],
    onDecide?: (
      stepIndex: number,
      input: ModelDecisionInput,
    ) => void | Promise<void>,
  ) {
    this.actions = actions;
    this.onDecide = onDecide;
  }

  public async decideNextAction(
    input: ModelDecisionInput,
  ): Promise<AgentAction> {
    const currentIndex = this.index;
    await this.onDecide?.(currentIndex, input);
    const next = this.actions[this.index];
    this.index += 1;
    if (!next) {
      return {
        type: "done",
        summary: "Default completion",
        reason: "No more mocked actions",
      };
    }
    return next;
  }
}

describe("evaluateActionSafety", () => {
  it("always allows done, wait, and annotate actions", () => {
    const safeActions: AgentAction[] = [
      { type: "done", summary: "Deleted temporary cache", reason: "Delete task finished" },
      { type: "wait", durationMs: 500, reason: "Waiting for payment screen to load" },
      { type: "annotate", x: 100, y: 200, label: "Pay via UPI", reason: "Highlight UPI checkout button" },
    ];

    for (const action of safeActions) {
      const decision = evaluateActionSafety(action);
      assert.equal(decision.requiresConfirmation, false);
      assert.equal(decision.riskLevel, "low");
      assert.deepEqual(decision.matchedRules, []);
    }
  });

  it("flags destructive, financial, messaging, and credential actions", () => {
    const deleteDecision = evaluateActionSafety({
      type: "click",
      x: 540,
      y: 1200,
      reason: "Click Delete Account button",
    });
    assert.equal(deleteDecision.requiresConfirmation, true);
    assert.equal(deleteDecision.category, "destructive");

    const upiDecision = evaluateActionSafety({
      type: "click",
      x: 540,
      y: 1800,
      reason: "Tap Pay Now via UPI checkout",
    });
    assert.equal(upiDecision.requiresConfirmation, true);
    assert.equal(upiDecision.category, "financial");

    const msgDecision = evaluateActionSafety({
      type: "click",
      x: 900,
      y: 2100,
      reason: "Tap Send email button",
    });
    assert.equal(msgDecision.requiresConfirmation, true);
    assert.equal(msgDecision.category, "messaging");

    const otpDecision = evaluateActionSafety({
      type: "type",
      text: "482910",
      reason: "Enter 6-digit OTP verification code",
    });
    assert.equal(otpDecision.requiresConfirmation, true);
    assert.equal(otpDecision.category, "credential");
  });
});

describe("runOpenDiveAgent", () => {
  it("completes a safe multi-step workflow end-to-end", async () => {
    const driver = new MockDeviceDriver();
    const provider = new SequenceModelProvider([
      {
        type: "annotate",
        x: 540,
        y: 300,
        label: "Search bar",
        reason: "Guide user to the search bar",
      },
      {
        type: "click",
        x: 540,
        y: 300,
        reason: "Tap the Settings search bar",
      },
      {
        type: "type",
        text: "Wi-Fi",
        submit: true,
        reason: "Search for Wi-Fi settings",
      },
      {
        type: "done",
        summary: "Opened Wi-Fi settings successfully.",
        reason: "Wi-Fi settings screen is visible",
      },
    ]);

    const telemetry: ActionStepRecord[] = [];
    const result = await runOpenDiveAgent({
      goal: "Open Wi-Fi settings",
      driver,
      provider,
      maxSteps: 10,
      stepDelayMs: 0,
      onStep: (record) => {
        telemetry.push(record);
      },
    });

    assert.equal(result.status, "completed");
    assert.equal(result.summary, "Opened Wi-Fi settings successfully.");
    assert.equal(driver.initCalled, true);
    assert.equal(driver.disposeCalled, true);
    assert.equal(driver.executedActions.length, 3);
    assert.equal(telemetry.length, 4);
    assert.equal(telemetry[3]?.status, "completed");
  });

  it("blocks high-risk actions when human confirmation is declined", async () => {
    const driver = new MockDeviceDriver();
    const provider = new SequenceModelProvider([
      {
        type: "click",
        x: 400,
        y: 900,
        reason: "Open cart summary",
      },
      {
        type: "click",
        x: 540,
        y: 2100,
        reason: "Tap Pay Now via UPI to complete checkout",
      },
      {
        type: "done",
        summary: "Should never reach completion",
        reason: "Unreachable",
      },
    ]);

    let confirmationPrompts = 0;
    const result = await runOpenDiveAgent({
      goal: "Inspect cart without paying",
      driver,
      provider,
      maxSteps: 10,
      stepDelayMs: 0,
      confirmAction: async (_action, safety) => {
        confirmationPrompts += 1;
        assert.equal(safety.requiresConfirmation, true);
        assert.equal(safety.category, "financial");
        return false;
      },
    });

    assert.equal(confirmationPrompts, 1);
    assert.equal(result.status, "blocked");
    assert.equal(driver.executedActions.length, 1);
    assert.equal(driver.executedActions[0]?.reason, "Open cart summary");
    assert.equal(result.steps.length, 2);
    assert.equal(result.steps[1]?.status, "blocked");
    assert.equal(result.steps[1]?.confirmedByHuman, false);
  });

  it("aborts immediately when the kill-switch AbortController fires", async () => {
    const controller = new AbortController();
    const driver = new MockDeviceDriver();
    const provider = new SequenceModelProvider(
      [
        {
          type: "click",
          x: 200,
          y: 400,
          reason: "Open app drawer",
        },
        {
          type: "click",
          x: 600,
          y: 800,
          reason: "Open browser icon",
        },
        {
          type: "done",
          summary: "Should not finish after abort",
          reason: "Unreachable",
        },
      ],
      (stepIndex) => {
        if (stepIndex === 1) {
          controller.abort();
        }
      },
    );

    const result = await runOpenDiveAgent({
      goal: "Open browser",
      driver,
      provider,
      maxSteps: 10,
      stepDelayMs: 0,
      signal: controller.signal,
    });

    assert.equal(result.status, "aborted");
    assert.equal(driver.executedActions.length, 1);
    assert.equal(driver.disposeCalled, true);
    assert.equal(result.steps.at(-1)?.status, "aborted");
  });
});
