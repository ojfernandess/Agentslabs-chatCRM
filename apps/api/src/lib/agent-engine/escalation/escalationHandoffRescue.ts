/**
 * Rescue determinístico de `call_human` quando o contrato/playbook exige handoff
 * mas o Scheduler ou o LLM (runtime_owned) não executaram a tool.
 */
import {
  assistantIsQuoteAvailabilityConfirm,
  assistantIsQuoteDiscountTransferOffer,
  guestSelectedQuoteOption,
  isShortAffirmativeConfirmation,
  shouldRequireCallHumanAfterHandoffOffer,
} from "../core/confirmationTurnGuards.js";
import type { TurnPolicy } from "../validators/turnPolicyParser.js";
import type { AutomationFlowSlots } from "../../automationConversationContextLib.js";
import { shouldRequireCallHumanAfterNfConfirmation } from "../../unitKnowledgeFlow.js";
import { shouldRequireCallHumanThisTurn } from "./escalationTurnDetection.js";

export function isEscalationHandoffSynthesizerReason(reason?: string | null): boolean {
  if (!reason) return false;
  return (
    reason === "escalation_call_human_missing" ||
    reason === "handoff_confirm_call_human_missing" ||
    reason === "handoff_confirm_call_human_failed" ||
    reason === "quote_call_human_missing" ||
    reason === "quote_call_human_failed" ||
    reason === "knowledge_gap_call_human_missing"
  );
}

export function callHumanSucceededInOutcomes(
  outcomes: Array<{ name: string; ok?: boolean }>,
): boolean {
  return outcomes.some((t) => t.ok !== false && /^call_human$/i.test(t.name));
}

export function shouldInvokeCallHumanRescue(opts: {
  userMessage?: string | null;
  lastAssistantMessage?: string | null;
  flowSlots?: AutomationFlowSlots;
  synthesizerReason?: string | null;
  turnPolicy?: Pick<TurnPolicy, "forceExclusiveExecution" | "exclusiveAllowedTools">;
}): boolean {
  if (isEscalationHandoffSynthesizerReason(opts.synthesizerReason)) return true;

  const userMessage = opts.userMessage;
  const lastAssistantMessage = opts.lastAssistantMessage;

  if (
    shouldRequireCallHumanThisTurn({
      userMessage,
      lastAssistantMessage,
    })
  ) {
    return true;
  }
  if (
    shouldRequireCallHumanAfterHandoffOffer({
      userMessage,
      lastAssistantMessage,
    })
  ) {
    return true;
  }
  if (
    shouldRequireCallHumanAfterNfConfirmation({
      userMessage,
      lastAssistantMessage,
    })
  ) {
    return true;
  }
  if (
    isShortAffirmativeConfirmation(userMessage) &&
    assistantIsQuoteAvailabilityConfirm(lastAssistantMessage)
  ) {
    return true;
  }
  if (
    isShortAffirmativeConfirmation(userMessage) &&
    assistantIsQuoteDiscountTransferOffer(lastAssistantMessage)
  ) {
    return true;
  }
  if (
    guestSelectedQuoteOption({
      userMessage,
      lastAssistantMessage,
      flowSlots: opts.flowSlots,
    })
  ) {
    return true;
  }

  const exclusive = opts.turnPolicy?.exclusiveAllowedTools ?? [];
  const exclusiveCallHuman =
    opts.turnPolicy?.forceExclusiveExecution === true &&
    exclusive.some((t) => /^call_human$/i.test(t));
  if (
    exclusiveCallHuman &&
    (isShortAffirmativeConfirmation(userMessage) ||
      shouldRequireCallHumanThisTurn({ userMessage, lastAssistantMessage }))
  ) {
    return true;
  }

  return false;
}

export function buildCallHumanRescueReason(opts: {
  userMessage?: string | null;
  synthesizerReason?: string | null;
}): string {
  if (opts.synthesizerReason && isEscalationHandoffSynthesizerReason(opts.synthesizerReason)) {
    return `HANDOFF_RESCUE — ${opts.synthesizerReason}`;
  }
  const snippet = (opts.userMessage ?? "").trim().slice(0, 120);
  return snippet
    ? `HANDOFF_RESCUE — contrato exigia call_human (${snippet})`
    : "HANDOFF_RESCUE — contrato exigia call_human";
}