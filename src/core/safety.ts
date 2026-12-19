import type { AgentAction, SafetyCategory, SafetyDecision } from "../types.js";

interface SafetyRule {
  id: string;
  category: SafetyCategory;
  pattern: RegExp;
  description: string;
}

const SAFETY_RULES: readonly SafetyRule[] = [
  {
    id: "destructive-delete",
    category: "destructive",
    pattern:
      /\b(delete|remove|erase|uninstall|format|wipe|destroy|revoke|terminate|deactivate|purge|drop\s+table|factory\s+reset|close\s+account|clear\s+all|permanently)\b|rm\s+-rf/i,
    description: "Destructive or irreversible deletion action",
  },
  {
    id: "financial-transaction",
    category: "financial",
    pattern:
      /\b(pay|payment|upi|checkout|purchase|buy\s+now|place\s+order|confirm\s+order|transfer|send\s+money|wire|withdraw|credit\s+card|debit\s+card|cvv|billing|subscribe|wallet|gpay|google\s+pay|phonepe|paytm|razorpay|stripe|paypal|bank\s+transfer|netbanking)\b/i,
    description: "Financial, UPI, payment, or checkout action",
  },
  {
    id: "outbound-messaging",
    category: "messaging",
    pattern:
      /\b(send|submit|post|publish|reply|forward|tweet|email|mail|sms|whatsapp|telegram|slack|discord|message|broadcast|share\s+publicly|send\s+invite)\b/i,
    description: "Outbound messaging, email, or public posting action",
  },
  {
    id: "credential-entry",
    category: "credential",
    pattern:
      /\b(password|passcode|pin|otp|one[- ]time|2fa|mfa|verification\s+code|auth\s+code|secret|api[- ]?key|access\s+token|seed\s+phrase|recovery\s+phrase|private\s+key|sign\s+in|log\s*in|authorize|grant\s+permission)\b/i,
    description: "Password, OTP, PIN, or credential entry action",
  },
];

function extractInspectableText(action: AgentAction): string {
  const parts: string[] = [action.reason];
  if (action.type === "type") {
    parts.push(action.text);
  } else if (action.type === "key") {
    parts.push(action.key);
  }
  return parts.join(" ");
}

/**
 * Deterministic safety gate that evaluates whether an agent action requires
 * explicit human confirmation prior to execution.
 *
 * Non-mutating actions (`done`, `wait`, `annotate`) are always permitted.
 */
export function evaluateActionSafety(action: AgentAction): SafetyDecision {
  if (
    action.type === "done" ||
    action.type === "wait" ||
    action.type === "annotate"
  ) {
    return {
      requiresConfirmation: false,
      riskLevel: "low",
      reason: `Non-mutating action "${action.type}" is always allowed.`,
      matchedRules: [],
    };
  }

  const corpus = extractInspectableText(action);
  const matched = SAFETY_RULES.filter((rule) => rule.pattern.test(corpus));

  if (matched.length === 0) {
    return {
      requiresConfirmation: false,
      riskLevel: "low",
      reason: "No high-risk safety rules matched.",
      matchedRules: [],
    };
  }

  const primary = matched[0]!;
  return {
    requiresConfirmation: true,
    riskLevel: "high",
    category: primary.category,
    reason: matched.map((rule) => rule.description).join("; "),
    matchedRules: matched.map((rule) => rule.id),
  };
}
