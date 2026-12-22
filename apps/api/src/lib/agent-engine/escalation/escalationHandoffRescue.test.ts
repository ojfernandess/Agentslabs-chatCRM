import assert from "node:assert/strict";
import test from "node:test";
import {
  isEscalationHandoffSynthesizerReason,
  shouldInvokeCallHumanRescue,
} from "./escalationHandoffRescue.js";

const HANDOFF_OFFER = `Para avaliar check-in antecipado, nossa equipe precisa confirmar disponibilidade.
Quer que eu encaminhe você para o atendimento humano?`;

test("shouldInvokeCallHumanRescue on sim after Quer que eu encaminhe", () => {
  assert.equal(
    shouldInvokeCallHumanRescue({
      userMessage: "Sim",
      lastAssistantMessage: HANDOFF_OFFER,
    }),
    true,
  );
});

test("isEscalationHandoffSynthesizerReason covers escalation_call_human_missing", () => {
  assert.equal(isEscalationHandoffSynthesizerReason("escalation_call_human_missing"), true);
  assert.equal(isEscalationHandoffSynthesizerReason("nf_confirmation_mirror"), false);
});

test("shouldInvokeCallHumanRescue on explicit atendimento request", () => {
  assert.equal(
    shouldInvokeCallHumanRescue({
      userMessage: "quero falar com atendimento",
      lastAssistantMessage: "Como posso ajudar?",
    }),
    true,
  );
});

test("shouldInvokeCallHumanRescue on Me passe para um humano", () => {
  assert.equal(
    shouldInvokeCallHumanRescue({
      userMessage: "Me passe para um humano.",
      lastAssistantMessage: "Boa noite! Como posso ajudar?",
    }),
    true,
  );
});