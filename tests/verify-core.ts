import assert from "node:assert/strict";
import { computeAnalyticsSummary } from "../src/lib/analytics";
import { buildOptimizationCandidates } from "../src/lib/ai/optimizer";
import { answerSpendQuestion } from "../src/lib/ai/ask-spend";
import { generateWorkspaceApiKey, hashApiKey } from "../src/lib/api-keys";
import { buildDemoDataset } from "../src/lib/demo-data";
import { passesLuhnCheck, scanAndMaskPii } from "../src/lib/pii-guard";
import { calculateTokenCostUsd, DEFAULT_MODEL_PRICES } from "../src/lib/pricing";
import type { LlmLog, ModelPrice, PiiEvent } from "../src/lib/types";
import { gatewayChatSchema } from "../src/lib/validators";

function runTests() {
  console.log("1. Testing Indian PII Guard...");
  // Aadhaar + Indian mobile
  const aadhaarRes = scanAndMaskPii(
    "Customer Ramesh Aadhaar 4123 4567 8901 and phone +91 98765 43210"
  );
  assert.equal(aadhaarRes.hasPii, true);
  assert.deepEqual(aadhaarRes.detectedTypes, ["AADHAAR", "PHONE_IN"]);
  assert.equal(aadhaarRes.matchCount, 2);
  assert.ok(aadhaarRes.maskedText.includes("[AADHAAR_REDACTED]"));
  assert.ok(aadhaarRes.maskedText.includes("[PHONE_REDACTED]"));
  assert.ok(!aadhaarRes.maskedText.includes("4123 4567 8901"));

  // PAN + Email + Luhn-valid Card (card should NOT double-count as Aadhaar)
  const cardPanRes = scanAndMaskPii(
    "Email founder@startup.in PAN ABCDE1234F card 4111 1111 1111 1111"
  );
  assert.equal(cardPanRes.hasPii, true);
  assert.deepEqual(cardPanRes.detectedTypes, ["EMAIL", "PAN", "CARD"]);
  assert.equal(cardPanRes.matchCount, 3);
  assert.ok(cardPanRes.maskedText.includes("[CARD_REDACTED]"));
  assert.ok(cardPanRes.maskedText.includes("[PAN_REDACTED]"));
  assert.ok(cardPanRes.maskedText.includes("[EMAIL_REDACTED]"));

  // Non-Luhn 14-digit invoice ID should NOT trigger CARD or AADHAAR
  assert.equal(passesLuhnCheck("12345678901234"), false);
  const cleanInvoice = scanAndMaskPii("Check invoice ID 12345678901234 status");
  assert.equal(cleanInvoice.hasPii, false);

  console.log("2. Testing API key hashing & pricing...");
  const key = generateWorkspaceApiKey();
  assert.ok(key.plaintext.startsWith("tt_live_"));
  assert.equal(hashApiKey(key.plaintext), key.hash);

  const mockPrices: ModelPrice[] = DEFAULT_MODEL_PRICES.map((p, idx) => ({
    id: `p-${idx}`,
    workspace_id: "ws-1",
    is_active: true,
    created_at: new Date().toISOString(),
    ...p,
  }));

  const flashCost = calculateTokenCostUsd("gemini-3.5-flash-lite", 1_000_000, 1_000_000, mockPrices);
  assert.equal(flashCost.costUsd, 0.5);
  assert.equal(flashCost.priceFound, true);

  console.log("3. Testing Demo Dataset + Analytics + 80% Budget Alert...");
  const { logs, piiEvents } = buildDemoDataset("ws-1", mockPrices, 100);
  assert.ok(logs.length >= 60);
  assert.ok(piiEvents.length > 0);
  assert.ok(logs.every((l) => l.is_demo === true));

  const typedLogs = logs as unknown as LlmLog[];
  const typedPii = piiEvents.map((e, i) => ({
    ...e,
    id: `pii-${i}`,
    workspace_id: "ws-1",
  })) as unknown as PiiEvent[];

  const summary = computeAnalyticsSummary(typedLogs, typedPii, 100, 14);
  assert.equal(summary.has_demo_data, true);
  assert.equal(summary.has_live_data, false);
  assert.ok(summary.by_team.length >= 3);
  assert.ok(summary.by_workflow.length >= 5);
  assert.ok(summary.by_model.length >= 4);
  assert.ok(
    summary.budget_used_pct >= 80 && summary.budget_alert_triggered,
    `Expected demo dataset to trigger 80% alert, got ${summary.budget_used_pct}%`
  );

  console.log("4. Testing Cost Optimizer candidate detection...");
  const candidates = buildOptimizationCandidates(typedLogs, mockPrices);
  assert.ok(candidates.length >= 1, "Expected at least 1 optimization candidate");
  assert.ok(candidates.every((c) => c.estimated_monthly_savings_usd > 0));

  console.log("5. Testing Zod validation & Ask-your-spend empty guard...");
  const validLogOnly = gatewayChatSchema.safeParse({
    team: "Support",
    workflow: "ticket-triage",
    model: "gpt-4o",
    prompt: "Test prompt",
    log_only: true,
    input_tokens: 120,
    output_tokens: 45,
  });
  assert.equal(validLogOnly.success, true);

  const invalidPayload = gatewayChatSchema.safeParse({
    team: "",
    prompt: "",
  });
  assert.equal(invalidPayload.success, false);

  return answerSpendQuestion({
    question: "Which workflow cost the most?",
    logs: [],
    piiEvents: [],
    monthlyBudgetUsd: 100,
    currency: "INR",
  }).then((emptyReply) => {
    assert.equal(emptyReply.ok, true);
    if (emptyReply.ok) {
      assert.equal(emptyReply.data.grounded_rows, 0);
      assert.ok(emptyReply.data.answer.includes("0 logged LLM calls"));
    }
    console.log("ALL CORE VERIFICATION CHECKS PASSED.");
  });
}

void runTests();
