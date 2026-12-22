/**
 * Garantia estrutural: se o contrato do turno exige handoff OU a resposta promete
 * transferência para humano, `call_human` deve executar antes da entrega ao cliente.
 */
import type { AutomationFlowSlots } from "../../automationConversationContextLib.js";
import type { TurnPolicy } from "../validators/turnPolicyParser.js";
import {
  buildCallHumanRescueReason,
  callHumanSucceededInOutcomes,
  shouldInvokeCallHumanRescue,
} from "./escalationHandoffRescue.js";
import { replyClaimsHumanTransfer } from "./escalationTurnDetection.js";

export type PromisedHandoffEnforcementTrigger = "escalation_contract" | "reply_promises_transfer";

export type PromisedHandoffGap = {
  required: boolean;
  trigger: PromisedHandoffEnforcementTrigger | null;
};

export function analyzePromisedHandoffGap(opts: {
  userMessage?: string | null;
  replyText?: string | null;
  lastAssistantMessage?: string | null;
  flowSlots?: AutomationFlowSlots;
  turnPolicy?: Pick<TurnPolicy, "forceExclusiveExecution" | "exclusiveAllowedTools">;
  synthesizerReason?: string | null;
  toolOutcomes: Array<{ name: string; ok?: boolean }>;
}): PromisedHandoffGap {
  if (callHumanSucceededInOutcomes(opts.toolOutcomes)) {
    return { required: false, trigger: null };
  }

  if (
    shouldInvokeCallHumanRescue({
      userMessage: opts.userMessage,
      lastAssistantMessage: opts.lastAssistantMessage,
      flowSlots: opts.flowSlots,
      turnPolicy: opts.turnPolicy,
      synthesizerReason: opts.synthesizerReason,
    })
  ) {
    return { required: true, trigger: "escalation_contract" };
  }

  const reply = (opts.replyText ?? "").trim();
  if (reply && replyClaimsHumanTransfer(reply)) {
    return { required: true, trigger: "reply_promises_transfer" };
  }

  return { required: false, trigger: null };
}

export function buildPromisedHandoffRescueReason(opts: {
  userMessage?: string | null;
  trigger: PromisedHandoffEnforcementTrigger | null;
  synthesizerReason?: string | null;
}): string {
  if (opts.trigger === "reply_promises_transfer") {
    return buildCallHumanRescueReason({
      userMessage: opts.userMessage,
      synthesizerReason: "escalation_call_human_missing",
    });
  }
  return buildCallHumanRescueReason({ userMessage: opts.userMessage });
}