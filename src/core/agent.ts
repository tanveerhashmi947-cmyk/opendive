import type {
  ActionStepRecord,
  AgentRunResult,
  OpenDiveAgentOptions,
} from "../types.js";
import { evaluateActionSafety } from "./safety.js";

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.message === "Aborted")
  );
}

/**
 * Executes the OpenDive capture -> decide -> safety-check -> execute loop.
 */
export async function runOpenDiveAgent(
  options: OpenDiveAgentOptions,
): Promise<AgentRunResult> {
  const {
    goal,
    driver,
    provider,
    maxSteps = 20,
    dryRun = false,
    stepDelayMs = 500,
    signal,
    confirmAction,
    onStep,
  } = options;

  if (!goal.trim()) {
    throw new Error("OpenDive agent requires a non-empty goal.");
  }
  if (!Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new Error("maxSteps must be a positive integer.");
  }

  const steps: ActionStepRecord[] = [];
  let initialized = false;

  try {
    if (signal?.aborted) {
      return {
        status: "aborted",
        summary: "Run aborted by kill-switch before starting.",
        steps,
      };
    }

    if (driver.init) {
      await driver.init();
      initialized = true;
    }

    for (let step = 1; step <= maxSteps; step += 1) {
      if (signal?.aborted) {
        return {
          status: "aborted",
          summary: `Run aborted by kill-switch before step ${step}.`,
          steps,
        };
      }

      const frame = await driver.captureScreen();

      if (signal?.aborted) {
        return {
          status: "aborted",
          summary: `Run aborted by kill-switch after capture on step ${step}.`,
          steps,
        };
      }

      const action = await provider.decideNextAction({
        goal,
        frame,
        history: steps,
        driverPlatform: driver.platform,
        signal,
      });

      if (signal?.aborted) {
        const record: ActionStepRecord = {
          step,
          timestampMs: Date.now(),
          action,
          safety: evaluateActionSafety(action),
          status: "aborted",
        };
        steps.push(record);
        await onStep?.(record);
        return {
          status: "aborted",
          summary: `Run aborted by kill-switch before executing step ${step}.`,
          steps,
        };
      }

      const safety = evaluateActionSafety(action);

      if (action.type === "done") {
        const record: ActionStepRecord = {
          step,
          timestampMs: Date.now(),
          action,
          safety,
          status: "completed",
        };
        steps.push(record);
        await onStep?.(record);
        return {
          status: "completed",
          summary: action.summary,
          steps,
        };
      }

      if (dryRun) {
        const record: ActionStepRecord = {
          step,
          timestampMs: Date.now(),
          action,
          safety,
          status: "dry_run",
        };
        steps.push(record);
        await onStep?.(record);
      } else {
        let confirmedByHuman: boolean | undefined;

        if (safety.requiresConfirmation) {
          confirmedByHuman = confirmAction
            ? await confirmAction(action, safety)
            : false;

          if (signal?.aborted) {
            const record: ActionStepRecord = {
              step,
              timestampMs: Date.now(),
              action,
              safety,
              status: "aborted",
              confirmedByHuman,
            };
            steps.push(record);
            await onStep?.(record);
            return {
              status: "aborted",
              summary: `Run aborted during safety confirmation on step ${step}.`,
              steps,
            };
          }

          if (!confirmedByHuman) {
            const record: ActionStepRecord = {
              step,
              timestampMs: Date.now(),
              action,
              safety,
              status: "blocked",
              confirmedByHuman: false,
            };
            steps.push(record);
            await onStep?.(record);
            return {
              status: "blocked",
              summary: `Blocked high-risk action (${safety.category ?? "unknown"}) at step ${step}: ${safety.reason}`,
              steps,
            };
          }
        }

        await driver.executeAction(action);

        const record: ActionStepRecord = {
          step,
          timestampMs: Date.now(),
          action,
          safety,
          status: "executed",
          ...(confirmedByHuman !== undefined ? { confirmedByHuman } : {}),
        };
        steps.push(record);
        await onStep?.(record);
      }

      if (step < maxSteps && stepDelayMs > 0) {
        await sleepWithAbort(stepDelayMs, signal);
      }
    }

    return {
      status: "max_steps_reached",
      summary: `Reached maximum step limit (${maxSteps}) without completion.`,
      steps,
    };
  } catch (error: unknown) {
    if (isAbortError(error, signal)) {
      return {
        status: "aborted",
        summary: "Run aborted by kill-switch.",
        steps,
      };
    }
    throw error;
  } finally {
    if (initialized && driver.dispose) {
      await driver.dispose();
    }
  }
}
