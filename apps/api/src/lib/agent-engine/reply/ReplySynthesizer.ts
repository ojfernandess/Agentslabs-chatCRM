import {
  hasSubstantiveAgentReplyToCustomer,
  isNonDeliveringAgentReply,
} from "./ReplyQuality.js";
import { buildDeterministicReplyFromToolOutcomes } from "./DeterministicReplyFromTools.js";
import type { PromptIR } from "../contract/PromptIR.js";
import { templateFactsFromEnrichedIr } from "../compiler/playbookEnrichment.js";
import {
  buildModeloC6DiscountHandoffReply,
  buildModeloC6DiscountTransferDeclineReply,
  buildModeloC6DiscountTransferOfferReply,
  buildModeloC6HandoffReply,
  buildModeloC6OptionsReply,
  buildQuoteOptionsReturnPrompt,
  buildQuoteOptionsCatalogFromPayload,
  looksLikeAvailabilityQuotePayload,
  messageLooksLikeQuoteDiscountObjection,
  QUOTE_OPTIONS_CATALOG_SLOT,
  replyLooksLikeModeloC6DiscountOffer,
  replyLooksLikeModeloC6Handoff,
  replyLooksLikeModeloC6Options,
  replyShouldPreemptEscalationTransferMessage,
  resolveQuoteHandoffContext,
} from "../quote/quoteAvailabilityReply.js";
import { buildModeloC6HandoffConfirmReply } from "../quote/quoteFlowSlots.js";
import {
  assistantIsQuoteDiscountTransferOffer,
  assistantIsQuoteOptionsList,
  assistantIsQuoteAvailabilityConfirm,
  buildGenericHandoffConfirmReply,
  guestSelectedQuoteOption,
  guestAsksQuoteCategoryInfo,
  isQuoteDiscountTransferDeclined,
  shouldRequireCallHumanAfterHandoffOffer,
} from "../core/confirmationTurnGuards.js";
import {
  replyClaimsHumanTransfer,
} from "../escalation/escalationTurnDetection.js";
import {
  extractReservationDisplayFields,
  factsFromReservationPayload,
  matchIrReplyTemplate,
  renderReplyTemplate,
  resolveReservationLookupTemplateId,
  type SynthesizerToolOutcome,
} from "./ReplyTemplateRenderer.js";
import { isLikelyCheckinUrl, resolveCheckinLink } from "./checkinLink.js";
import { tryNfEstablishmentKbReply, extractKbTextFromToolOutcome, kbTextIndicatesReceiptOnlyNoNf, tryReceiptFormSubmissionReply, tryNfFormSubmissionReply } from "../../nfFlowReply.js";
import { isNfUnitKnowledgeReplyTurn, isNfDataCollectionTurn, resolveEstablishmentInConversation, isReceiptFormSubmissionTurn, shouldRequireCallHumanAfterNfConfirmation } from "../../unitKnowledgeFlow.js";
import {
  buildKnowledgeGapHandoffReply,
  shouldEscalateAfterKnowledgeGap,
} from "../../knowledgeGapHandoff.js";

export type { SynthesizerToolOutcome };

export type EnsureDeliveringReplyInput = {
  replyText: string;
  toolOutcomes: SynthesizerToolOutcome[];
  userMessage?: string;
  lastAssistantMessage?: string;
  flowSlots?: Record<string, string | number | boolean>;
  configuredStallMessages?: string[];
  /** Prompt IR — templates de resposta (Fase 6). */
  promptIr?: PromptIR;
};

export type EnsureDeliveringReplyResult = {
  reply: string;
  replaced: boolean;
  reason?:
    | "tool_narration"
    | "stall"
    | "empty"
    | "reservation_s1"
    | "embratur_s9"
    | "check_in_ack"
    | "companion_s4c"
    | "ir_template"
    | "deterministic_fallback"
    | "quote_availability_failed"
    | "quote_c6_options"
    | "quote_c6_handoff"
    | "quote_c6_handoff_confirm"
    | "quote_c6_discount_offer"
    | "quote_c6_discount_decline"
    | "quote_c6_discount_handoff"
    | "quote_call_human_failed"
    | "quote_call_human_missing"
    | "escalation_call_human_missing"
    | "handoff_confirm"
    | "handoff_confirm_call_human_missing"
    | "handoff_confirm_call_human_failed"
    | "quote_c6_category_info_return"
    | "nf_receipt_only"
    | "nf_form_no_locator"
    | "receipt_confirmation_mirror"
    | "nf_confirmation_mirror"
    | "escalation_use_transfer_message"
    | "knowledge_gap_escalation"
    | "knowledge_gap_call_human_missing";
};

export { extractReservationDisplayFields };

function tryParseJson(preview: string): unknown {
  try {
    return JSON.parse(preview);
  } catch {
    return null;
  }
}

function dig(obj: unknown, paths: string[]): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  for (const path of paths) {
    let cur: unknown = obj;
    for (const p of path.split(".")) {
      if (!cur || typeof cur !== "object" || !(p in (cur as object))) {
        cur = undefined;
        break;
      }
      cur = (cur as Record<string, unknown>)[p];
    }
    if (cur != null && cur !== "") return cur;
  }
  return undefined;
}

/** @deprecated Use renderReplyTemplate — mantido para compat. */
export function buildModeloS1FromReservationPayload(
  payload: unknown,
  opts?: { userMessage?: string },
): string {
  const baseFacts = factsFromReservationPayload(payload, opts?.userMessage);
  const facts = {
    ...baseFacts,
    checkinLink: resolveCheckinLink({
      locator: baseFacts.locator !== "…" ? String(baseFacts.locator) : null,
    }),
  };
  const templateId = resolveReservationLookupTemplateId(facts);
  return renderReplyTemplate({ templateId, facts, userMessage: opts?.userMessage });
}

export function replyLooksLikeModeloS1(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return false;
  const hasFacts =
    /📍\s*Hospedagem|Hospedagem\s*:/i.test(t) &&
    /📅\s*Check-in|Check-in\s*:/i.test(t) &&
    /👥\s*Hóspedes|Hóspedes\s*:/i.test(t);
  if (!hasFacts) return false;
  if (/encontramos\s+sua\s+reserva\s+com\s+sucesso/i.test(t)) {
    const hasCheckinLink = [...t.matchAll(/https?:\/\/[^\s)\]>]+/gi)].some((m) =>
      isLikelyCheckinUrl(m[0]),
    );
    return (
      hasCheckinLink &&
      /1️⃣|Abra o link|confirme o localizador|realize seu cadastro|informe o localizador/i.test(t) &&
      /ainda\s+n[aã]o\s+foi\s+realizado/i.test(t)
    );
  }
  return (
    /encontrei\s+sua\s+reserva/i.test(t) &&
    (/deseja\s+fazer\s+o\s+check-in\s+agora|check-in:\s*já\s+realizado|check-in:\s*pendente/i.test(t) ||
      /pelo\s+link:|Para fazer o check-in agora/i.test(t))
  );
}

export function userMessageLooksLikeCheckInTurn(userMessage?: string): boolean {
  const msg = (userMessage ?? "").trim();
  if (!msg) return false;
  if (/\bcheck[- ]?in\b/i.test(msg)) return true;
  if (/\bfazer\s+check\b/i.test(msg)) return true;
  if (/\breserva\b/i.test(msg) && /\b[A-Z0-9]{6,12}\b/i.test(msg)) return true;
  return false;
}

function findReservationLookupOutcome(
  outcomes: SynthesizerToolOutcome[],
): SynthesizerToolOutcome | null {
  const ok = outcomes.filter((t) => t.ok !== false);
  return (
    ok.find((t) => /consultar[_-]?reserva/i.test(t.name)) ??
    ok.find((t) => {
      const p = t.structuredPayload ?? tryParseJson(t.preview);
      return dig(p, ["checkinDate", "data.checkinDate", "guestsQuantity"]) != null;
    }) ??
    null
  );
}

function looksLikeReservationPayload(outcome: SynthesizerToolOutcome): boolean {
  const p = outcome.structuredPayload ?? tryParseJson(outcome.preview);
  return dig(p, ["checkinDate", "data.checkinDate", "guestsQuantity"]) != null;
}

function findAvailabilityLookupOutcome(
  outcomes: SynthesizerToolOutcome[],
): SynthesizerToolOutcome | null {
  const ok = outcomes.filter((t) => t.ok !== false);
  return (
    ok.find((t) => /(?:consultar[_-]?)?disponibilidade|availability/i.test(t.name)) ??
    ok.find((t) =>
      looksLikeAvailabilityQuotePayload(t.structuredPayload ?? tryParseJson(t.preview)),
    ) ??
    null
  );
}

function looksLikeAvailabilityPayload(outcome: SynthesizerToolOutcome): boolean {
  const p = outcome.structuredPayload ?? tryParseJson(outcome.preview);
  return looksLikeAvailabilityQuotePayload(p);
}

function tryRenderAvailabilityQuote(outcome: SynthesizerToolOutcome): string | null {
  const payload = unwrapPayload(outcome.structuredPayload ?? tryParseJson(outcome.preview));
  const reply = buildModeloC6OptionsReply(payload);
  if (reply.trim() && !isNonDeliveringAgentReply(reply)) return reply;
  return null;
}

function findCallHumanOutcome(outcomes: SynthesizerToolOutcome[]): SynthesizerToolOutcome | null {
  const ok = outcomes.filter((t) => t.ok !== false);
  return ok.find((t) => /^call_human$/i.test(t.name)) ?? null;
}

function tryRenderQuoteHandoffReply(
  input: EnsureDeliveringReplyInput,
  availability?: SynthesizerToolOutcome | null,
): string | null {
  const payload = availability
    ? unwrapPayload(availability.structuredPayload ?? tryParseJson(availability.preview))
    : undefined;
  const ctx = resolveQuoteHandoffContext({
    userMessage: input.userMessage ?? "",
    lastAssistantMessage: input.lastAssistantMessage,
    lastOptionsPayload: payload,
    flowSlots: input.flowSlots,
  });
  if (!ctx) return null;
  return buildModeloC6HandoffReply(ctx);
}

export function quoteOptionsCatalogSlotPatchFromAvailabilityOutcome(
  outcome: SynthesizerToolOutcome,
): Record<string, string> | null {
  const payload = unwrapPayload(outcome.structuredPayload ?? tryParseJson(outcome.preview));
  const catalog = buildQuoteOptionsCatalogFromPayload(payload);
  if (!catalog) return null;
  return { [QUOTE_OPTIONS_CATALOG_SLOT]: JSON.stringify(catalog) };
}

export function looksLikeRawToolJson(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return false;
  if (/^\s*[\[{]/.test(t) && /"(?:message|data|ok|error|found|checkin)"\s*:/i.test(t)) {
    return true;
  }
  return /"message"\s*:\s*"Check-in realizado/i.test(t);
}

export function buildModeloS9TravelFormTemplate(): string {
  return "";
}

export function buildModeloS9TravelFormTemplateFromToolOutcomes(): string {
  return "";
}

export function replyLooksLikeModeloS9(_text: string): boolean {
  return false;
}

export function buildModeloS4cCompanionOptIn(_partySize: number): string {
  return "";
}

export function buildModeloS10CheckInAck(): string {
  return renderReplyTemplate({ templateId: "reservation_lookup_completed", facts: {} });
}

export function replyLooksLikeCheckInAck(text: string): boolean {
  const t = (text ?? "").trim();
  return !!t && !looksLikeRawToolJson(t) && /check-in\s+foi\s+conclu[ií]do/i.test(t);
}

function userMessageLooksLikePostCompletionFollowUp(userMessage?: string): boolean {
  const msg = (userMessage ?? "").trim();
  return /envie os detalhes da estadia|detalhes da estadia|wi-?fi|endere[cç]o e acessos/i.test(msg);
}

function unwrapPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const o = payload as Record<string, unknown>;
  if (typeof o.bodyPreview === "string" && o.bodyPreview.trim().startsWith("{")) {
    return tryParseJson(o.bodyPreview) ?? payload;
  }
  return payload;
}

function tryRenderReservationLookup(
  reservation: SynthesizerToolOutcome,
  userMessage?: string,
  promptIr?: PromptIR,
): string | null {
  let payload = unwrapPayload(reservation.structuredPayload ?? tryParseJson(reservation.preview));
  if (!payload) return null;
  const baseFacts = factsFromReservationPayload(payload, userMessage);
  const enrichedFacts = promptIr ? templateFactsFromEnrichedIr(promptIr) : {};
  const facts = {
    ...baseFacts,
    checkinLink: resolveCheckinLink({
      locator: baseFacts.locator !== "…" ? String(baseFacts.locator) : null,
      configuredLink: enrichedFacts.checkinLink,
    }),
  };
  const irSpec = matchIrReplyTemplate(promptIr, "after_tool_success", reservation.name);
  const templateId = irSpec
    ? resolveReservationLookupTemplateId(facts)
    : resolveReservationLookupTemplateId(facts);
  const reply = renderReplyTemplate({
    templateId,
    facts,
    userMessage,
    toolOutcomes: [reservation],
  });
  if (reply.trim() && !isNonDeliveringAgentReply(reply)) return reply;
  return null;
}

function tryNfKbSynthesizerReply(
  input: EnsureDeliveringReplyInput,
  kbTool: SynthesizerToolOutcome,
): EnsureDeliveringReplyResult | null {
  if (
    !isNfUnitKnowledgeReplyTurn({
      userMessage: input.userMessage,
      lastAssistantMessage: input.lastAssistantMessage,
      flowSlots: input.flowSlots,
    })
  ) {
    return null;
  }
  const nfReply = tryNfEstablishmentKbReply({
    replyText: input.replyText,
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
    flowSlots: input.flowSlots,
    kbTool,
  });
  if (!nfReply) return null;
  const establishment =
    resolveEstablishmentInConversation({
      userMessage: input.userMessage,
      lastAssistantMessage: input.lastAssistantMessage,
      flowSlots: input.flowSlots,
    }) ?? "";
  const kbText = extractKbTextFromToolOutcome(kbTool);
  const receiptOnly =
    /audaar\s*tech/i.test(establishment) || kbTextIndicatesReceiptOnlyNoNf(kbText);
  return {
    reply: nfReply,
    replaced: true,
    reason: receiptOnly ? "nf_receipt_only" : "nf_form_no_locator",
  };
}

/**
 * Garante reply substantiva após tools OK — templates do IR via ReplyTemplateRenderer.
 */
export function ensureDeliveringReply(input: EnsureDeliveringReplyInput): EnsureDeliveringReplyResult {
  const successful = input.toolOutcomes.filter((t) => t.ok !== false && t.name !== "buscar_conhecimento");
  const failedAvailability = input.toolOutcomes.some(
    (t) =>
      t.ok === false &&
      /(?:consultar[_-]?)?disponibilidade|availability/i.test(t.name),
  );
  const quoteConfirmTurn = /^(sim|ok|okay|certo|confirmo|yes|pode)$/i.test(
    (input.userMessage ?? "").trim(),
  );
  const quoteC6ConfirmTurn =
    quoteConfirmTurn && assistantIsQuoteAvailabilityConfirm(input.lastAssistantMessage);
  const quoteChoiceTurn = guestSelectedQuoteOption({
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
    flowSlots: input.flowSlots,
  });
  const quoteCategoryInfoTurn = guestAsksQuoteCategoryInfo({
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
    flowSlots: input.flowSlots,
  });
  const quoteDiscountObjectionTurn =
    assistantIsQuoteOptionsList(input.lastAssistantMessage) &&
    messageLooksLikeQuoteDiscountObjection(input.userMessage);
  const quoteDiscountAcceptTurn =
    quoteConfirmTurn && assistantIsQuoteDiscountTransferOffer(input.lastAssistantMessage);
  const quoteDiscountDeclineTurn =
    isQuoteDiscountTransferDeclined(input.userMessage) &&
    assistantIsQuoteDiscountTransferOffer(input.lastAssistantMessage);
  const nfReceiptConfirmTurn = shouldRequireCallHumanAfterNfConfirmation({
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
  });
  const handoffConfirmTurn = shouldRequireCallHumanAfterHandoffOffer({
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
  });
  const nfUnitKbTurn = isNfUnitKnowledgeReplyTurn({
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
    flowSlots: input.flowSlots,
  });
  const nfDataCollectionTurn = isNfDataCollectionTurn({
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
  });
  const kbOnlyOutcome = input.toolOutcomes.find(
    (t) => t.ok !== false && /^buscar_conhecimento$/i.test(t.name),
  );
  const failedCallHuman = input.toolOutcomes.some(
    (t) => t.ok === false && /^call_human$/i.test(t.name),
  );
  const callHumanSucceeded = input.toolOutcomes.some(
    (t) => t.ok !== false && /^call_human$/i.test(t.name),
  );
  const knowledgeGapTurn = shouldEscalateAfterKnowledgeGap({
    userMessage: input.userMessage,
    lastAssistantMessage: input.lastAssistantMessage,
    toolOutcomes: input.toolOutcomes,
    callHumanSucceeded,
  });

  const availabilityThisTurn = findAvailabilityLookupOutcome(
    input.toolOutcomes.filter((t) => t.ok !== false),
  );
  const replyLooksLikeInventedQuote =
    replyLooksLikeModeloC6Options(input.replyText) ||
    (/consultei a disponibilidade/i.test(input.replyText ?? "") &&
      /R\$\s*[\d.,]+/i.test(input.replyText ?? ""));

  if (
    quoteC6ConfirmTurn &&
    !callHumanSucceeded &&
    replyLooksLikeInventedQuote
  ) {
    return {
      reply:
        "Não posso informar preços ou disponibilidade por aqui. " +
        "Tive um problema ao encaminhar para a equipe agora — pode confirmar novamente com *sim*?",
      replaced: true,
      reason: "quote_call_human_missing",
    };
  }

  if (successful.length === 0) {
    if (
      failedAvailability &&
      quoteConfirmTurn &&
      isNonDeliveringAgentReply(input.replyText, input.configuredStallMessages)
    ) {
      return {
        reply:
          "Não consegui consultar a disponibilidade agora. Pode repetir as datas e a propriedade, ou prefere que eu encaminhe para a equipe?",
        replaced: true,
        reason: "quote_availability_failed",
      };
    }
    if (
      quoteC6ConfirmTurn &&
      !callHumanSucceeded &&
      (failedCallHuman ||
        replyClaimsHumanTransfer(input.replyText) ||
        isNonDeliveringAgentReply(input.replyText, input.configuredStallMessages))
    ) {
      return {
        reply:
          "Recebi sua confirmação da cotação. Tive um problema ao encaminhar para a equipe agora. " +
          "Pode confirmar novamente com *sim*?",
        replaced: true,
        reason: failedCallHuman ? "quote_call_human_failed" : "quote_call_human_missing",
      };
    }
    if (
      nfReceiptConfirmTurn &&
      !callHumanSucceeded &&
      isNonDeliveringAgentReply(input.replyText, input.configuredStallMessages)
    ) {
      return {
        reply:
          "Recebi sua confirmação dos dados do recibo. Tive um problema ao encaminhar para a equipe agora. " +
          "Pode confirmar novamente com *sim*?",
        replaced: true,
        reason: "quote_call_human_missing",
      };
    }
    if (
      quoteChoiceTurn &&
      !failedCallHuman &&
      replyClaimsHumanTransfer(input.replyText)
    ) {
      return {
        reply:
          "Recebi sua escolha! Tive um problema ao encaminhar para a equipe agora. " +
          "Pode repetir a opção preferida ou aguardar um instante?",
        replaced: true,
        reason: "quote_call_human_missing",
      };
    }
    if (kbOnlyOutcome && nfUnitKbTurn) {
      const nfKbReply = tryNfKbSynthesizerReply(input, kbOnlyOutcome);
      if (nfKbReply) return nfKbReply;
    }
    if (nfDataCollectionTurn) {
      const nfMirror = tryNfFormSubmissionReply({
        userMessage: input.userMessage,
        lastAssistantMessage: input.lastAssistantMessage,
        replyText: input.replyText,
      });
      if (nfMirror) {
        return {
          reply: nfMirror,
          replaced: true,
          reason: "nf_confirmation_mirror",
        };
      }
    }
    if (
      handoffConfirmTurn &&
      !callHumanSucceeded &&
      (failedCallHuman ||
        isNonDeliveringAgentReply(input.replyText, input.configuredStallMessages) ||
        !replyClaimsHumanTransfer(input.replyText))
    ) {
      return {
        reply:
          "Recebi sua confirmação. Tive um problema ao encaminhar para a equipe agora. " +
          "Pode confirmar novamente com *sim*?",
        replaced: true,
        reason: failedCallHuman ? "handoff_confirm_call_human_failed" : "handoff_confirm_call_human_missing",
      };
    }
    if (
      knowledgeGapTurn &&
      !quoteChoiceTurn &&
      !quoteDiscountAcceptTurn &&
      !quoteC6ConfirmTurn &&
      !quoteCategoryInfoTurn &&
      !handoffConfirmTurn &&
      !nfUnitKbTurn &&
      !nfDataCollectionTurn &&
      !failedCallHuman &&
      !assistantIsQuoteAvailabilityConfirm(input.replyText)
    ) {
      return {
        reply: buildKnowledgeGapHandoffReply(),
        replaced: true,
        reason: replyClaimsHumanTransfer(input.replyText)
          ? "knowledge_gap_call_human_missing"
          : "knowledge_gap_escalation",
      };
    }
    if (
      !quoteChoiceTurn &&
      !quoteDiscountAcceptTurn &&
      !quoteC6ConfirmTurn &&
      !handoffConfirmTurn &&
      !nfUnitKbTurn &&
      !nfDataCollectionTurn &&
      !failedCallHuman &&
      !assistantIsQuoteAvailabilityConfirm(input.replyText) &&
      replyClaimsHumanTransfer(input.replyText) &&
      !callHumanSucceeded
    ) {
      return {
        reply:
          "Entendi seu pedido. Tive um problema ao transferir para a equipe agora. " +
          "Pode repetir que deseja falar com o atendimento?",
        replaced: true,
        reason: "escalation_call_human_missing",
      };
    }
    if (
      failedCallHuman &&
      (quoteChoiceTurn || quoteDiscountAcceptTurn) &&
      isNonDeliveringAgentReply(input.replyText, input.configuredStallMessages)
    ) {
      return {
        reply: quoteDiscountAcceptTurn
          ? "Recebi seu pedido! Tive um problema ao transferir para a equipe agora. Pode confirmar novamente se deseja falar com o atendimento?"
          : "Recebi sua escolha! Tive um problema ao encaminhar para a equipe agora. Pode repetir a opção preferida ou aguardar um instante?",
        replaced: true,
        reason: "quote_call_human_failed",
      };
    }
    if (
      quoteDiscountObjectionTurn &&
      !replyLooksLikeModeloC6DiscountOffer(input.replyText)
    ) {
      return {
        reply: buildModeloC6DiscountTransferOfferReply(),
        replaced: true,
        reason: "quote_c6_discount_offer",
      };
    }
    if (isReceiptFormSubmissionTurn({
      userMessage: input.userMessage,
      lastAssistantMessage: input.lastAssistantMessage,
    })) {
      const mirror = tryReceiptFormSubmissionReply({
        userMessage: input.userMessage,
        lastAssistantMessage: input.lastAssistantMessage,
        replyText: input.replyText,
      });
      if (mirror) {
        return {
          reply: mirror,
          replaced: true,
          reason: "receipt_confirmation_mirror",
        };
      }
    }
    if (nfDataCollectionTurn) {
      const nfMirror = tryNfFormSubmissionReply({
        userMessage: input.userMessage,
        lastAssistantMessage: input.lastAssistantMessage,
        replyText: input.replyText,
      });
      if (nfMirror) {
        return {
          reply: nfMirror,
          replaced: true,
          reason: "nf_confirmation_mirror",
        };
      }
    }
    const kbOnly = kbOnlyOutcome;
    if (quoteCategoryInfoTurn && kbOnly) {
      const recap = buildQuoteOptionsReturnPrompt({
        lastAssistantMessage: input.lastAssistantMessage,
        flowSlots: input.flowSlots,
      });
      const answer = (input.replyText ?? "").trim();
      if (recap && answer) {
        return {
          reply: `${answer}\n\n${recap}`,
          replaced: true,
          reason: "quote_c6_category_info_return",
        };
      }
    }
    return { reply: input.replyText, replaced: false };
  }

  // C19: sim pós espelho recibo — bloqueia fluxo legado (main_guest/upload) sem call_human.
  if (nfReceiptConfirmTurn && !callHumanSucceeded) {
    return {
      reply:
        "Recebi sua confirmação dos dados do recibo. Tive um problema ao encaminhar para a equipe agora. " +
        "Pode confirmar novamente com *sim*?",
      replaced: true,
      reason: failedCallHuman ? "quote_call_human_failed" : "quote_call_human_missing",
    };
  }

  const replyIsRawJson = looksLikeRawToolJson(input.replyText);

  const postCompletionTurn = userMessageLooksLikePostCompletionFollowUp(input.userMessage);
  const reservation = findReservationLookupOutcome(successful);
  const availability = findAvailabilityLookupOutcome(successful);
  const callHuman = findCallHumanOutcome(successful);
  const checkInTurn = userMessageLooksLikeCheckInTurn(input.userMessage);
  const soleReservationLookup =
    Boolean(reservation) &&
    successful.every((t) => /consultar[_-]?reserva/i.test(t.name) || looksLikeReservationPayload(t));
  const soleAvailabilityLookup =
    Boolean(availability) &&
    successful.every(
      (t) =>
        /(?:consultar[_-]?)?disponibilidade|availability/i.test(t.name) ||
        looksLikeAvailabilityPayload(t),
    );
  const soleCallHuman =
    Boolean(callHuman) &&
    successful.every((t) => /^call_human$/i.test(t.name) || t.name === "buscar_conhecimento");

  if (
    !postCompletionTurn &&
    callHuman &&
    (quoteC6ConfirmTurn ||
      quoteChoiceTurn ||
      quoteDiscountAcceptTurn ||
      handoffConfirmTurn ||
      soleCallHuman) &&
    !replyLooksLikeModeloC6Handoff(input.replyText)
  ) {
    if (handoffConfirmTurn && !quoteC6ConfirmTurn && !quoteDiscountAcceptTurn) {
      return {
        reply: buildGenericHandoffConfirmReply(),
        replaced: true,
        reason: "handoff_confirm",
      };
    }
    if (quoteC6ConfirmTurn) {
      const handoff = buildModeloC6HandoffConfirmReply({
        flowSlots: input.flowSlots,
        lastAssistantMessage: input.lastAssistantMessage,
      });
      if (handoff) {
        return {
          reply: handoff,
          replaced: true,
          reason: "quote_c6_handoff_confirm",
        };
      }
    }
    if (quoteDiscountAcceptTurn) {
      return {
        reply: buildModeloC6DiscountHandoffReply(),
        replaced: true,
        reason: "quote_c6_discount_handoff",
      };
    }
    const rendered = tryRenderQuoteHandoffReply(input, availability);
    if (rendered) {
      return { reply: rendered, replaced: true, reason: "quote_c6_handoff" };
    }
  }

  if (
    soleCallHuman &&
    !replyShouldPreemptEscalationTransferMessage(input.replyText ?? "")
  ) {
    return { reply: "", replaced: true, reason: "escalation_use_transfer_message" };
  }

  if (
    !postCompletionTurn &&
    quoteDiscountDeclineTurn &&
    !callHumanSucceeded
  ) {
    return {
      reply: buildModeloC6DiscountTransferDeclineReply(),
      replaced: true,
      reason: "quote_c6_discount_decline",
    };
  }

  if (
    !postCompletionTurn &&
    quoteDiscountObjectionTurn &&
    !replyLooksLikeModeloC6DiscountOffer(input.replyText)
  ) {
    return {
      reply: buildModeloC6DiscountTransferOfferReply(),
      replaced: true,
      reason: "quote_c6_discount_offer",
    };
  }

  const kbTool = input.toolOutcomes.find(
    (t) => t.ok !== false && /^buscar_conhecimento$/i.test(t.name),
  );
  if (
    !postCompletionTurn &&
    quoteCategoryInfoTurn &&
    kbTool &&
    !replyLooksLikeModeloC6Options(input.replyText)
  ) {
    const recap = buildQuoteOptionsReturnPrompt({
      lastAssistantMessage: input.lastAssistantMessage,
      flowSlots: input.flowSlots,
      lastOptionsPayload: unwrapPayload(
        availability?.structuredPayload ??
          (availability?.preview ? tryParseJson(availability.preview) : undefined),
      ),
    });
    const answer = (input.replyText ?? "").trim();
    if (recap && answer) {
      return {
        reply: `${answer}\n\n${recap}`,
        replaced: true,
        reason: "quote_c6_category_info_return",
      };
    }
  }

  if (
    !postCompletionTurn &&
    availability &&
    (quoteConfirmTurn || soleAvailabilityLookup)
  ) {
    const rendered = tryRenderAvailabilityQuote(availability);
    if (rendered) {
      return { reply: rendered, replaced: true, reason: "quote_c6_options" };
    }
  }

  if (
    !postCompletionTurn &&
    reservation &&
    (checkInTurn || soleReservationLookup) &&
    !replyLooksLikeModeloS1(input.replyText)
  ) {
    const rendered = tryRenderReservationLookup(reservation, input.userMessage, input.promptIr);
    if (rendered) {
      return { reply: rendered, replaced: true, reason: input.promptIr ? "ir_template" : "reservation_s1" };
    }
  }

  if (
    !postCompletionTurn &&
    knowledgeGapTurn &&
    !quoteChoiceTurn &&
    !quoteDiscountAcceptTurn &&
    !quoteC6ConfirmTurn &&
    !quoteCategoryInfoTurn &&
    !handoffConfirmTurn &&
    !nfUnitKbTurn &&
    !nfDataCollectionTurn &&
    !failedCallHuman &&
    !callHumanSucceeded &&
    !assistantIsQuoteAvailabilityConfirm(input.replyText)
  ) {
    return {
      reply: buildKnowledgeGapHandoffReply(),
      replaced: true,
      reason: replyClaimsHumanTransfer(input.replyText)
        ? "knowledge_gap_call_human_missing"
        : "knowledge_gap_escalation",
    };
  }

  const nonDelivering =
    replyIsRawJson || isNonDeliveringAgentReply(input.replyText, input.configuredStallMessages);
  if (!nonDelivering && hasSubstantiveAgentReplyToCustomer(input.replyText, input.configuredStallMessages)) {
    return { reply: input.replyText, replaced: false };
  }

  if (!postCompletionTurn && reservation) {
    const rendered = tryRenderReservationLookup(reservation, input.userMessage, input.promptIr);
    if (rendered) {
      return { reply: rendered, replaced: true, reason: input.promptIr ? "ir_template" : "reservation_s1" };
    }
  }

  if (!postCompletionTurn && availability) {
    const rendered = tryRenderAvailabilityQuote(availability);
    if (rendered) {
      return { reply: rendered, replaced: true, reason: "quote_c6_options" };
    }
  }

  const deterministic = buildDeterministicReplyFromToolOutcomes(successful);
  if (
    deterministic.trim() &&
    !isNonDeliveringAgentReply(deterministic, input.configuredStallMessages)
  ) {
    return { reply: deterministic.trim(), replaced: true, reason: "deterministic_fallback" };
  }

  if (!input.replyText.trim()) {
    return {
      reply: "Consultei o sistema, mas não obtive um resultado útil ainda. Pode repetir o pedido?",
      replaced: true,
      reason: "empty",
    };
  }

  return { reply: input.replyText, replaced: true, reason: "stall" };
}
