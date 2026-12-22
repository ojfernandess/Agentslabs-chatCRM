import assert from "node:assert/strict";
import test from "node:test";
import { analyzePromisedHandoffGap } from "./promisedHandoffEnforcement.js";

test("analyzePromisedHandoffGap on Preciso de suporte humano without call_human", () => {
  const gap = analyzePromisedHandoffGap({
    userMessage: "Preciso de suporte humano",
    replyText: "Entendi! Vou te direcionar para o atendimento humano agora.",
    toolOutcomes: [],
  });
  assert.equal(gap.required, true);
  assert.equal(gap.trigger, "escalation_contract");
});

test("analyzePromisedHandoffGap on reply promise only", () => {
  const gap = analyzePromisedHandoffGap({
    userMessage: "ok",
    replyText: "Aguarde um instante, nossa equipe de atendimento vai assumir seu caso.",
    toolOutcomes: [],
  });
  assert.equal(gap.required, true);
  assert.equal(gap.trigger, "reply_promises_transfer");
});

test("analyzePromisedHandoffGap skipped when call_human ok", () => {
  const gap = analyzePromisedHandoffGap({
    userMessage: "Preciso de suporte humano",
    replyText: "Vou transferir para a equipe.",
    toolOutcomes: [{ name: "call_human", ok: true }],
  });
  assert.equal(gap.required, false);
});