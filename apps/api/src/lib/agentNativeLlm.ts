import type { FastifyBaseLogger } from "fastify";
import type { Bot, Conversation, Message } from "@prisma/client";
import { config } from "../config.js";
import {
  isAnthropicProvider,
  isGeminiProvider,
} from "./llmProviders.js";
import { resolveAgentLlmCredentials } from "./ai-billing/AiCredentialResolver.js";
import {
  beginPlatformCreditsLlmUsage,
  cancelPlatformCreditsLlmUsage,
  finalizePlatformCreditsLlmUsage,
  type PlatformCreditsBillingHandle,
} from "./ai-billing/AiUsageBillingService.js";
import { mapPreviewUsageToDetails, type LlmUsageDetails } from "./ai-billing/llmUsageDetails.js";
import type { PreviewLlmUsage } from "./promptModulePreviewLlm.js";
import { prisma } from "../db.js";
import {
  getCachedAutomationAgentProfile,
  getCachedNativeAgentMessages,
  getCachedNativeHttpCustomTools,
} from "./cachedAutomationAgentProfile.js";
import {
  callAnthropicMessagesWithTools,
  callOpenAiCompatibleChatWithTools,
  type OpenAiToolDefinition,
  type PreviewChatTurn,
} from "./promptModulePreviewLlm.js";
import { kbAppendixHasRetrievedExcerpts, stripProactiveKnowledgeAppendixShell } from "./kbAppendix.js";
import {
  buscarConhecimentoPreviewHasArticles,
  buscarConhecimentoPreviewToPlainText,
  parseBuscarConhecimentoPreview,
} from "./knowledgeToolResult.js";
import {
  mergeBotLinkedKnowledgeWhenRankedEmpty,
  mergePinnedKnowledgeWhenRankedEmpty,
  parseLinkedKnowledgeArticleIdsFromBehavior,
  rankedKnowledgeSearch,
  fetchProactiveKnowledgeSystemAppendix,
} from "./knowledgeRetrieval.js";
import { isAgentKbDebugEnabled, logAgentKbDebug } from "./agentKnowledgeDebugLog.js";
import {
  buildInteractionBudgetPromptAppendixForConversation,
  parseInteractionLimitFromBehavior,
  interactionLimitAppliesToInbox,
} from "./interactionBudget.js";
import { generateWebchatLinkForConversation } from "./webchatSession.js";
import {
  buildKnowledgeSearchQuery,
  knowledgeContentCoversQuery,
  resolveKnowledgeSearchSkip,
  shouldSkipKnowledgeSearchForTurn,
  userMessageLooksLikeKnowledgeSeekingQuery,
  type KnowledgeConversationTurn,
} from "./knowledgeQueryEnrichment.js";
import {
  buildKnowledgeSearchSkipHint,
  parseKnowledgeSearchSkipFromBehavior,
} from "./knowledgeSearchSkipConfig.js";
import {
  buildCompletionSafeFallbackReply,
  buildPostGateSafeFallbackReply,
  completionToolSatisfiedThisTurn,
  confirmationGateSatisfiedThisTurn,
  findForbiddenPairViolation,
  formatTurnPolicyForSupervisor,
  toolAliasesToOmitFromCatalog,
  toolNameMatchesOmitAlias,
  toolsMatchAlias,
  turnPolicyPreExecBlockReason,
  turnPolicyPreExecBlockReasonForTurn,
  validateToolOutcomesAgainstTurnPolicy,
} from "./agent-engine/validators/turnPolicyParser.js";
import { capabilityPreExecBlockReason, buildCapabilityGraph } from "./agent-engine/eil/CapabilityGraph.js";
import { factsFromFlowSlots } from "./agent-engine/eil/FactsEngine.js";
import { playbookTextFromBehavior } from "./agent-engine/validators/requiredToolNamesParser.js";
import {
  formatExecutionContractForSupervisor,
  executionContractViolationAlerts,
} from "./agent-engine/core/executionContractFormat.js";
import { UnifiedSpineSession, resolveUnifiedSpineMode } from "./agent-engine/runtime/UnifiedSpineBridge.js";
import { appendPackedLlmContext, gateLlmToolCall } from "./agent-engine/runtime/LlmRuntimeBridge.js";
import {
  resolveSpineBoundTurnContext,
  type SpineTurnContextBindingsOpts,
} from "./agent-engine/runtime/spineTurnContextBindings.js";
import { invokeLlmTextGeneration } from "./agent-engine/runtime/LlmTurnAdapter.js";
import type { AgentRuntimeExecuteInput } from "./agent-engine/types.js";
import {
  appendSessionSatisfiedToolName,
  applyConfirmationPhaseTransitions,
  priorToolOutcomesFromSession,
  readSessionSatisfiedToolNames,
} from "./agent-engine/core/sessionToolOutcomes.js";
import {
  readLastAssistantPreview,
  assistantIsCompanionOptInPrompt,
  isCompanionRegistrationDeclined,
  assistantIsTitularMirrorConfirm,
  assistantIsQuoteAvailabilityConfirm,
  assistantIsQuoteOptionsList,
  isShortAffirmativeConfirmation,
  guestSelectedQuoteOption,
  guestAsksQuoteCategoryInfo,
  readPartySize,
} from "./agent-engine/core/confirmationTurnGuards.js";
import { formatScheduledToolsSystemAppendix, shouldRunToolScheduler } from "./agent-engine/scheduler/TurnToolScheduler.js";
import { invokeScheduledTools } from "./agent-engine/scheduler/invokeScheduledTools.js";
import {
  mergeQuoteFlowSlotsFromConversation,
  stripCallHumanFromSatisfiedNames,
} from "./agent-engine/quote/quoteFlowSlots.js";
import { shouldRequireCallHumanThisTurn } from "./agent-engine/escalation/escalationTurnDetection.js";
import {
  buildCallHumanRescueReason,
  callHumanSucceededInOutcomes,
  isEscalationHandoffSynthesizerReason,
  shouldInvokeCallHumanRescue,
} from "./agent-engine/escalation/escalationHandoffRescue.js";
import {
  analyzePromisedHandoffGap,
  buildPromisedHandoffRescueReason,
} from "./agent-engine/escalation/promisedHandoffEnforcement.js";
import {
  resolveEstablishmentInConversation,
  shouldRequireCallHumanAfterNfConfirmation,
  unitKbTurnNeedsEstablishmentCollection,
} from "./unitKnowledgeFlow.js";
import {
  applyKnowledgeGroundingRescue,
  buildUnitKbCollectionGuardAppendix,
  filterKnowledgeSnippetsForEstablishment,
} from "./knowledgeReplyGrounding.js";
import { isKnowledgeGapSynthesizerReason } from "./knowledgeGapHandoff.js";
import { messageLooksLikeQuoteDiscountObjection } from "./agent-engine/quote/quoteAvailabilityReply.js";
import {
  ensureDeliveringReply,
  buildModeloS9TravelFormTemplateFromToolOutcomes,
  buildModeloS4cCompanionOptIn,
  replyLooksLikeModeloS9,
  extractReservationDisplayFields,
  quoteOptionsCatalogSlotPatchFromAvailabilityOutcome,
} from "./agent-engine/reply/ReplySynthesizer.js";
import { sanitizeOutboundLinksInReply } from "./agent-engine/reply/ReplyQuality.js";
import { buildDeterministicReplyFromToolOutcomes } from "./agent-engine/reply/DeterministicReplyFromTools.js";
import {
  readEmbraturReferenceCatalogFromFlowSlots,
  buildModeloS9TemplateFromCatalog,
} from "./agent-engine/checkin/embraturReferenceCatalog.js";
import {
  hasCompleteEmbraturFields,
  mergeReferenceOutcomeIntoFlowSlots,
  resolveEmbraturSlotsForTravelForm,
  travelFormTextFromFlowSlots,
} from "./agent-engine/checkin/embraturReferenceResolver.js";
import {
  buildEmbraturIncompleteToolError,
  EMBRATUR_RESOLUTION_PENDING_SLOT,
  isCheckInCompletionToolName,
} from "./agent-engine/checkin/embraturRuntimeGuards.js";
import { extractHttpToolFailureFromWrapper } from "./agent-engine/checkin/toolOutcomeParsing.js";
import { messageLooksLikePostGateFormData } from "./agent-engine/core/confirmationTurnGuards.js";
import {
  isCompletionReady,
  SESSION_COMPLETION_READY_KEY,
} from "./agent-engine/core/sessionToolOutcomes.js";
import {
  hasSubstantiveAgentReplyToCustomer,
  isLikelyStallOnlyReply,
  isNonDeliveringAgentReply,
  buildRuntimeOwnedReplyGuardAppendix,
} from "./agentReplyQuality.js";
export { userMessageLooksLikeKnowledgeSeekingQuery, shouldSkipKnowledgeSearchForTurn } from "./knowledgeQueryEnrichment.js";
export {
  hasSubstantiveAgentReplyToCustomer,
  isLikelyStallOnlyReply,
  isNonDeliveringAgentReply,
  buildRuntimeOwnedReplyGuardAppendix,
} from "./agentReplyQuality.js";
export {
  parseKnowledgeSearchSkipFromBehavior,
  buildKnowledgeSearchSkipHint,
  DEFAULT_KNOWLEDGE_SEARCH_SKIP_HINT,
} from "./knowledgeSearchSkipConfig.js";
export type { KnowledgeSearchSkipConfig } from "./knowledgeSearchSkipConfig.js";
import { buildNativeAgentMessageWhere, flowSlotsConflictWithUserIdentity, resolveNativeAgentHistoryTurns, shouldIsolateHistoryForConnectedTools } from "./agentConversationHistory.js";
import {
  AgentRuntimeFactory,
  evaluateStrictModeGate,
  executeViaAgentEngineWithResult,
  MemoryEngineService,
  buildMemoryLoadedObservability,
  logMemoryEvents,
  parseAgentEngineConfig,
  parseMemoryEngineConfig,
  parseKnowledgeEngineConfig,
  resolveKnowledgeEngineConfig,
  shouldUseKnowledgeEngineRuntime,
  KnowledgeEngineService,
  logKnowledgeEvents,
} from "./agent-engine/index.js";
import { publishGraphEvent } from "./agent-engine/observability/AgentGraphEventBus.js";
import { createClientOutboundTokenStream } from "./clientOutboundTokenStream.js";
import {
  buildFollowUpCampaignPromptBlock,
  buildIsolatedNativeFlowStatePromptBlock,
  buildNativeFlowStatePromptBlock,
  extractFlowSlotsFromToolExchange,
  loadAutomationConversationContext,
  mergeFlowSlotsAutomationContext,
  mergeNativeToolRoundAutomationContext,
  replaceFlowSlotsAutomationContext,
  type AutomationFlowSlots,
} from "./automationConversationContextLib.js";
import { assignTagsToConversationContact } from "./assignContactTags.js";
import {
  callHumanForConversationForOrg,
  transferConversationToTeamForOrg,
} from "./conversationNativeToolActions.js";
import type { AutomationExecutionLogPort } from "./automationExecutionLog.js";
import { applyAgentPlaybookToSystemInstructions } from "./agentPlaybook.js";
import {
  buildNativeAgentHttpToolRuntimeContext,
  openAiFunctionNameForAutomationTool,
  openAiToolDefinitionForAutomationTool,
  parseAutomationToolIdFromOpenAiName,
  runAutomationHttpLikeTool,
  type AutomationHttpToolRow,
} from "./automationHttpToolExecute.js";
import { isAgentExecutableAutomationTool, runGoogleCalendarTool } from "./googleCalendarToolExecute.js";
import { runCalComTool } from "./calComToolExecute.js";
import { isMercadoPagoAutomationTool, runMercadoPagoTool } from "./mercadoPagoToolExecute.js";
import { isStripeAutomationTool, runStripeTool } from "./stripeToolExecute.js";
import { AUDIO_TRANSCRIPTION_PREFIX } from "./audioTranscription.js";
import { IMAGE_TRANSCRIPTION_PREFIX } from "./imageTranscription.js";
import {
  mergeInstructionFallbacksIntoSystemPrompt,
  parseInstructionFallbacks,
  type InstructionFallback,
} from "./instructionFallbacks.js";
import { deliverOutboundWhatsAppMessage } from "./outboundMessage.js";
import { analyzeLiveExecutionQuality } from "./automationExecutionQuality.js";

const DEFAULT_TOOL_CALL_NOTIFY_MESSAGE = "Um momento, estou a consultar isso para si…";

/** Tempo máximo por pedido LLM do agente nativo (várias rondas de tools + HTTP externo). */
const NATIVE_AGENT_LLM_TIMEOUT_MS = 90_000;

export type NativeAgentCoreResult = {
  reply: string;
  toolOutcomes: Array<{
    name: string;
    ok: boolean;
    preview: string;
    /** Payload estruturado para Facts Engine (EIL). */
    structuredPayload?: unknown;
  }>;
  kbMeta: { hasUsefulExcerpts: boolean; coversQuery: boolean };
  llmSupervisorApproved?: boolean | null;
  llmSupervisorSummary?: string;
  /** Resposta já entregue em chunks ao contacto (streaming outbound). */
  clientStreamDelivered?: boolean;
};

const EMPTY_NATIVE_CORE_RESULT: NativeAgentCoreResult = {
  reply: "",
  toolOutcomes: [],
  kbMeta: { hasUsefulExcerpts: false, coversQuery: false },
};

function mergeEmbraturReferenceCatalogIntoFlowSlots(
  slots: AutomationFlowSlots,
  outcome: { name: string; ok?: boolean; preview?: string; structuredPayload?: unknown },
): AutomationFlowSlots {
  if (outcome.ok === false || !/embratur[-_]?reference/i.test(outcome.name)) return slots;
  const merged = mergeReferenceOutcomeIntoFlowSlots(slots, {
    ok: true,
    preview: outcome.preview,
    structuredPayload: outcome.structuredPayload,
  });
  return merged as AutomationFlowSlots;
}

async function maybeResolveEmbraturFlowSlots(input: {
  organizationId: string;
  bot: Bot;
  conversation: Conversation;
  message: Message;
  log: FastifyBaseLogger;
  behaviorConfig: Record<string, unknown>;
  userMessage: string;
  flowSlots: AutomationFlowSlots;
  kbPrefetchAppendix?: string;
}): Promise<AutomationFlowSlots> {
  const travelText = travelFormTextFromFlowSlots(
    input.flowSlots as Record<string, unknown>,
    input.userMessage,
  );
  if (!travelText) return input.flowSlots;
  if (hasCompleteEmbraturFields(input.flowSlots as Record<string, unknown>)) {
    return {
      ...input.flowSlots,
      [SESSION_COMPLETION_READY_KEY]: true,
      [EMBRATUR_RESOLUTION_PENDING_SLOT]: false,
    };
  }

  const resolved = await resolveEmbraturSlotsForTravelForm({
    userMessage: travelText,
    flowSlots: input.flowSlots,
    invokeReference: async (args) => {
      const result = await invokeSingleNativeAgentTool({
        organizationId: input.organizationId,
        bot: input.bot,
        conversation: input.conversation,
        message: input.message,
        log: input.log,
        behaviorConfig: input.behaviorConfig,
        toolName: "embratur-reference",
        args,
        userMessage: input.userMessage,
        kbPrefetchAppendix: input.kbPrefetchAppendix,
      });
      const parsed = parseToolCallOutcomeFromJson(result.outcomeName, result.rawJson);
      return {
        ok: parsed.ok,
        responseText: parsed.preview,
        structuredPayload: parsed.structuredPayload,
      };
    },
  });

  if (Object.keys(resolved).length === 0) return input.flowSlots;
  const merged = { ...input.flowSlots, ...resolved } as AutomationFlowSlots;
  if (hasCompleteEmbraturFields(merged as Record<string, unknown>)) {
    merged[SESSION_COMPLETION_READY_KEY] = true;
    merged[EMBRATUR_RESOLUTION_PENDING_SLOT] = false;
  } else {
    merged[EMBRATUR_RESOLUTION_PENDING_SLOT] = true;
    merged[SESSION_COMPLETION_READY_KEY] = false;
  }
  return merged;
}

function sessionHasEmbraturReference(
  toolOutcomes: Array<{ name: string; ok?: boolean }>,
  flowSlots: AutomationFlowSlots,
): boolean {
  if (toolOutcomes.some((t) => t.ok !== false && /embratur[-_]?reference/i.test(t.name))) {
    return true;
  }
  return readSessionSatisfiedToolNames(flowSlots).some((t) => /embratur[-_]?reference/i.test(t));
}

function nativeAgentLlmAbortSignal(): AbortSignal {
  return AbortSignal.timeout(NATIVE_AGENT_LLM_TIMEOUT_MS);
}

export function parseIsolateHistoryForToolsFromBehavior(behaviorConfig: unknown): boolean {
  if (!behaviorConfig || typeof behaviorConfig !== "object") return false;
  return (behaviorConfig as Record<string, unknown>).isolateHistoryForTools === true;
}

export function parseAgentSupervisorFromBehavior(behaviorConfig: unknown): { enabled: boolean } {
  if (!behaviorConfig || typeof behaviorConfig !== "object") return { enabled: false };
  const raw = (behaviorConfig as Record<string, unknown>).agentSupervisor;
  if (!raw || typeof raw !== "object") return { enabled: false };
  return { enabled: (raw as Record<string, unknown>).enabled === true };
}

export function parseToolCallNotifyFromBehavior(behaviorConfig: unknown): {
  enabled: boolean;
  message: string;
  /** `null` = perfis antigos (avisar em qualquer ferramenta). */
  selectedTools: string[] | null;
  /** Após tools, garante que o cliente recebe resposta substantiva com o resultado (não só aviso inicial). */
  ensureResultDelivered: boolean;
  /** Mensagens opcionais por chave de selecção (`native:…` / `custom:uuid`). Vazio = usar `message`. */
  toolMessages: Record<string, string>;
  /**
   * Entrega forçada inteligente (stall/vazio → sintetizar a partir das tools / KB).
   * Default `true` quando o campo não existe — preserva o comportamento actual.
   */
  forceDeliveryEnabled: boolean;
  /**
   * Tools elegíveis para entrega forçada (`native:…` / `custom:…`).
   * `null` = todas; `[]` = nenhuma; lista = apenas essas.
   */
  forceDeliveryTools: string[] | null;
  /**
   * Resgate da base de conhecimento em stall (só perguntas de conhecimento).
   * Default `true` quando o campo não existe.
   */
  forceKnowledgeRescue: boolean;
} {
  const fallback = {
    enabled: false,
    message: DEFAULT_TOOL_CALL_NOTIFY_MESSAGE,
    selectedTools: [] as string[],
    ensureResultDelivered: false,
    toolMessages: {} as Record<string, string>,
    forceDeliveryEnabled: true,
    forceDeliveryTools: null as string[] | null,
    forceKnowledgeRescue: true,
  };
  if (!behaviorConfig || typeof behaviorConfig !== "object") return fallback;
  const raw = (behaviorConfig as Record<string, unknown>).toolCallNotify;
  if (!raw || typeof raw !== "object") return fallback;
  const o = raw as Record<string, unknown>;
  const message =
    typeof o.message === "string" && o.message.trim()
      ? o.message.trim().slice(0, 500)
      : DEFAULT_TOOL_CALL_NOTIFY_MESSAGE;
  let selectedTools: string[] | null = null;
  if ("selectedTools" in o) {
    selectedTools = Array.isArray(o.selectedTools)
      ? o.selectedTools.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
  }
  const toolMessages: Record<string, string> = {};
  const rawMsgs = o.toolMessages;
  if (rawMsgs && typeof rawMsgs === "object" && !Array.isArray(rawMsgs)) {
    for (const [k, v] of Object.entries(rawMsgs as Record<string, unknown>)) {
      const key = k.trim();
      if (!key || typeof v !== "string") continue;
      const msg = v.trim().slice(0, 500);
      if (msg) toolMessages[key] = msg;
    }
  }
  let forceDeliveryTools: string[] | null = null;
  if ("forceDeliveryTools" in o) {
    forceDeliveryTools = Array.isArray(o.forceDeliveryTools)
      ? o.forceDeliveryTools.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
  }
  return {
    enabled: o.enabled === true,
    message,
    selectedTools,
    ensureResultDelivered: o.ensureResultDelivered === true,
    toolMessages,
    forceDeliveryEnabled: o.forceDeliveryEnabled !== false,
    forceDeliveryTools,
    forceKnowledgeRescue: o.forceKnowledgeRescue !== false,
  };
}

export type NativeToolRoundOutcome = {
  name: string;
  ok: boolean;
  preview: string;
  monitored: boolean;
  /** JSON estruturado do resultado (para EIL Facts Engine). */
  structuredPayload?: unknown;
};

function extractStructuredPayloadFromToolOut(parsed: Record<string, unknown>, out: string): unknown {
  const bodyPreview = parsed.bodyPreview;
  if (typeof bodyPreview === "string" && bodyPreview.trim()) {
    const t = bodyPreview.trim();
    if (t.startsWith("{") || t.startsWith("[")) {
      try {
        const inner = JSON.parse(t) as unknown;
        // Preferir objecto com factos de reserva (data/stay) quando o wrapper é meta.
        if (inner && typeof inner === "object" && !Array.isArray(inner)) {
          const ir = inner as Record<string, unknown>;
          if (ir.data != null || ir.stay != null || ir.reservation != null || ir.checkinDate != null) {
            return inner;
          }
        }
        return inner;
      } catch {
        /* fall through — bodyPreview pode estar truncado */
      }
    }
  }
  for (const key of ["data", "result", "body", "payload", "response"]) {
    if (parsed[key] != null && typeof parsed[key] === "object") return parsed[key];
  }
  // Drop meta keys; keep rest as payload when useful
  const { ok: _ok, found: _f, skipped: _s, error: _e, bodyPreview: _bp, reason: _r, message: _m, ...rest } =
    parsed;
  if (Object.keys(rest).length > 0) return rest;
  try {
    return JSON.parse(out);
  } catch {
    return undefined;
  }
}

export function parseToolCallOutcomeFromJson(name: string, out: string): Omit<NativeToolRoundOutcome, "monitored"> {
  try {
    const parsed = JSON.parse(out) as {
      ok?: boolean;
      found?: boolean;
      skipped?: boolean;
      bodyPreview?: string;
      error?: string | null;
    } & Record<string, unknown>;
    const preview =
      (typeof parsed.bodyPreview === "string" && parsed.bodyPreview.trim()) ||
      (typeof parsed.error === "string" && parsed.error.trim()) ||
      out.slice(0, 400);
    const ok =
      !extractHttpToolFailureFromWrapper(parsed) &&
      (parsed.ok === true ||
        parsed.found === true ||
        (parsed.skipped === true && parsed.ok !== false));
    const structuredPayload = extractStructuredPayloadFromToolOut(parsed, out);
    return { name, ok, preview: preview.slice(0, 500), structuredPayload };
  } catch {
    return { name, ok: out.trim().length > 0 && !/error|failed|falhou/i.test(out), preview: out.slice(0, 500) };
  }
}

/** Ferramentas monitorizadas foram invocadas mas a resposta final não entrega resultado ao cliente. */
export function shouldEnsureToolResultFollowUp(input: {
  ensureResultDelivered: boolean;
  toolOutcomes: NativeToolRoundOutcome[];
  replyText: string;
}): boolean {
  if (!input.ensureResultDelivered) return false;
  const monitored = input.toolOutcomes.filter((t) => t.monitored);
  if (monitored.length === 0) return false;
  return !hasSubstantiveAgentReplyToCustomer(input.replyText);
}

/**
 * Quando o modelo falha (ex. 429) depois de tools já executadas, ainda assim o contacto
 * precisa de uma mensagem — mesmo sem `ensureResultDelivered` ou LLM de reforço.
 * Tools só de KB são tratadas por `shouldForceKnowledgeDelivery`.
 */
export function scopeForceDeliveryToolOutcomes(
  toolOutcomes: NativeToolRoundOutcome[],
  forceDeliveryTools: string[] | null | undefined,
): NativeToolRoundOutcome[] {
  if (forceDeliveryTools == null) {
    return toolOutcomes.filter((t) => t.name !== "buscar_conhecimento");
  }
  if (forceDeliveryTools.length === 0) return [];
  return toolOutcomes.filter((t) => {
    if (t.name === "buscar_conhecimento") return false;
    const sel = toolCallNotifySelectionKey(t.name);
    return Boolean(sel && forceDeliveryTools.includes(sel));
  });
}

export function shouldForceDeliveryAfterTools(input: {
  toolOutcomes: NativeToolRoundOutcome[];
  replyText: string;
  /** Default true (omitido = comportamento legado). */
  forceDeliveryEnabled?: boolean;
  /** `null`/omitido = todas; lista = filtrar por chave de selecção. */
  forceDeliveryTools?: string[] | null;
}): boolean {
  if (input.forceDeliveryEnabled === false) return false;
  const actionable = scopeForceDeliveryToolOutcomes(input.toolOutcomes, input.forceDeliveryTools);
  if (actionable.length === 0) return false;
  return !hasSubstantiveAgentReplyToCustomer(input.replyText);
}

export { buildDeterministicReplyFromToolOutcomes } from "./agent-engine/reply/DeterministicReplyFromTools.js";

const OPENAI_FUNCTION_TO_NOTIFY_KEY: Record<string, string> = {
  buscar_conhecimento: "native:knowledge_search",
  listar_equipas: "native:list_teams",
  transfer_to_team: "native:transfer_to_team",
  call_human: "native:call_human",
  set_conversation_status: "native:set_conversation_status",
  listar_etiquetas: "native:assign_contact_tags",
  atribuir_etiquetas: "native:assign_contact_tags",
};

export function toolCallNotifySelectionKey(functionName: string): string | null {
  const customId = parseAutomationToolIdFromOpenAiName(functionName);
  if (customId) return `custom:${customId}`;
  return OPENAI_FUNCTION_TO_NOTIFY_KEY[functionName] ?? null;
}

export function shouldNotifyBeforeToolCall(
  functionName: string,
  config: { enabled: boolean; selectedTools: string[] | null },
): boolean {
  if (!config.enabled) return false;
  const key = toolCallNotifySelectionKey(functionName);
  if (!key) return false;
  if (config.selectedTools === null) return true;
  const selected = config.selectedTools;
  if (selected.includes(key)) return true;
  if (key === "native:transfer_to_team" && selected.includes("native:assign_team_to_conversation")) {
    return true;
  }
  return false;
}

/** Texto intermédio quando o modelo invoca ferramentas sem resposta final ao cliente. */
export function resolveToolCallInterimMessage(
  assistantContent: string | null,
  configuredMessage: string,
): string {
  const assistantTrim = (assistantContent ?? "").trim();
  if (assistantTrim) return assistantTrim;
  return configuredMessage;
}

/**
 * Resolve a mensagem de aviso: texto do modelo → mensagem específica da 1.ª tool marcada → mensagem global.
 */
export function resolveToolCallNotifyBody(input: {
  assistantContent: string | null;
  toolNames: string[];
  defaultMessage: string;
  toolMessages: Record<string, string>;
}): string {
  const assistantTrim = (input.assistantContent ?? "").trim();
  if (assistantTrim) return assistantTrim;
  for (const name of input.toolNames) {
    const key = toolCallNotifySelectionKey(name);
    if (!key) continue;
    const perTool = input.toolMessages[key]?.trim();
    if (perTool) return perTool.slice(0, 500);
  }
  const globalMsg = input.defaultMessage.trim();
  return globalMsg || DEFAULT_TOOL_CALL_NOTIFY_MESSAGE;
}

async function sendToolCallInterimNotify(input: {
  organizationId: string;
  botId: string;
  conversationId: string;
  contactId: string;
  body: string;
  log: FastifyBaseLogger;
  executionLog?: AutomationExecutionLogPort | null;
  toolNames: string[];
  round: number;
  usedAgentStallText: boolean;
}): Promise<void> {
  const tlog = input.executionLog?.child("tools");
  try {
    await deliverOutboundWhatsAppMessage({
      organizationId: input.organizationId,
      data: {
        contactId: input.contactId,
        conversationId: input.conversationId,
        type: "TEXT",
        body: input.body,
      },
      actor: { kind: "agent_bot", botId: input.botId },
      log: input.log,
      newConversation: { status: "PENDING", assignedToId: null },
    });
    tlog?.info(
      { id: "interim_notify", name: "Aviso intermédio" },
      "Mensagem enviada ao contacto — agente invocou ferramenta sem resposta final",
      {
        output: {
          round: input.round,
          toolNames: input.toolNames.slice(0, 8),
          usedAgentStallText: input.usedAgentStallText,
          messagePreview: input.body.slice(0, 240),
        },
      },
    );
  } catch (err) {
    input.log.warn({ err, botId: input.botId, toolNames: input.toolNames }, "tool call interim notify failed");
    tlog?.warn(
      { id: "interim_notify", name: "Aviso intermédio" },
      "Falha ao enviar aviso intermédio",
      { stack: err instanceof Error ? err.stack : undefined },
    );
  }
}

export function knowledgeToolFoundUsefulExcerpts(
  toolOutcomes: NativeToolRoundOutcome[],
  query?: string,
): boolean {
  const q = query?.trim() ?? "";
  return toolOutcomes.some((t) => {
    if (t.name !== "buscar_conhecimento") return false;
    if (!buscarConhecimentoPreviewHasArticles(t.preview)) {
      if (!(t.ok && /"found"\s*:\s*true/i.test(t.preview))) return false;
      if (!q) return false;
    }
    if (!q) return buscarConhecimentoPreviewHasArticles(t.preview);
    const plain = buscarConhecimentoPreviewToPlainText(t.preview);
    return knowledgeContentCoversQuery(plain, q);
  });
}

function hasNonKnowledgeToolsThisTurn(toolOutcomes: NativeToolRoundOutcome[]): boolean {
  return toolOutcomes.some((t) => t.name !== "buscar_conhecimento");
}

/**
 * Quando resgatar com KB (augment / entrega forçada).
 * Nunca despejar appendix proactivo sobre um turno de tools HTTP/fluxo (ex.: CPF → found:false).
 */
export function shouldForceKnowledgeDelivery(input: {
  replyText: string;
  kbHasUsefulExcerpts: boolean;
  kbCoversQuery?: boolean;
  toolOutcomes: NativeToolRoundOutcome[];
  configuredStallMessages?: string[];
  userMessage?: string;
  /** Master switch — default true. */
  forceDeliveryEnabled?: boolean;
  /** Resgate KB — default true. */
  forceKnowledgeRescue?: boolean;
}): boolean {
  if (input.forceDeliveryEnabled === false) return false;
  if (input.forceKnowledgeRescue === false) return false;

  const stallOnly = isNonDeliveringAgentReply(input.replyText, input.configuredStallMessages);
  const kbDeflect = isLikelyKbDeflectionOnlyReply(input.replyText);
  if (!stallOnly && !kbDeflect) return false;

  const userQuery = input.userMessage?.trim() ?? "";
  const kbToolOk = knowledgeToolFoundUsefulExcerpts(input.toolOutcomes, userQuery);
  const nonKb = hasNonKnowledgeToolsThisTurn(input.toolOutcomes);
  const seeking = userMessageLooksLikeKnowledgeSeekingQuery(userQuery);

  // Turno de automação/HTTP: «não encontrei» pode ser correcto (found:false) — não substituir por artigos da KB.
  if (nonKb) {
    return kbToolOk && stallOnly;
  }

  // Appendix proactivo: só resgatar se os excertos realmente cobrem a pergunta.
  if (input.kbHasUsefulExcerpts && input.kbCoversQuery) {
    return seeking || kbToolOk;
  }
  return kbToolOk;
}

/** Prefixo da entrega determinística KB — usado para não auto-aprovar dumps incorrectos. */
export const FORCED_KB_REPLY_PREFIX_RE = /^encontrei isto na nossa base de conhecimento/i;

const OUTBOUND_MAX_CHARS = 4000;

/** Evita enviar JSON/código bruto de tools ao contacto. */
export function sanitizeOutboundAgentReply(text: string): string {
  let t = text.trim();
  if (!t) return t;
  t = t.replace(/```[\s\S]*?```/g, "").trim();
  // KB dumps e payloads HTTP (check-in, etc.) — nunca enviar JSON cru ao contacto.
  if (
    /^\s*[\[{]/.test(t) &&
    /"(found|articles|ok|error|tool|message|data|statusCode|bodyPreview|checkin)"\s*:/i.test(t)
  ) {
    if (/check-in\s+realizado|validatedCheckin|hasCheckinApproved/i.test(t)) {
      return "Seu check-in foi concluído com sucesso! Em seguida envio Wi-Fi, endereço e acessos da estadia.";
    }
    return (
      "Obrigado pela sua mensagem. Não consegui formatar a resposta automaticamente — " +
      "pode repetir a pergunta com um pouco mais de detalhe?"
    );
  }
  if (FORCED_KB_REPLY_PREFIX_RE.test(t)) {
    t = t.replace(FORCED_KB_REPLY_PREFIX_RE, "Com base na nossa base de conhecimento:\n\n");
  }
  t = sanitizeOutboundLinksInReply(t);
  return t.length > OUTBOUND_MAX_CHARS ? `${t.slice(0, OUTBOUND_MAX_CHARS)}…` : t;
}

function extractSnippetsFromKnowledgeToolPreview(preview: string): string[] {
  const parsed = parseBuscarConhecimentoPreview(preview);
  if (!parsed?.found || !Array.isArray(parsed.articles)) return [];
  const snippets: string[] = [];
  for (const a of parsed.articles.slice(0, 2)) {
    const title = typeof a.title === "string" ? a.title.trim() : "";
    const excerpt = typeof a.excerpt === "string" ? a.excerpt.trim() : "";
    if (!excerpt) continue;
    snippets.push((title ? `${title}\n` : "") + excerpt.slice(0, 900));
  }
  return snippets;
}

function extractSnippetsFromProactiveAppendix(appendix: string): string[] {
  if (!kbAppendixHasRetrievedExcerpts(appendix)) return [];
  const withoutFooter = stripProactiveKnowledgeAppendixShell(appendix);
  const parts = withoutFooter.split(/\*\*\d+\.\s+/).slice(1);
  const snippets: string[] = [];
  for (const part of parts.slice(0, 2)) {
    const cleaned = part.replace(/\*\*/g, "").trim().slice(0, 900);
    if (cleaned.length >= 40) snippets.push(cleaned);
  }
  return snippets;
}

/**
 * Última linha sem novo LLM: monta resposta a partir de appendix / resultado de buscar_conhecimento.
 * Evita enviar «Só um momento» quando a KB já tem factos.
 */
export function buildDeterministicReplyFromKnowledge(input: {
  userMessage: string;
  proactiveAppendix?: string;
  toolOutcomes?: NativeToolRoundOutcome[];
  establishmentName?: string | null;
}): string {
  const snippets: string[] = [];
  for (const t of input.toolOutcomes ?? []) {
    if (t.name !== "buscar_conhecimento") continue;
    snippets.push(...extractSnippetsFromKnowledgeToolPreview(t.preview));
    if (snippets.length >= 2) break;
  }
  if (snippets.length === 0 && input.proactiveAppendix) {
    snippets.push(...extractSnippetsFromProactiveAppendix(input.proactiveAppendix));
  }
  let unique = [...new Set(snippets.map((s) => s.trim()).filter(Boolean))].slice(0, 2);
  if (input.establishmentName?.trim()) {
    unique = filterKnowledgeSnippetsForEstablishment(unique, input.establishmentName).slice(0, 2);
  }
  if (unique.length === 0) {
    return (
      "Consultei a base de conhecimento sobre o seu pedido, mas não consegui montar uma resposta clara neste momento. " +
      "Pode reformular a pergunta com um pouco mais de detalhe?"
    );
  }
  return (
    "Encontrei isto na nossa base de conhecimento:\n\n" +
    unique.join("\n\n---\n\n") +
    "\n\nSe precisar de mais algum detalhe, é só dizer."
  ).slice(0, 3500);
}

/** Resposta curta a negar informação quando já injectámos excertos da KB (modelo ignorou o contexto). */
function isLikelyKbDeflectionOnlyReply(text: string): boolean {
  const t = text.trim();
  if (t.length < 10 || t.length > 420) return false;
  if (/[.!?][\s\S]{110,}/.test(t)) return false;
  return /\b(não\s+(tenho|posso|sei|encontrei)\s+(essa\s+)?informa(c|ç)ão|não\s+há\s+informa(c|ç)ão|sem\s+informa(c|ç)ão\s+(sobre|disponível|n(a|ã)o\s+encontrad[ao])|não\s+consigo\s+(aceder|fornecer|confirmar|encontrar|localizar)|não\s+é\s+possível\s+(encontrar|localizar|obter|fornecer)|não\s+foi\s+possível\s+(encontrar|localizar|obter)|não\s+encontrei(\s+na\s+base)?|não\s+temos\s+(es[sa]ta\s+)?informa(c|ç)ão|infelizmente\s+não\s+(tenho|posso|consigo|encontro)|sem\s+dados\s+(sobre|suficientes)|não\s+está\s+disponível|i\s+don'?t\s+have\s+(that|this|the)\s+information|i\s+can'?t\s+find\s+(that|any))\b/i.test(
    t,
  );
}

function llmString(cfg: Record<string, unknown>, key: string): string {
  const v = cfg[key];
  return typeof v === "string" ? v.trim() : "";
}

export type NativeToolsFlags = {
  knowledge_search: boolean;
  transfer_to_team: boolean;
  list_teams: boolean;
  call_human: boolean;
  assign_contact_tags: boolean;
  set_conversation_status: boolean;
  generate_webchat_link: boolean;
};

const defaultNativeTools = (): NativeToolsFlags => ({
  knowledge_search: true,
  transfer_to_team: false,
  list_teams: false,
  call_human: true,
  assign_contact_tags: false,
  set_conversation_status: false,
  generate_webchat_link: false,
});

function applyFallbackNativeToolFlags(
  flags: NativeToolsFlags,
  fallbacks: InstructionFallback[],
): NativeToolsFlags {
  const next = { ...flags };
  for (const fb of fallbacks) {
    if (fb.action === "transfer_human") next.call_human = true;
    if (fb.action === "transfer_team") {
      next.transfer_to_team = true;
      next.list_teams = true;
    }
    if (fb.action === "set_pending") next.set_conversation_status = true;
  }
  return next;
}

function applyConnectedTagNativeToolFlags(flags: NativeToolsFlags, behavior: unknown): NativeToolsFlags {
  const next = { ...flags };
  for (const row of parseConnectedTagsFromBehavior(behavior)) {
    if (!row.enabled) continue;
    const ins = typeof row.agentInstruction === "string" ? row.agentInstruction.trim() : "";
    if (ins) {
      next.assign_contact_tags = true;
      break;
    }
  }
  return next;
}

export function parseNativeToolsFromBehavior(behavior: unknown, inboxId?: string | null): NativeToolsFlags {
  const base = defaultNativeTools();
  if (!behavior || typeof behavior !== "object") return base;
  const b = behavior as Record<string, unknown>;
  const interactionLimit = parseInteractionLimitFromBehavior(behavior);
  const limitActiveForInbox = interactionLimitAppliesToInbox(interactionLimit, inboxId);
  const withWebchat: NativeToolsFlags = {
    ...base,
    generate_webchat_link:
      base.generate_webchat_link ||
      (limitActiveForInbox && interactionLimit.offerWebchatOnLimit),
  };
  const raw = b.nativeTools;
  if (!raw || typeof raw !== "object") return withWebchat;
  const n = raw as Record<string, unknown>;
  const flag = (key: string, def: boolean): boolean => (key in n ? n[key] === true : def);
  const assignOn = flag("assign_team_to_conversation", false);
  const transferOn = flag("transfer_to_team", false);
  /** Web Chat: disponível quando ativado nas tools OU quando o limite pede envio do link. */
  return {
    knowledge_search: flag("knowledge_search", withWebchat.knowledge_search),
    transfer_to_team: assignOn || transferOn,
    list_teams: flag("list_teams", false) || assignOn || transferOn,
    call_human: flag("call_human", withWebchat.call_human),
    assign_contact_tags: flag("assign_contact_tags", withWebchat.assign_contact_tags),
    set_conversation_status: flag("set_conversation_status", withWebchat.set_conversation_status),
    generate_webchat_link:
      flag("generate_webchat_link", withWebchat.generate_webchat_link) ||
      (limitActiveForInbox && interactionLimit.offerWebchatOnLimit),
  };
}

export type AgentConnectedTagRow = {
  tagId: string;
  enabled: boolean;
  agentInstruction?: string;
};

function parseConnectedTagsFromBehavior(behavior: unknown): AgentConnectedTagRow[] {
  if (!behavior || typeof behavior !== "object") return [];
  const raw = (behavior as Record<string, unknown>).connectedTags;
  if (!Array.isArray(raw)) return [];
  const out: AgentConnectedTagRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const tagId = typeof o.tagId === "string" ? o.tagId.trim() : "";
    if (!tagId) continue;
    out.push({
      tagId,
      enabled: o.enabled === true,
      agentInstruction: typeof o.agentInstruction === "string" ? o.agentInstruction : undefined,
    });
  }
  return out;
}

function parseConnectedTagAgentInstructions(behavior: unknown): Map<string, string> {
  const m = new Map<string, string>();
  for (const row of parseConnectedTagsFromBehavior(behavior)) {
    if (!row.enabled) continue;
    const ins = typeof row.agentInstruction === "string" ? row.agentInstruction.trim() : "";
    if (ins) m.set(row.tagId, ins);
  }
  return m;
}

async function resolveAgentAssignableTagIds(
  _organizationId: string,
  behavior: unknown,
): Promise<string[]> {
  return parseConnectedTagsFromBehavior(behavior)
    .filter((x) => x.enabled)
    .map((x) => x.tagId);
}

function formatKnowledgeToolResult(
  ranked: Array<{ article: { id: string; title: string }; excerpt: string; score: number }>,
): string {
  if (!ranked.length) {
    return JSON.stringify({ found: false, message: "Nenhum artigo relevante na base de conhecimento." });
  }
  const items = ranked.slice(0, 6).map((r) => ({
    id: r.article.id,
    title: r.article.title,
    excerpt: r.excerpt,
    score: Math.round(r.score * 1000) / 1000,
  }));
  return JSON.stringify({ found: true, articles: items });
}

function buildOpenAiTools(
  flags: NativeToolsFlags,
  opts?: { omitBuscarConhecimento?: boolean; assignableTagsDescription?: string },
): OpenAiToolDefinition[] {
  const tools: OpenAiToolDefinition[] = [];
  if (flags.knowledge_search && !opts?.omitBuscarConhecimento) {
    tools.push({
      type: "function",
      function: {
        name: "buscar_conhecimento",
        description:
          "Pesquisa na base de conhecimento da organização. OBRIGATÓRIO usar esta função antes de dizer que vai ‘verificar’ ou ‘buscar’ informações factuais (endereços, preços, políticas, horários). Depois responda ao cliente com os dados retornados.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "Consulta em linguagem natural (ex.: endereço da loja)" },
          },
          required: ["query"],
        },
      },
    });
  }
  if (flags.list_teams) {
    tools.push({
      type: "function",
      function: {
        name: "listar_equipas",
        description:
          "Lista equipas (times) da organização com id UUID e nome. Use para descobrir o teamId correto antes de transferir.",
        parameters: { type: "object", properties: {} },
      },
    });
  }
  if (flags.transfer_to_team) {
    tools.push({
      type: "function",
      function: {
        name: "transfer_to_team",
        description:
          "Transfere a conversa para uma equipa humana. O team_id deve ser o UUID exato da equipa (não use números como 1). Se não souber o UUID, chame listar_equipas primeiro.",
        parameters: {
          type: "object",
          properties: {
            team_id: { type: "string", description: "UUID da equipa (ex.: 0727f763-09b4-4aae-acb6-1e25a93b3a1c)" },
            reason: { type: "string", description: "Motivo curto para a equipa (nota interna, não vai ao cliente)" },
          },
          required: ["team_id"],
        },
      },
    });
  }
  if (flags.assign_contact_tags && opts?.assignableTagsDescription?.trim()) {
    const tagDesc = opts.assignableTagsDescription.trim();
    tools.push({
      type: "function",
      function: {
        name: "listar_etiquetas",
        description:
          "Lista etiquetas (tags) que este agente pode atribuir ao contacto da conversa, com id UUID e nome. Use antes de atribuir_etiquetas se precisar confirmar UUIDs.",
        parameters: { type: "object", properties: {} },
      },
    });
    tools.push({
      type: "function",
      function: {
        name: "atribuir_etiquetas",
        description:
          `Atribui etiquetas ao contacto desta conversa quando os critérios do system prompt se aplicarem. Siga as instruções por etiqueta. Só use tag_ids permitidos.\n${tagDesc}`,
        parameters: {
          type: "object",
          properties: {
            tag_ids: {
              type: "array",
              items: { type: "string" },
              description: "Lista de UUIDs de etiquetas (máx. 12)",
            },
            mode: {
              type: "string",
              enum: ["add", "replace"],
              description: "add = acrescenta; replace = substitui todas as etiquetas do contacto",
            },
          },
          required: ["tag_ids"],
        },
      },
    });
  }
  if (flags.call_human) {
    tools.push({
      type: "function",
      function: {
        name: "call_human",
        description:
          "Abre a conversa para atendimento humano (fila de agentes). Use quando o cliente pedir falar com pessoa / atendente. Indique sempre `reason` (motivo curto) para a equipa no painel.",
        parameters: {
          type: "object",
          properties: {
            reason: { type: "string", description: "Motivo da transferência (visível só na equipa, nota interna)" },
            team_id: { type: "string", description: "UUID opcional da equipa para encaminhar" },
          },
        },
      },
    });
  }
  if (flags.generate_webchat_link) {
    tools.push({
      type: "function",
      function: {
        name: "generate_webchat_link",
        description:
          "Gera um link seguro do Web Chat para o cliente continuar ESTA MESMA conversa pelo navegador (mesmo histórico e mesmo atendimento). Use quando fizer sentido oferecer continuidade pelo atendimento online (ex.: conversa longa). NUNCA invente a URL — envie ao cliente exatamente a URL retornada por esta ferramenta.",
        parameters: { type: "object", properties: {} },
      },
    });
  }
  if (flags.set_conversation_status) {
    tools.push({
      type: "function",
      function: {
        name: "set_conversation_status",
        description:
          "Altera o estado da conversa no CRM. Use PENDING quando precisar marcar como pendente (ex.: aguarda resposta interna).",
        parameters: {
          type: "object",
          properties: {
            status: {
              type: "string",
              enum: ["OPEN", "PENDING", "RESOLVED"],
              description: "Novo estado da conversa",
            },
          },
          required: ["status"],
        },
      },
    });
  }
  return tools;
}

async function executeNativeTool(input: {
  name: string;
  argsJson: string;
  organizationId: string;
  botId: string;
  conversationId: string;
  flags: NativeToolsFlags;
  allowedTagIds: string[];
  log: FastifyBaseLogger;
  pinnedArticleIds: string[] | undefined;
  userMessage?: string;
  kbSearchQuery?: string;
  kbHistory?: KnowledgeConversationTurn[];
  knowledgeEngine?: KnowledgeEngineService;
}): Promise<string> {
  const {
    name,
    argsJson,
    organizationId,
    botId,
    conversationId,
    flags,
    allowedTagIds,
    log,
    pinnedArticleIds,
    userMessage,
  } = input;
  let args: Record<string, unknown> = {};
  try {
    const p = JSON.parse(argsJson || "{}");
    if (p && typeof p === "object") args = p as Record<string, unknown>;
  } catch {
    return JSON.stringify({ ok: false, error: "invalid_json_arguments" });
  }

  try {
    if (name === "buscar_conhecimento" && flags.knowledge_search) {
      const rawQuery = typeof args.query === "string" ? args.query.trim() : "";
      const query = buildKnowledgeSearchQuery(
        rawQuery || userMessage || "",
        input.kbHistory ?? [],
      );
      if (!query) return JSON.stringify({ ok: false, error: "missing_query" });
      if (input.knowledgeEngine) {
        const { toolJson } = await input.knowledgeEngine.searchForTool({
          organizationId,
          botId,
          query,
          pinnedArticleIds,
        });
        return toolJson;
      }
      const norm = query.toLowerCase().slice(0, 500);
      let ranked = (
        await rankedKnowledgeSearch({
          organizationId,
          normalizedQuery: norm,
          botId,
          limit: 8,
          debugLog: log,
        })
      ).ranked;
      ranked = await mergePinnedKnowledgeWhenRankedEmpty({
        organizationId,
        ranked,
        pinnedArticleIds,
        debugLog: log,
      });
      ranked = await mergeBotLinkedKnowledgeWhenRankedEmpty({
        organizationId,
        botId,
        ranked,
        debugLog: log,
      });
      ranked = ranked.slice(0, 8);
      return formatKnowledgeToolResult(ranked);
    }

    if (name === "listar_equipas" && flags.list_teams) {
      const teams = await prisma.team.findMany({
        where: { organizationId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 80,
      });
      return JSON.stringify({ ok: true, teams });
    }

    if ((name === "transfer_to_team" || name === "assign_team_to_conversation") && flags.transfer_to_team) {
      const teamIdRaw = args.team_id ?? args.teamId;
      const teamId = typeof teamIdRaw === "string" ? teamIdRaw.trim() : "";
      if (!teamId) return JSON.stringify({ ok: false, error: "missing_team_id_uuid" });
      const reason = typeof args.reason === "string" ? args.reason : null;
      const snippet = (userMessage ?? "").trim();
      const r = await transferConversationToTeamForOrg(prisma, {
        organizationId,
        conversationId,
        teamId,
        reason,
        userMessageSnippet: snippet,
        toolName: name === "assign_team_to_conversation" ? "assign_team_to_conversation" : "transfer_to_team",
        log,
      });
      if (!r.ok) {
        return JSON.stringify({ ok: false, error: r.message });
      }
      return JSON.stringify({
        ok: true,
        teamId: r.payload.teamId,
        teamName: r.payload.teamName,
        message: r.payload.message,
      });
    }

    if (name === "listar_etiquetas" && flags.assign_contact_tags) {
      const ids = allowedTagIds.length ? allowedTagIds : [];
      const tags = ids.length
        ? await prisma.tag.findMany({
            where: { organizationId, id: { in: ids } },
            select: { id: true, name: true, color: true },
            orderBy: { name: "asc" },
          })
        : [];
      return JSON.stringify({ ok: true, tags });
    }

    if (name === "atribuir_etiquetas" && flags.assign_contact_tags) {
      const rawIds = args.tag_ids ?? args.tagIds;
      const tagIds = Array.isArray(rawIds)
        ? rawIds.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean)
        : [];
      if (!tagIds.length) return JSON.stringify({ ok: false, error: "missing_tag_ids" });
      const allowed = new Set(allowedTagIds);
      const filtered = tagIds.filter((id) => allowed.has(id)).slice(0, 12);
      if (!filtered.length) {
        return JSON.stringify({ ok: false, error: "tag_ids_not_allowed_for_agent" });
      }
      const modeRaw = args.mode;
      const mode = modeRaw === "replace" ? "replace" : "add";
      const r = await assignTagsToConversationContact(prisma, {
        organizationId,
        conversationId,
        tagIds: filtered,
        mode,
      });
      if (!r.ok) {
        return JSON.stringify({ ok: false, error: r.error });
      }
      return JSON.stringify({
        ok: true,
        contactId: r.contactId,
        tags: r.tags,
        message: "Etiquetas atribuídas ao contacto da conversa.",
      });
    }

    if (name === "call_human" && flags.call_human) {
      const teamIdRaw = args.team_id ?? args.teamId;
      const teamId =
        typeof teamIdRaw === "string" && teamIdRaw.trim().length >= 32 ? teamIdRaw.trim() : null;
      const reason = typeof args.reason === "string" ? args.reason : null;
      const snippet = (userMessage ?? "").trim();
      const r = await callHumanForConversationForOrg(prisma, {
        organizationId,
        conversationId,
        teamId,
        reason,
        userMessageSnippet: snippet,
        botId,
        log,
      });
      return JSON.stringify({ ok: true, message: r.payload.message });
    }

    if (name === "generate_webchat_link" && flags.generate_webchat_link) {
      const r = await generateWebchatLinkForConversation({
        organizationId,
        conversationId,
        createdBySource: "AGENT",
      });
      if (!r.ok) {
        return JSON.stringify({ ok: false, success: false, error: r.code, message: r.message });
      }
      return JSON.stringify({
        ok: true,
        success: true,
        url: r.url,
        conversation_id: conversationId,
        expires_at: r.session.expiresAt.toISOString(),
        reused: r.reused,
        message:
          "Link seguro do Web Chat gerado. Envie ao cliente exatamente esta URL — a conversa continua no mesmo atendimento.",
      });
    }

    if (name === "set_conversation_status" && flags.set_conversation_status) {
      const statusRaw = args.status ?? args.conversationStatus;
      const status =
        typeof statusRaw === "string" ? statusRaw.trim().toUpperCase() : "";
      if (status !== "OPEN" && status !== "PENDING" && status !== "RESOLVED") {
        return JSON.stringify({ ok: false, error: "invalid_status" });
      }
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { status, updatedAt: new Date() },
      });
      return JSON.stringify({ ok: true, status, message: "Estado da conversa actualizado." });
    }
  } catch (err) {
    log.warn({ err, tool: name }, "native agent tool failed");
    return JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "tool_error" });
  }

  return JSON.stringify({ ok: false, error: "unknown_or_disabled_tool", tool: name });
}

/** Invocação determinística de uma tool (Tool Scheduler — Fase 2). */
export async function invokeSingleNativeAgentTool(input: {
  organizationId: string;
  bot: Bot;
  conversation: Conversation;
  message: Message;
  log: FastifyBaseLogger;
  behaviorConfig: Record<string, unknown>;
  toolName: string;
  args: Record<string, unknown>;
  userMessage: string;
  kbPrefetchAppendix?: string;
}): Promise<{ rawJson: string; outcomeName: string }> {
  const {
    organizationId,
    bot,
    conversation,
    message,
    log,
    behaviorConfig,
    toolName,
    args,
    userMessage,
  } = input;
  const argsJson = JSON.stringify(args);
  const flags = parseNativeToolsFromBehavior(behaviorConfig, input.conversation.inboxId);
  const pinnedArticleIds = parseLinkedKnowledgeArticleIdsFromBehavior(behaviorConfig);

  const nativeHttpCustomToolIds = parseEnabledNativeHttpCustomToolIds(behaviorConfig);
  const customHttpTools: AutomationHttpToolRow[] = (
    await getCachedNativeHttpCustomTools(organizationId, nativeHttpCustomToolIds)
  ).filter((r) => isAgentExecutableAutomationTool(r));

  const httpRow = customHttpTools.find((r) => r.name.trim().toLowerCase() === toolName.trim().toLowerCase());
  if (httpRow) {
    const automationCtx = await loadAutomationConversationContext(conversation.id);
    const contactRow = conversation.contactId
      ? await prisma.contact.findFirst({
          where: { id: conversation.contactId, organizationId },
          select: { id: true, name: true, phone: true, email: true },
        })
      : null;
    let httpToolRuntimeContext = await buildNativeAgentHttpToolRuntimeContext({
      organizationId,
      conversationId: conversation.id,
      lastClearedAt: automationCtx.lastClearedAt,
      message,
      contact: contactRow,
    });
    // Paridade com o path LLM: flowSlots alimentam fillMissingRequiredSchemaFields
    // (sem isto o Tool Scheduler falha schema_validation em check-in / HTTP mutáveis).
    const sessionFlowSlots =
      automationCtx.state.flowSlots && typeof automationCtx.state.flowSlots === "object"
        ? (automationCtx.state.flowSlots as Record<string, unknown>)
        : {};
    if (Object.keys(sessionFlowSlots).length > 0) {
      httpToolRuntimeContext = {
        ...httpToolRuntimeContext,
        flowSlots: sessionFlowSlots,
        conversation: {
          ...((httpToolRuntimeContext.conversation as Record<string, unknown>) ?? {
            id: conversation.id,
          }),
          flowSlots: sessionFlowSlots,
          ...(automationCtx.state.flowStep ? { flowStep: automationCtx.state.flowStep } : {}),
        },
      };
    }
    const exec =
      httpRow.toolType === "GOOGLE_CALENDAR"
        ? await runGoogleCalendarTool({
            tool: httpRow,
            llmArgs: args,
            organizationId,
            botId: bot.id,
            conversationId: conversation.id,
            executionSource: "native_agent",
          })
        : httpRow.toolType === "CAL_COM"
          ? await runCalComTool({
              tool: httpRow,
              llmArgs: args,
              organizationId,
              botId: bot.id,
              conversationId: conversation.id,
              executionSource: "native_agent",
              runtimeSampleContext: httpToolRuntimeContext,
            })
          : isStripeAutomationTool(httpRow)
            ? await runStripeTool({
                tool: httpRow,
                llmArgs: args,
                organizationId,
                botId: bot.id,
                conversationId: conversation.id,
                executionSource: "native_agent",
              })
            : isMercadoPagoAutomationTool(httpRow)
              ? await runMercadoPagoTool({
                  tool: httpRow,
                  llmArgs: args,
                  organizationId,
                  botId: bot.id,
                  conversationId: conversation.id,
                  executionSource: "native_agent",
                })
            : await runAutomationHttpLikeTool({
            tool: httpRow,
            llmArgs: args,
            organizationId,
            botId: bot.id,
            conversationId: conversation.id,
            executionSource: "native_agent",
            runtimeSampleContext: httpToolRuntimeContext,
          });
    return {
      rawJson: JSON.stringify({
        ok: exec.ok,
        statusCode: exec.statusCode,
        bodyPreview: exec.responseText.slice(0, 12_000),
        error: exec.error,
        scheduled: true,
        ...(exec.autoFilledFields?.length
          ? { autoFilledFields: exec.autoFilledFields.slice(0, 20) }
          : {}),
      }),
      outcomeName: httpRow.name.trim(),
    };
  }

  const rawJson = await executeNativeTool({
    name: toolName,
    argsJson,
    organizationId,
    botId: bot.id,
    conversationId: conversation.id,
    flags,
    allowedTagIds: [],
    log,
    pinnedArticleIds,
    userMessage,
  });
  return { rawJson, outcomeName: toolName };
}

/** Ferramentas HTTP/WEBHOOK ligadas ao agente com `runMode` ≠ manual — expostas ao modelo nativo. */
function parseEnabledNativeHttpCustomToolIds(behavior: unknown): string[] {
  if (!behavior || typeof behavior !== "object") return [];
  const raw = (behavior as Record<string, unknown>).connectedTools;
  if (!Array.isArray(raw)) return [];
  const ids: string[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (o.enabled !== true) continue;
    const id = typeof o.toolId === "string" ? o.toolId.trim() : "";
    if (!id) continue;
    if (o.runMode === "manual") continue;
    ids.push(id);
  }
  return ids;
}

/** Limites «Máx. chamadas / conversa» das ferramentas ligadas ao agente (`connectedTools`). */
function parseConnectedToolMaxCalls(behavior: unknown): Map<string, number> {
  const m = new Map<string, number>();
  if (!behavior || typeof behavior !== "object") return m;
  const raw = (behavior as Record<string, unknown>).connectedTools;
  if (!Array.isArray(raw)) return m;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (o.enabled !== true) continue;
    const toolId = typeof o.toolId === "string" ? o.toolId.trim() : "";
    const max =
      typeof o.maxCallsPerConversation === "number" && o.maxCallsPerConversation > 0
        ? Math.floor(o.maxCallsPerConversation)
        : null;
    if (!toolId || max == null) continue;
    m.set(toolId, max);
    m.set(openAiFunctionNameForAutomationTool(toolId), max);
  }
  return m;
}

/** Instruções por `toolId` a partir de `behavior.connectedTools[].agentInstruction`. */
function parseConnectedToolAgentInstructions(behavior: unknown): Map<string, string> {
  const m = new Map<string, string>();
  if (!behavior || typeof behavior !== "object") return m;
  const raw = (behavior as Record<string, unknown>).connectedTools;
  if (!Array.isArray(raw)) return m;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (o.enabled !== true) continue;
    const id = typeof o.toolId === "string" ? o.toolId.trim() : "";
    if (!id) continue;
    const ins = typeof o.agentInstruction === "string" ? o.agentInstruction.trim() : "";
    if (ins) m.set(id, ins);
  }
  return m;
}

async function augmentReplyWithToolOutcomes(params: {
  userMessage: string;
  draftReply: string;
  toolOutcomes: NativeToolRoundOutcome[];
  systemInstructions: string;
  history: PreviewChatTurn[];
  provider: string;
  apiKey: string;
  model: string;
  apiBaseUrl: string;
  temperature: number;
  maxTokens: number;
  signal: AbortSignal;
  log: FastifyBaseLogger;
}): Promise<string> {
  // Prefer monitored; Scheduler pré-executa com monitored=false — usar tools HTTP ok.
  const monitored = params.toolOutcomes.filter((t) => t.monitored && t.ok);
  const actionable =
    monitored.length > 0
      ? monitored
      : params.toolOutcomes.filter((t) => t.ok && t.name !== "buscar_conhecimento");
  if (!actionable.length) return params.draftReply.trim();
  const hasReservationLookup = actionable.some((t) => /consultar[_-]?reserva/i.test(t.name));
  const toolBlock = actionable
    .map((t, i) => `${i + 1}. ${t.name} — ${t.ok ? "ok" : "falhou"}: ${t.preview}`)
    .join("\n");
  const checkInScript = hasReservationLookup
    ? "\nEste turno é check-in/verificar reserva: responda com o **script fixo do playbook (Modelo S1 / Modelo Verificar)** " +
      "usando **apenas** o JSON da tool — hospedagem, datas, N hóspedes, estado do check-in e próximo passo (nacionalidade). " +
      "PROIBIDO inventar formato alternativo ou responder só «vou verificar».\n"
    : "";
  const extra =
    "\n\n[OpenConduit — resultado de ferramentas]\n" +
    "O cliente ainda não recebeu uma resposta substantiva após consultas automáticas.\n" +
    "Use os resultados abaixo para responder de forma clara e completa (mesma língua do cliente).\n" +
    checkInScript +
    "Se alguma ferramenta falhou, explique o que falta ou peça só o necessário.\n" +
    "Não repita apenas «um momento» ou «vou verificar».\n\n" +
    toolBlock;
  try {
    if (isGeminiProvider(params.provider)) {
      const r = await invokeLlmTextGeneration({
        provider: params.provider,
        apiKey: params.apiKey,
        model: params.model,
        apiBaseUrl: params.apiBaseUrl,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        system: params.systemInstructions + extra,
        history: params.history,
        userMessage: params.userMessage,
        signal: params.signal,
      });
      return r.text;
    }
    const r = await invokeLlmTextGeneration({
      provider: params.provider,
      apiKey: params.apiKey,
      model: params.model,
      apiBaseUrl: params.apiBaseUrl,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      system: params.systemInstructions + extra,
      history: params.history,
      userMessage: params.userMessage,
      signal: params.signal,
    });
    return r.text;
  } catch (err) {
    params.log.warn({ err }, "native tool outcome augment failed");
    return params.draftReply.trim();
  }
}

async function augmentStallWithKnowledge(params: {
  organizationId: string;
  botId: string;
  userMessage: string;
  systemInstructions: string;
  history: PreviewChatTurn[];
  provider: string;
  apiKey: string;
  model: string;
  apiBaseUrl: string;
  temperature: number;
  maxTokens: number;
  signal: AbortSignal;
  log: FastifyBaseLogger;
  pinnedArticleIds: string[] | undefined;
  /** Appendix proactivo já calculado — reutiliza só se cobrir a pergunta. */
  proactiveAppendix?: string;
}): Promise<string> {
  const kbHistory: KnowledgeConversationTurn[] = params.history.map((h) => ({
    role: h.role === "assistant" ? "assistant" : "user",
    content: h.content,
  }));
  const searchQuery = buildKnowledgeSearchQuery(params.userMessage, kbHistory);
  const norm = searchQuery.toLowerCase().slice(0, 500);
  if (!norm) return "";
  try {
    let kbBlock = "";
    const proactiveOk =
      params.proactiveAppendix &&
      kbAppendixHasRetrievedExcerpts(params.proactiveAppendix) &&
      knowledgeContentCoversQuery(params.proactiveAppendix, searchQuery);

    if (proactiveOk) {
      kbBlock = params.proactiveAppendix!;
    } else {
      let ranked = (
        await rankedKnowledgeSearch({
          organizationId: params.organizationId,
          normalizedQuery: norm,
          botId: params.botId,
          limit: 6,
          debugLog: params.log,
        })
      ).ranked;
      ranked = await mergePinnedKnowledgeWhenRankedEmpty({
        organizationId: params.organizationId,
        ranked,
        pinnedArticleIds: params.pinnedArticleIds,
        debugLog: params.log,
      });
      ranked = await mergeBotLinkedKnowledgeWhenRankedEmpty({
        organizationId: params.organizationId,
        botId: params.botId,
        ranked,
        debugLog: params.log,
      });
      ranked = ranked.slice(0, 6);
      kbBlock = formatKnowledgeToolResult(ranked);
    }

    const coversQuery = knowledgeContentCoversQuery(kbBlock, searchQuery);
    const extra =
      "\n\n[OpenConduit — correção obrigatória]\n" +
      (coversQuery
        ? "A tua resposta anterior era só espera («um momento» / «vou verificar») ou deflexão sem factos.\n" +
          "Responde AGORA ao cliente com factos concretos dos excertos abaixo.\n" +
          "PROIBIDO responder só com frases de espera («um momento», «aguarde», «vou verificar») sem dados.\n" +
          "Se os excertos não cobrirem a pergunta, diga honestamente o que falta — sem inventar.\n\n"
        : "A tua resposta anterior era só espera ou deflexão.\n" +
          "Os excertos abaixo **não contêm** a informação completa pedida pelo cliente.\n" +
          "Responda APENAS com factos que constem literalmente nos excertos.\n" +
          "Se a informação pedida (ex.: categorias de quartos, preços, políticas) **não aparecer** nos excertos, " +
          "diga claramente que não está disponível na base de conhecimento — **PROIBIDO inventar** nomes, valores ou categorias.\n\n") +
      kbBlock;
    const system = params.systemInstructions + extra;
    // Histórico curto: evita o modelo repetir o stall dos turnos anteriores.
    const shortHistory = params.history.slice(-4);
    let text = "";
    const r = await invokeLlmTextGeneration({
      provider: params.provider,
      apiKey: params.apiKey,
      model: params.model,
      apiBaseUrl: params.apiBaseUrl,
      temperature: Math.min(params.temperature, 0.4),
      maxTokens: params.maxTokens,
      system,
      history: shortHistory,
      userMessage: params.userMessage,
      signal: params.signal,
    });
    text = r.text;
    if (!text || isNonDeliveringAgentReply(text)) return "";
    return text;
  } catch (err) {
    params.log.warn({ err }, "native stall knowledge augment failed");
    return "";
  }
}

/**
 * Gera resposta do agente nativo (tools + correção de “vou verificar” sem retorno).
 * @internal Use `generateNativeAgentReply` — roteia via Agent Engine quando configurado.
 */
async function generateNativeAgentReplyCore(input: {
  organizationId: string;
  bot: Bot;
  conversation: Conversation;
  message: Message;
  log: FastifyBaseLogger;
  /** Opcional: registo de execução (Automação → Execuções) por mensagem inbound. */
  executionLog?: AutomationExecutionLogPort | null;
  /** Test-chat: histórico vindo do cliente em vez da BD. */
  historyOverride?: PreviewChatTurn[];
  /** Contacto da conversa — necessário para aviso pré-ferramenta outbound. */
  contactId?: string;
  /** Evita re-entrada no Agent Engine (OpenNexo / LangGraph executors). */
  skipEngineRoute?: boolean;
  /** Appendix KB pré-carregado pelo grafo LangGraph (parallel prefetch). */
  kbPrefetchAppendix?: string;
  /** Hints do Agent Engine (reply-only retry, etc.). */
  executionHints?: AgentRuntimeExecuteInput["executionHints"];
  /** Texto merged de inbound message batch. */
  userMessageOverride?: string;
  /** IDs das mensagens agrupadas — excluídas do histórico (já no userMessage). */
  batchedMessageIds?: string[];
  /** Tokens LLM partilhados com o caller (LangGraph / outbound stream). */
  onTokenDelta?: (delta: string) => void;
  /** Caller finaliza o stream outbound após o runtime. */
  deferOutboundStreamFinish?: boolean;
}): Promise<NativeAgentCoreResult> {
  const {
    organizationId,
    bot,
    conversation,
    message,
    log,
    executionLog: ex,
    historyOverride,
    contactId,
    userMessageOverride,
    batchedMessageIds,
  } = input;
  if (message.direction !== "INBOUND") return EMPTY_NATIVE_CORE_RESULT;
  const userMessageRaw = (userMessageOverride ?? message.body ?? "").trim();
  const hasInboundMedia =
    Boolean(message.mediaUrl?.trim()) &&
    (message.type === "IMAGE" || message.type === "DOCUMENT" || message.type === "VIDEO");
  if (!userMessageRaw && !hasInboundMedia) return EMPTY_NATIVE_CORE_RESULT;
  const userMessage =
    userMessageRaw ||
    (message.type === "IMAGE"
      ? "[Imagem enviada pelo cliente]"
      : message.type === "DOCUMENT"
        ? "[Documento enviado pelo cliente]"
        : "[Ficheiro enviado pelo cliente]");

  const profileRow = await getCachedAutomationAgentProfile(bot.id, organizationId);
  const profile = profileRow
    ? { llmConfig: profileRow.llmConfig, behaviorConfig: profileRow.behaviorConfig }
    : null;
  if (!profile?.llmConfig || typeof profile.llmConfig !== "object") {
    log.warn({ botId: bot.id }, "Agent bot native fallback skipped: missing automation profile");
    ex?.warn({ id: "profile", name: "Perfil de automação" }, "Perfil em falta — geração abortada");
    if (isAgentKbDebugEnabled()) {
      logAgentKbDebug(log, {
        stage: "nativeAgentReply_skipped",
        reason: "missing_automation_agent_profile",
        botId: bot.id,
        conversationId: conversation.id,
        organizationId,
      });
    }
    return EMPTY_NATIVE_CORE_RESULT;
  }

  const llm = profile.llmConfig as Record<string, unknown>;
  const credentials = await resolveAgentLlmCredentials({
    organizationId,
    llmConfig: llm,
  });
  const { provider, model, apiKey, apiBaseUrl } = credentials;
  if (!apiKey) {
    log.warn(
      { botId: bot.id },
      "Agent bot native fallback skipped: API key not configured (perfil do agente ou OPENAI_API_KEY / OPENAI_PROMPT_PREVIEW_KEY / GEMINI_PROMPT_PREVIEW_KEY no servidor)",
    );
    ex?.warn({ id: "llm_keys", name: "Chaves API" }, "Chave API em falta no perfil ou env do servidor");
    if (isAgentKbDebugEnabled()) {
      logAgentKbDebug(log, {
        stage: "nativeAgentReply_skipped",
        reason: "missing_api_key",
        botId: bot.id,
        conversationId: conversation.id,
        organizationId,
        provider,
      });
    }
    return EMPTY_NATIVE_CORE_RESULT;
  }

  const engineConfig = parseAgentEngineConfig(profile.behaviorConfig);
  const graphThreadId = `${conversation.id}:${message.id}`;
  const outboundStreamingActive =
    config.clientOutboundStreamingAllowed &&
    engineConfig.clientOutboundStreamingEnabled &&
    Boolean(input.contactId);
  const ownsOutboundStream = outboundStreamingActive && !input.onTokenDelta;
  const outboundStream = ownsOutboundStream
    ? createClientOutboundTokenStream({
        organizationId,
        botId: bot.id,
        conversationId: conversation.id,
        contactId: input.contactId!,
        log,
      })
    : null;
  const onTokenDelta =
    input.onTokenDelta ??
    (engineConfig.clientTokenStreamingEnabled || outboundStream
      ? (delta: string) => {
          if (engineConfig.clientTokenStreamingEnabled) {
            publishGraphEvent(graphThreadId, {
              kind: "token",
              at: new Date().toISOString(),
              detail: delta,
            });
          }
          outboundStream?.onTokenDelta(delta);
        }
      : undefined);

  // Motor Padrão (openconduit): loop sandbox + Unified Spine opcional (Fase 2).
  // Outros runtimes (langgraph, crewai, autogen, mastra) passam pela Factory.
  if (!input.skipEngineRoute && engineConfig.runtime !== "openconduit") {
    ensureAgentEngineExecutorRegistered();
    const engineResult = await executeViaAgentEngineWithResult({
      organizationId,
      bot,
      conversation,
      message,
      log,
      executionLog: ex,
      historyOverride,
      contactId,
      engineConfig,
      llmConfig: llm,
      behaviorConfig:
        profile.behaviorConfig && typeof profile.behaviorConfig === "object"
          ? (profile.behaviorConfig as Record<string, unknown>)
          : {},
      onTokenDelta,
      deferOutboundStreamFinish: Boolean(outboundStream),
    });
    let clientStreamDelivered = false;
    if (outboundStream && engineResult.reply.trim()) {
      const finished = await outboundStream.finish();
      clientStreamDelivered = finished.chunkCount > 0;
    }
    return {
      ...EMPTY_NATIVE_CORE_RESULT,
      reply: engineResult.reply,
      toolOutcomes: (engineResult.toolOutcomes ?? []).map((t) => ({
        name: t.name,
        ok: t.ok,
        preview: t.preview,
        structuredPayload: t.structuredPayload,
      })),
      clientStreamDelivered,
    };
  }

  const temperatureRaw = llm.temperature;
  const maxTokensRaw = llm.maxTokens;
  const temperature =
    typeof temperatureRaw === "number" && Number.isFinite(temperatureRaw) ? temperatureRaw : 0.7;
  const maxTokens =
    typeof maxTokensRaw === "number" && Number.isFinite(maxTokensRaw) ? Math.trunc(maxTokensRaw) : 1024;
  let systemInstructions =
    llmString(llm, "systemInstructions") ||
    "Você é um agente de atendimento útil, objetivo e cordial. Responda de forma curta e prática.";

  const pbNested = (() => {
    const beh = profile.behaviorConfig;
    if (!beh || typeof beh !== "object") return null;
    const pb = (beh as Record<string, unknown>).promptBuilder;
    return pb && typeof pb === "object" ? (pb as Record<string, unknown>) : null;
  })();
  let instructionFallbacks = parseInstructionFallbacks(pbNested?.instructionFallbacks);
  if (instructionFallbacks.some((f) => f.action === "transfer_team" && f.teamId)) {
    const teamIds = [
      ...new Set(
        instructionFallbacks
          .filter((f) => f.action === "transfer_team" && f.teamId)
          .map((f) => f.teamId as string),
      ),
    ];
    if (teamIds.length > 0) {
      const teamRows = await prisma.team.findMany({
        where: { organizationId, id: { in: teamIds } },
        select: { id: true, name: true },
      });
      const nameById = new Map(teamRows.map((t) => [t.id, t.name]));
      instructionFallbacks = instructionFallbacks.map((f) =>
        f.action === "transfer_team" && f.teamId
          ? { ...f, teamName: nameById.get(f.teamId) ?? f.teamName ?? f.teamId }
          : f,
      );
    }
  }
  systemInstructions = mergeInstructionFallbacksIntoSystemPrompt(systemInstructions, instructionFallbacks);
  systemInstructions = applyAgentPlaybookToSystemInstructions(systemInstructions, pbNested);

  let flags = applyConnectedTagNativeToolFlags(
    applyFallbackNativeToolFlags(
      parseNativeToolsFromBehavior(profile.behaviorConfig, conversation.inboxId),
      instructionFallbacks,
    ),
    profile.behaviorConfig,
  );
  const pinnedArticleIds = parseLinkedKnowledgeArticleIdsFromBehavior(profile.behaviorConfig);
  const toolCallNotify = parseToolCallNotifyFromBehavior(profile.behaviorConfig);
  /** Mensagens de espera do agente (config + default) — nunca válidas como resposta final. */
  const configuredStallMessages = [
    ...new Set(
      [
        toolCallNotify.message,
        DEFAULT_TOOL_CALL_NOTIFY_MESSAGE,
        ...Object.values(toolCallNotify.toolMessages),
      ]
        .map((m) => m.trim())
        .filter((m) => m.length >= 6),
    ),
  ];
  const effectiveContactId = contactId ?? conversation.contactId ?? undefined;
  const sandboxReply = historyOverride != null;
  type PendingToolCallInterim = {
    body: string;
    toolNames: string[];
    round: number;
    usedAgentStallText: boolean;
    sent: boolean;
  };
  const pendingToolCallInterim: { data: PendingToolCallInterim | null } = { data: null };

  const nativeHttpCustomToolIds = parseEnabledNativeHttpCustomToolIds(profile.behaviorConfig);
  const connectedToolMaxCalls = parseConnectedToolMaxCalls(profile.behaviorConfig);
  const behaviorConfigObj =
    profile.behaviorConfig && typeof profile.behaviorConfig === "object"
      ? (profile.behaviorConfig as Record<string, unknown>)
      : {};
  const executionHints = input.executionHints;
  const customHttpTools: AutomationHttpToolRow[] = (
    await getCachedNativeHttpCustomTools(organizationId, nativeHttpCustomToolIds)
  ).filter((r) => isAgentExecutableAutomationTool(r));
  const agentInstructionByToolId = parseConnectedToolAgentInstructions(profile.behaviorConfig);
  const allowedTagIds = flags.assign_contact_tags
    ? await resolveAgentAssignableTagIds(organizationId, profile.behaviorConfig)
    : [];
  let assignableTagsDescription = "";
  if (flags.assign_contact_tags && allowedTagIds.length > 0) {
    const tagRows = await prisma.tag.findMany({
      where: { organizationId, id: { in: allowedTagIds } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    const tagInstr = parseConnectedTagAgentInstructions(profile.behaviorConfig);
    assignableTagsDescription = tagRows
      .map((t) => {
        const ins = tagInstr.get(t.id);
        return ins ? `- ${t.name} (\`${t.id}\`): ${ins}` : `- ${t.name} (\`${t.id}\`)`;
      })
      .join("\n");
  }
  const customToolPreamble =
    customHttpTools.length > 0
      ? "\n- **Ferramentas da organização:** existem funções com nome `oc_tool_` + identificador (APIs HTTP, Google Calendar, etc.). Use-as **antes** de `call_human` ou transferências, quando o pedido do cliente for compatível com o contrato de cada função.\n" +
        "- **Google Calendar (`agendar_google`):** para marcar eventos use a função ligada ao perfil; o parâmetro `calendar_name` deve coincidir com um dos nomes configurados na ferramenta.\n" +
        "- **Várias ferramentas na mesma ronda:** só invoque em paralelo ferramentas independentes. Respeite dependências do fluxo (ex.: concluir um passo antes de outro que precise do resultado).\n" +
        "- **Após ferramentas:** responda sempre ao cliente com o resultado concreto (sucesso, erro ou dados em falta) — não termine só com frases de espera.\n"
      : "";
  const toolRoundOutcomes: NativeToolRoundOutcome[] = [];
  for (const t of executionHints?.preScheduledToolOutcomes ?? []) {
    toolRoundOutcomes.push({
      name: t.name,
      ok: t.ok,
      preview: t.preview,
      monitored: false,
      structuredPayload: t.structuredPayload,
    });
  }
  let knowledgeSearchCallsThisTurn = toolRoundOutcomes.filter((t) => t.name === "buscar_conhecimento").length;

  const automationCtx = await loadAutomationConversationContext(conversation.id);
  const isolateForConnectedToolsEarly = shouldIsolateHistoryForConnectedTools({
    connectedAutoHttpToolCount: customHttpTools.length,
    isolateHistoryEnabled: parseIsolateHistoryForToolsFromBehavior(profile.behaviorConfig),
  });
  const isolateForConnectedTools = isolateForConnectedToolsEarly;

  let kbHistoryForSearch: KnowledgeConversationTurn[] = [];
  if (historyOverride == null && !isolateForConnectedToolsEarly) {
    const kbHistoryRows = await getCachedNativeAgentMessages({
      conversationId: conversation.id,
      excludeMessageId: message.id,
      excludeMessageIds: batchedMessageIds,
      lastClearedAt: automationCtx.lastClearedAt,
      take: 10,
    });
    kbHistoryForSearch = kbHistoryRows
      .map((m) => ({
        role: m.direction === "INBOUND" ? ("user" as const) : ("assistant" as const),
        content: (m.body ?? "").trim(),
      }))
      .filter((m) => m.content.length > 0);
  }
  const kbSearchQuery = buildKnowledgeSearchQuery(userMessage, kbHistoryForSearch);
  const lastAssistantMessage =
    [...kbHistoryForSearch].reverse().find((t) => t.role === "assistant")?.content ?? "";
  const kbSearchSkipCfg = parseKnowledgeSearchSkipFromBehavior(profile.behaviorConfig);
  const reservationLookupScheduled = toolRoundOutcomes.some(
    (t) => t.ok && /consultar[_-]?reserva/i.test(t.name),
  );
  const kbSearchSkipReason = kbSearchSkipCfg.enabled
    ? resolveKnowledgeSearchSkip(userMessage, {
        lastAssistantMessage,
        flowStep: automationCtx.state.flowStep,
        hasFlowSlots: Object.keys(automationCtx.state.flowSlots ?? {}).length > 0,
        lastToolRoundHadHttpTools: Boolean(
          automationCtx.state.lastNativeToolRound?.tools?.some((t) => t.name !== "buscar_conhecimento"),
        ),
        reservationLookupScheduled,
      })
    : null;
  const skipKbSearch = kbSearchSkipReason !== null;
  const kbSearchActive = flags.knowledge_search && !skipKbSearch;
  const toolCallCounts: Record<string, number> = { ...(automationCtx.state.toolCallCounts ?? {}) };

  let kbProactiveAppendix = input.kbPrefetchAppendix?.trim() ?? "";
  const useKnowledgeEngine = shouldUseKnowledgeEngineRuntime(profile.behaviorConfig);
  const knowledgeEngineConfig = useKnowledgeEngine
    ? await resolveKnowledgeEngineConfig(profile.behaviorConfig, {
        organizationId,
        botId: bot.id,
      })
    : parseKnowledgeEngineConfig(profile.behaviorConfig);
  const knowledgeEngine = useKnowledgeEngine
    ? KnowledgeEngineService.fromConfig(knowledgeEngineConfig)
    : null;
  if (kbSearchActive && !kbProactiveAppendix) {
    try {
      if (useKnowledgeEngine && knowledgeEngineConfig.enabled && knowledgeEngine) {
        const proactive = await knowledgeEngine.buildProactiveAppendix({
          organizationId,
          botId: bot.id,
          userMessage: kbSearchQuery,
          limit: knowledgeEngineConfig.maxDocuments,
          pinnedArticleIds,
          cacheEnabled: true,
        });
        kbProactiveAppendix = proactive.appendix;
        logKnowledgeEvents(ex, [
          knowledgeEngine.buildObservabilityEvent(proactive.result, userMessage, bot.id),
        ]);
      } else {
        kbProactiveAppendix = await fetchProactiveKnowledgeSystemAppendix({
          organizationId,
          botId: bot.id,
          userMessage: kbSearchQuery,
          limit: 8,
          pinnedArticleIds,
          debugLog: log,
        });
      }
    } catch (err) {
      log.warn({ err, botId: bot.id }, "proactive knowledge appendix failed");
      ex?.child("rag")?.error({ id: "proactive_kb", name: "RAG proactivo" }, "Falha ao montar appendix", {
        stack: err instanceof Error ? err.stack : undefined,
        input: { userMessage: userMessage.slice(0, 500) },
      });
    }
  }

  const unitKbPendingEstablishment = unitKbTurnNeedsEstablishmentCollection({
    userMessage,
    lastAssistantMessage,
    flowSlots: automationCtx.state.flowSlots ?? {},
  });
  if (unitKbPendingEstablishment) {
    kbProactiveAppendix = "";
  }

  ex?.debug(
    { id: "rag", name: "Base de conhecimento" },
    "Appendix proactivo preparado",
    {
      output: {
        knowledgeSearch: flags.knowledge_search,
        kbSearchActive,
        kbSearchSkipped: skipKbSearch,
        kbSearchSkipReason: kbSearchSkipReason ?? undefined,
        kbSearchSkipEnabled: kbSearchSkipCfg.enabled,
        appendixChars: kbProactiveAppendix.length,
        hasUsefulExcerpts: kbSearchActive && kbAppendixHasRetrievedExcerpts(kbProactiveAppendix),
        proactiveCoversQuery:
          kbSearchActive &&
          kbAppendixHasRetrievedExcerpts(kbProactiveAppendix) &&
          knowledgeContentCoversQuery(kbProactiveAppendix, kbSearchQuery),
        kbSearchQuery: kbSearchQuery.slice(0, 200),
        buscarConhecimentoActive: kbSearchActive,
      },
    },
  );

  const kbHasUsefulExcerpts =
    kbSearchActive && kbAppendixHasRetrievedExcerpts(kbProactiveAppendix);
  const proactiveCoversQuery =
    kbHasUsefulExcerpts &&
    knowledgeContentCoversQuery(kbProactiveAppendix, kbSearchQuery);
  const omitBuscarConhecimento = skipKbSearch;

  const toolPreamble = kbHasUsefulExcerpts
    ? proactiveCoversQuery
      ? "\n\n### Ferramentas (complemento)\n" +
        "- **Base de conhecimento:** a secção acima **já contém excertos** recuperados para a última mensagem do cliente (pesquisa automática no servidor). Responda com factos concretos quando constarem aí.\n" +
        "- **PROIBIDO** como resposta final: frases de espera («um momento», «aguarde», «vou verificar») sem factos. Isso só pode ser aviso intermédio do sistema — a mensagem final tem de trazer a informação.\n" +
        "- **`buscar_conhecimento`:** no máximo **uma** chamada neste turno se o prompt exigir invocação explícita; depois responda ao cliente com os excertos (não repita a pesquisa).\n" +
        "- `transfer_to_team` / `listar_equipas`: apenas com UUID real de equipa.\n" +
        (allowedTagIds.length > 0
          ? "- `listar_etiquetas` / `atribuir_etiquetas`: atribua etiquetas ao contacto quando os critérios do prompt se aplicarem; use só UUIDs permitidos.\n"
          : "") +
        "- `call_human`: apenas se o cliente pedir humano/atendente **ou** se os excertos / resultado da busca forem claramente insuficientes." +
        customToolPreamble
      : "\n\n### Ferramentas (complemento)\n" +
        "- **Base de conhecimento:** há excertos proactivos acima, mas **podem não cobrir** totalmente a pergunta — use `buscar_conhecimento` se precisar de mais detalhe.\n" +
        "- **PROIBIDO** inventar factos (categorias, preços, horários, políticas) que não constem nos excertos ou no resultado da ferramenta.\n" +
        "- **`buscar_conhecimento`:** até **duas** chamadas neste turno; depois responda só com o que a base devolver.\n" +
        "- `transfer_to_team` / `listar_equipas`: apenas com UUID real de equipa.\n" +
        (allowedTagIds.length > 0
          ? "- `listar_etiquetas` / `atribuir_etiquetas`: atribua etiquetas ao contacto quando os critérios do prompt se aplicarem.\n"
          : "") +
        "- `call_human`: se, depois de `buscar_conhecimento`, a informação continuar insuficiente." +
        customToolPreamble
    : "\n\n### Ferramentas (complemento)\n" +
      "- Use `buscar_conhecimento` para factos da organização antes de dizer que vai verificar — no máximo **duas** chamadas neste turno; depois responda.\n" +
      "- **PROIBIDO** como resposta final: frases de espera («um momento» / «vou verificar») sem dados da ferramenta.\n" +
      "- `transfer_to_team` / `listar_equipas`: use UUID real de equipa.\n" +
      (allowedTagIds.length > 0
        ? "- `listar_etiquetas` / `atribuir_etiquetas`: atribua etiquetas ao contacto quando as regras do agente o indicarem.\n"
        : "") +
      "- `call_human`: **apenas** se o cliente pedir humano/atendente **ou** se, depois de `buscar_conhecimento`, não for possível responder com verdade — **não** use para perguntas factuais que a base já cobre." +
      customToolPreamble;

  const unitKbCollectionGuard = unitKbPendingEstablishment ? buildUnitKbCollectionGuardAppendix() : "";

  const serverKbGuard =
    unitKbCollectionGuard +
    (proactiveCoversQuery
      ? "\n\n[OpenConduit — precedência sobre instruções conflituantes no prompt do agente]\n" +
        "A secção «Base de conhecimento» acima contém o resultado da pesquisa automática para a última mensagem do cliente. " +
        "Se os excertos contiverem dados sobre o que foi perguntado, responda com esses dados de forma directa. " +
        "A função `buscar_conhecimento` pode ser usada no máximo uma vez neste turno se as suas regras exigirem chamada explícita; isso **não** significa que a primeira pesquisa «falhou». " +
        "**Não** invoque `call_human` nem `transfer_to_team` só porque o prompt do agente diz «se buscar_conhecimento falhar» quando já há excertos ou JSON útil com a resposta. " +
        "Use `call_human` só se o cliente pedir atendente/humano **ou** se, depois de usar excertos e/ou `buscar_conhecimento`, a informação continuar insuficiente. " +
        "Esta precedência **não** anula restrições do playbook do tipo «nunca informar X sem consultar a ferramenta» — nesse caso chame a tool indicada antes de afirmar dados."
      : kbHasUsefulExcerpts
        ? "\n\n[OpenConduit — base de conhecimento parcial]\n" +
          "Há excertos proactivos acima, mas **podem não cobrir** totalmente a pergunta do cliente. " +
          "Use `buscar_conhecimento` se precisar de mais detalhe; **não invente** factos que não constem nos excertos ou no resultado da ferramenta."
        : "") +
    (customHttpTools.length > 0
      ? "\n\n[OpenConduit — ferramentas HTTP da organização]\n" +
        "Existem funções com nome `oc_tool_` no catálogo: são integrações HTTP/Webhook configuradas para este agente. " +
        "Para consultas de reserva, estado de booking ou outros dados expostos por essas APIs, **chame primeiro** a função adequada com os argumentos do schema; só depois use `call_human` se a API falhar ou a resposta for insuficiente. " +
        "Respeite sempre as restrições e fluxos do playbook do agente ao decidir quando e como usar estas ferramentas."
      : "");

  const audioInboundHint =
    message.type === "AUDIO" || userMessage.includes(AUDIO_TRANSCRIPTION_PREFIX)
      ? "\n\n[OpenConduit — entrada de áudio]\n" +
        "Se o texto do cliente começar por «" +
        AUDIO_TRANSCRIPTION_PREFIX +
        "», trate o que segue como o conteúdo falado numa nota de voz do cliente."
      : "";

  const imageInboundHint =
    message.type === "IMAGE" ||
    message.type === "DOCUMENT" ||
    userMessage.includes(IMAGE_TRANSCRIPTION_PREFIX)
      ? "\n\n[OpenConduit — entrada de imagem/documento]\n" +
        "Se o texto incluir «" +
        IMAGE_TRANSCRIPTION_PREFIX +
        "», trata-o apenas como ajuda de compreensão (descrição/OCR). " +
        "O ficheiro binário original permanece disponível no servidor para ferramentas HTTP " +
        "(templates {{attachmentBase64}} / multipart) — **não** inventes base64 nem copies o JSON da transcrição como anexo. " +
        "Quando precisares de enviar a imagem/documento a uma API, invoca a tool de upload; o runtime injecta a mídia da mensagem actual."
      : "";

  const kbSkipHint = skipKbSearch ? buildKnowledgeSearchSkipHint(kbSearchSkipCfg) : "";

  const followUpPrompt = automationCtx.state.followUpCampaign
    ? buildFollowUpCampaignPromptBlock(automationCtx.state.followUpCampaign)
    : "";

  let sessionFlowSlots: AutomationFlowSlots = { ...(automationCtx.state.flowSlots ?? {}) };
  let identityConflictCleared = false;
  if (
    isolateForConnectedTools &&
    flowSlotsConflictWithUserIdentity(sessionFlowSlots, userMessage)
  ) {
    sessionFlowSlots = {};
    identityConflictCleared = true;
    try {
      await replaceFlowSlotsAutomationContext({
        organizationId,
        conversationId: conversation.id,
        botId: bot.id,
        flowSlots: {},
        clearLastNativeToolRound: true,
        flowStep: null,
      });
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "failed to clear conflicting flow slots");
    }
  }

  // C13/C19: pedido humano numa conversa reaberta — limpar call_human stale da sessão.
  const lastAssistantForHandoffStrip =
    readLastAssistantPreview(sessionFlowSlots) || lastAssistantMessage;
  if (
    shouldRequireCallHumanThisTurn({
      userMessage,
      lastAssistantMessage: lastAssistantForHandoffStrip,
    }) ||
    shouldRequireCallHumanAfterNfConfirmation({
      userMessage,
      lastAssistantMessage: lastAssistantForHandoffStrip,
    })
  ) {
    sessionFlowSlots = stripCallHumanFromSatisfiedNames(sessionFlowSlots);
  }

  // Políticas exclusive/confirmação usam a sessão ANTES do schedule deste turno
  // (senão o gate pré-executado limpa exclusive e o LLM chama main_guest/listar_equipas).
  const sessionPriorAtBegin = priorToolOutcomesFromSession(sessionFlowSlots);

  for (const t of executionHints?.preScheduledToolOutcomes ?? []) {
    if (t.ok !== false) {
      sessionFlowSlots = appendSessionSatisfiedToolName(sessionFlowSlots, t.name);
    }
  }

  const catalogToolNames = [
    ...customHttpTools.map((r) => r.name),
    "buscar_conhecimento",
    "transfer_to_team",
    "call_human",
    "set_conversation_status",
    "listar_equipas",
    "atribuir_etiquetas",
    "listar_etiquetas",
  ];
  const lastAssistantForPolicy =
    readLastAssistantPreview(sessionFlowSlots) || lastAssistantMessage;

  const quoteHistoryUserMessages =
    isShortAffirmativeConfirmation(userMessage) &&
    assistantIsQuoteAvailabilityConfirm(lastAssistantForPolicy)
      ? kbHistoryForSearch.filter((t) => t.role === "user").map((t) => t.content)
      : [];
  sessionFlowSlots = mergeQuoteFlowSlotsFromConversation({
    flowSlots: sessionFlowSlots,
    userMessage,
    lastAssistantMessage: lastAssistantForPolicy,
    historyUserMessages: quoteHistoryUserMessages,
  }) as AutomationFlowSlots;
  if (historyOverride == null && Object.keys(sessionFlowSlots).length > 0) {
    try {
      await mergeFlowSlotsAutomationContext({
        organizationId,
        conversationId: conversation.id,
        botId: bot.id,
        flowSlots: sessionFlowSlots,
      });
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "merge quote flow slots failed");
    }
  }

  const unifiedSpineRuntimeInput: AgentRuntimeExecuteInput = {
    organizationId,
    bot,
    conversation,
    message,
    log,
    engineConfig,
    llmConfig: llm,
    behaviorConfig: behaviorConfigObj,
    executionLog: ex ?? undefined,
  };
  const unifiedSpine = UnifiedSpineSession.begin({
    input: unifiedSpineRuntimeInput,
    memory: { flowSlots: sessionFlowSlots },
    availableToolNames: catalogToolNames,
    executionLog: ex,
  });
  const spineBindings = (): SpineTurnContextBindingsOpts => ({
    turnId: `${conversation.id}:${message.id}`,
    behaviorConfig: behaviorConfigObj,
    userMessage,
    availableToolNames: catalogToolNames,
    toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
      name,
      ok,
      preview,
      structuredPayload,
    })),
    toolConfigs: customHttpTools.map((t) => ({ name: t.name, config: t.config })),
    memory: { flowSlots: sessionFlowSlots },
    sessionPriorOutcomes: sessionPriorAtBegin,
    lastAssistantMessage: lastAssistantForPolicy,
  });
  const resolveSpineCtx = () => resolveSpineBoundTurnContext(unifiedSpine, spineBindings(), ex);
  const unifiedSpineMode = resolveUnifiedSpineMode(engineConfig);
  const effectiveToolMode = executionHints?.toolExecutionMode ?? engineConfig.toolExecutionMode;
  const refreshUnifiedSpine = (phase: "schedule" | "validate") => {
    if (unifiedSpineMode === "off") return;
    unifiedSpine.refresh({
      behaviorConfig: behaviorConfigObj,
      toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
        name,
        ok,
        preview,
        structuredPayload,
      })),
      memory: { flowSlots: sessionFlowSlots },
      phase,
      executionLog: ex,
    });
  };
  const turnPolicy = resolveSpineCtx().promptContract.turnPolicy;
  const turnPolicyAppendix = formatTurnPolicyForSupervisor(turnPolicy);
  const capabilityGraph = buildCapabilityGraph({
    tools: customHttpTools.map((t) => ({
      name: t.name,
      config: t.config,
    })),
  });
  const sessionFacts = factsFromFlowSlots(sessionFlowSlots);

  const flowStatePrompt = isolateForConnectedTools
    ? buildIsolatedNativeFlowStatePromptBlock({
        flowStep: identityConflictCleared ? undefined : automationCtx.state.flowStep,
        flowSlots: sessionFlowSlots,
      })
    : buildNativeFlowStatePromptBlock(automationCtx.state);

  const tagToolGuard =
    flags.assign_contact_tags && allowedTagIds.length > 0 && assignableTagsDescription.trim()
      ? "\n\n[OpenConduit — etiquetas de contacto]\n" +
        "Quando a mensagem do cliente cumprir os critérios da secção «Instruções por etiqueta» (ou equivalente) no system prompt, **deve invocar** `atribuir_etiquetas` com o `tag_id` correcto — não basta descrever a classificação na resposta sem chamar a ferramenta.\n" +
        "Etiquetas permitidas:\n" +
        assignableTagsDescription.trim()
      : "";

  let mem0Appendix = "";
  const memoryEngineConfig = parseMemoryEngineConfig(profile.behaviorConfig);
  if (memoryEngineConfig.intelligentMemoryEnabled) {
    const memoryEngine = MemoryEngineService.fromKind(engineConfig.memory);
    const memoryLoaded = await memoryEngine.loadContext({
      organizationId,
      conversationId: conversation.id,
      botId: bot.id,
      contactId: effectiveContactId,
      userMessage,
      config: memoryEngineConfig,
      providerKind: engineConfig.memory,
    });
    mem0Appendix = memoryLoaded.appendix;
    if (memoryLoaded.loadedCount > 0) {
      logMemoryEvents(ex, [buildMemoryLoadedObservability(memoryLoaded)]);
      ex?.info(
        { id: "memory_engine", name: "OpenNexo Memory Engine" },
        `Memórias carregadas (${memoryLoaded.loadedCount})`,
        {
          output: {
            count: memoryLoaded.loadedCount,
            latencyMs: memoryLoaded.latencyMs,
            provider: engineConfig.memory,
          },
        },
      );
    }
  }

  const schedulerAppendixFromHints = formatScheduledToolsSystemAppendix(
    executionHints?.preScheduledToolOutcomes ?? [],
  );
  let schedulerAppendix = schedulerAppendixFromHints;
  let scheduledThisTurn = (executionHints?.preScheduledToolOutcomes?.length ?? 0) > 0;

  // Sandbox (Motor Padrão + LangGraph production): forçar tools obrigatórias do playbook
  // (S9 embratur / S10 check_in) — o Scheduler vivia só no Orchestrator removido.
  if (
    historyOverride == null &&
    (isCompletionReady(sessionFlowSlots) ||
      messageLooksLikePostGateFormData(userMessage) ||
      sessionFlowSlots[EMBRATUR_RESOLUTION_PENDING_SLOT] === true ||
      sessionFlowSlots[EMBRATUR_RESOLUTION_PENDING_SLOT] === "true" ||
      (typeof sessionFlowSlots.__travelFormMessage === "string" &&
        sessionFlowSlots.__travelFormMessage.trim())) &&
    !hasCompleteEmbraturFields(sessionFlowSlots as Record<string, unknown>)
  ) {
    try {
      sessionFlowSlots = await maybeResolveEmbraturFlowSlots({
        organizationId,
        bot,
        conversation,
        message,
        log,
        behaviorConfig: behaviorConfigObj,
        userMessage,
        flowSlots: sessionFlowSlots,
        kbPrefetchAppendix: kbProactiveAppendix || input.kbPrefetchAppendix,
      });
      if (Object.keys(sessionFlowSlots).length > 0) {
        await mergeFlowSlotsAutomationContext({
          organizationId,
          conversationId: conversation.id,
          botId: bot.id,
          flowSlots: sessionFlowSlots,
        });
      }
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "embratur resolve before scheduler failed");
    }
  }

  if (
    shouldRunToolScheduler(engineConfig, executionHints) &&
    !scheduledThisTurn &&
    historyOverride == null
  ) {
    try {
      unifiedSpine.refresh({
        behaviorConfig: behaviorConfigObj,
        toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
          name,
          ok,
          preview,
          structuredPayload,
        })),
        memory: { flowSlots: sessionFlowSlots },
        phase: "schedule",
        executionLog: ex,
      });
      const scheduleCtx = resolveSpineCtx();
      if (scheduleCtx.executionContract.pendingToolNames.length > 0) {
        const scheduled = await invokeScheduledTools({
          organizationId,
          bot,
          conversation,
          message,
          log,
          behaviorConfig: behaviorConfigObj,
          turnContext: scheduleCtx,
          existingOutcomes: toolRoundOutcomes,
          userMessage,
          kbPrefetchAppendix: kbProactiveAppendix || input.kbPrefetchAppendix,
          contactId: effectiveContactId,
          executionLog: ex,
        });
        for (const o of scheduled.outcomes) {
          toolRoundOutcomes.push({
            name: o.name,
            ok: o.ok,
            preview: o.preview,
            monitored: false,
            structuredPayload: o.structuredPayload,
          });
          if (o.ok) {
            sessionFlowSlots = appendSessionSatisfiedToolName(sessionFlowSlots, o.name);
            // Persistir N/C da reserva no Scheduler (senão titular OK com N≥2 salta S4c).
            const extracted = extractFlowSlotsFromToolExchange({
              responseText:
                typeof o.preview === "string" && o.preview.trim().startsWith("{")
                  ? o.preview
                  : o.structuredPayload != null
                    ? JSON.stringify(o.structuredPayload)
                    : undefined,
              ok: true,
            });
            if (o.structuredPayload != null) {
              const f = extractReservationDisplayFields(o.structuredPayload);
              if (f.guests != null) extracted.guestsQuantity = f.guests;
            }
            if (Object.keys(extracted).length > 0) {
              sessionFlowSlots = { ...sessionFlowSlots, ...extracted };
            }
            sessionFlowSlots = mergeEmbraturReferenceCatalogIntoFlowSlots(sessionFlowSlots, {
              name: o.name,
              ok: o.ok,
              preview: o.preview,
              structuredPayload: o.structuredPayload,
            });
            const persistSlots: AutomationFlowSlots = { ...extracted };
            const catalogRaw = sessionFlowSlots.__embraturReferenceCatalog;
            if (typeof catalogRaw === "string" && catalogRaw.trim()) {
              persistSlots.__embraturReferenceCatalog = catalogRaw;
            }
            if (Object.keys(persistSlots).length > 0) {
              if (historyOverride == null) {
                try {
                  await mergeFlowSlotsAutomationContext({
                    organizationId,
                    conversationId: conversation.id,
                    botId: bot.id,
                    flowSlots: persistSlots,
                  });
                } catch (err) {
                  log.warn(
                    { err, conversationId: conversation.id },
                    "merge flow slots from scheduler failed",
                  );
                }
              }
            }
          }
        }
        if (scheduled.outcomes.length > 0) {
          scheduledThisTurn = true;
          schedulerAppendix = formatScheduledToolsSystemAppendix(
            toolRoundOutcomes.map((t) => ({
              name: t.name,
              ok: t.ok,
              preview: t.preview,
              structuredPayload: t.structuredPayload,
            })),
          );
          refreshUnifiedSpine("schedule");
          ex?.info(
            { id: "tool_scheduler", name: "Tool Scheduler" },
            `Pré-executou ${scheduled.outcomes.length} tool(s) obrigatória(s)`,
            {
              output: {
                tools: scheduled.outcomes.map((o) => ({ name: o.name, ok: o.ok })),
                pending: scheduleCtx.executionContract.pendingToolNames,
              },
            },
          );
        }
      }
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "native tool scheduler failed");
      ex?.warn(
        { id: "tool_scheduler", name: "Tool Scheduler" },
        err instanceof Error ? err.message : "scheduler failed",
      );
    }
  }

  const turnPolicyForRescue = resolveSpineCtx().promptContract.turnPolicy;
  const preLlmHandoffGap = analyzePromisedHandoffGap({
    userMessage,
    lastAssistantMessage: lastAssistantForPolicy,
    flowSlots: sessionFlowSlots,
    turnPolicy: turnPolicyForRescue,
    toolOutcomes: toolRoundOutcomes,
  });
  if (historyOverride == null && preLlmHandoffGap.required) {
    try {
      const handoff = await callHumanForConversationForOrg(prisma, {
        organizationId,
        conversationId: conversation.id,
        reason: buildPromisedHandoffRescueReason({
          userMessage,
          trigger: preLlmHandoffGap.trigger,
        }),
        userMessageSnippet: userMessage,
        botId: bot.id,
        log,
      });
      toolRoundOutcomes.push({
        name: "call_human",
        ok: true,
        preview: JSON.stringify({ ok: true, message: handoff.payload.message }),
        monitored: false,
      });
      sessionFlowSlots = appendSessionSatisfiedToolName(sessionFlowSlots, "call_human");
      scheduledThisTurn = true;
      refreshUnifiedSpine("schedule");
      ex?.info(
        { id: "handoff_rescue", name: "Handoff Rescue" },
        "call_human pré-LLM — contrato/playbook exigia handoff",
      );
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "pre-LLM call_human rescue failed");
      ex?.warn(
        { id: "handoff_rescue", name: "Handoff Rescue" },
        "Falha ao invocar call_human antes do LLM",
        { stack: err instanceof Error ? err.stack : undefined },
      );
    }
  }

  const runtimeOwnedReplyGuard =
    schedulerAppendix &&
    (effectiveToolMode === "runtime_owned" ||
      scheduledThisTurn ||
      ((executionHints?.preScheduledToolOutcomes?.length ?? 0) > 0 &&
        effectiveToolMode !== "hybrid"))
      ? buildRuntimeOwnedReplyGuardAppendix()
      : "";

  const omitToolAliases = toolAliasesToOmitFromCatalog({
    policy: turnPolicy,
    existingToolNames: toolRoundOutcomes.map((t) => t.name),
    priorToolNames: sessionPriorAtBegin.map((t) => t.name),
    flowSlots: sessionFlowSlots,
    playbookText: playbookTextFromBehavior(behaviorConfigObj),
    catalogToolNames,
  });

  /** Interaction Budget (Modo Economia / Cost-Aware Messaging): contexto de runtime quando NEAR_LIMIT. */
  let interactionBudgetAppendix = "";
  try {
    interactionBudgetAppendix = await buildInteractionBudgetPromptAppendixForConversation({
      organizationId,
      conversationId: conversation.id,
      behaviorConfig: behaviorConfigObj,
      inboxId: conversation.inboxId,
    });
  } catch {
    interactionBudgetAppendix = "";
  }

  const systemBase =
    systemInstructions +
    kbProactiveAppendix +
    mem0Appendix +
    toolPreamble +
    serverKbGuard +
    kbSkipHint +
    tagToolGuard +
    audioInboundHint +
    imageInboundHint +
    followUpPrompt +
    flowStatePrompt +
    schedulerAppendix +
    runtimeOwnedReplyGuard +
    interactionBudgetAppendix +
    (turnPolicyAppendix
      ? `\n\n[OpenConduit — política de turno]\n${turnPolicyAppendix}`
      : "");

  let systemForLlm = systemBase;
  if (unifiedSpineMode !== "off") {
    try {
      systemForLlm = appendPackedLlmContext(systemBase, resolveSpineCtx());
    } catch (packErr) {
      log.warn({ err: packErr }, "packTurnContextForLlm failed — using systemBase");
    }
  }

  const lastClearedAt = automationCtx.lastClearedAt;

  let loadedHistory: PreviewChatTurn[] = [];
  if (historyOverride == null && !isolateForConnectedTools) {
    loadedHistory = (
      await getCachedNativeAgentMessages({
        conversationId: conversation.id,
        excludeMessageId: message.id,
        excludeMessageIds: batchedMessageIds,
        lastClearedAt,
        take: 20,
      })
    )
      .map((m) => ({
        role: m.direction === "INBOUND" ? ("user" as const) : ("assistant" as const),
        content: (m.body ?? "").trim(),
      }))
      .filter((m): m is PreviewChatTurn => Boolean(m.content));
  }

  const { history, isolated: historyIsolated } = resolveNativeAgentHistoryTurns({
    loadedHistory,
    historyOverride,
    isolateForConnectedTools,
  });

  let replyText = "";
  let completedToolRounds = 0;

  const schedulerFailedRequiredAvailability =
    scheduledThisTurn &&
    toolRoundOutcomes.some(
      (t) => t.ok === false && /(?:consultar[_-]?)?disponibilidade|availability/i.test(t.name),
    ) &&
    turnPolicy.forceExclusiveExecution;

  const runtimeOwnedTools =
    (effectiveToolMode === "runtime_owned" && !schedulerFailedRequiredAvailability) ||
    (scheduledThisTurn && turnPolicy.forceExclusiveExecution && !schedulerFailedRequiredAvailability) ||
    (executionHints?.replyOnlyRetry === true &&
      (executionHints?.preScheduledToolOutcomes?.length ?? 0) > 0 &&
      effectiveToolMode !== "hybrid");
  const tools: OpenAiToolDefinition[] = runtimeOwnedTools
    ? []
    : [
        ...buildOpenAiTools(flags, {
          omitBuscarConhecimento:
            omitBuscarConhecimento ||
            toolNameMatchesOmitAlias("buscar_conhecimento", omitToolAliases),
          assignableTagsDescription,
        }).filter((t) => !toolNameMatchesOmitAlias(t.function.name, omitToolAliases)),
        ...customHttpTools
          .filter((row) => !toolNameMatchesOmitAlias(row.name, omitToolAliases))
          .map((row) =>
            openAiToolDefinitionForAutomationTool(row, {
              agentInstruction: agentInstructionByToolId.get(row.id),
            }),
          ),
      ];
  const useTools = !isGeminiProvider(provider) && tools.length > 0;

  let httpToolRuntimeContext: Record<string, unknown> | undefined;
  if (customHttpTools.length > 0 && historyOverride == null) {
    const contactRow = effectiveContactId
      ? await prisma.contact.findFirst({
          where: { id: effectiveContactId, organizationId },
          select: { id: true, name: true, phone: true, email: true },
        })
      : null;
    httpToolRuntimeContext = await buildNativeAgentHttpToolRuntimeContext({
      organizationId,
      conversationId: conversation.id,
      lastClearedAt,
      message,
      contact: contactRow,
    });
    if (Object.keys(sessionFlowSlots).length > 0) {
      httpToolRuntimeContext = {
        ...httpToolRuntimeContext,
        flowSlots: sessionFlowSlots,
        conversation: {
          ...((httpToolRuntimeContext.conversation as Record<string, unknown>) ?? { id: conversation.id }),
          flowSlots: sessionFlowSlots,
          ...(automationCtx.state.flowStep && !identityConflictCleared
            ? { flowStep: automationCtx.state.flowStep }
            : {}),
        },
      };
    }
  }

  const signal = nativeAgentLlmAbortSignal();
  unifiedSpine.recordPhase("execute_llm", resolveUnifiedSpineMode(engineConfig), ex);

  if (isAgentKbDebugEnabled()) {
    logAgentKbDebug(log, {
      stage: "nativeAgentReply_start",
      organizationId,
      botId: bot.id,
      conversationId: conversation.id,
      knowledge_search: flags.knowledge_search,
      pinnedArticleIdsCount: pinnedArticleIds.length,
      provider,
      useTools,
      omitBuscarConhecimento,
      kbHasUsefulExcerpts,
      openAiToolCount: tools.length,
      lastClearedAt: lastClearedAt?.toISOString() ?? null,
      historyTurns: history.length,
      historyIsolated,
      identityConflictCleared,
      apiKeySource: credentials.keySource,
    });
  }

  let platformCreditsHandle: PlatformCreditsBillingHandle | null = null;
  const platformCreditsUsageParts: LlmUsageDetails[] = [];
  const trackPlatformCreditsUsage = (usage: PreviewLlmUsage | undefined, fallbackModel?: string) => {
    const mapped = mapPreviewUsageToDetails(usage, fallbackModel ?? model);
    if (mapped && platformCreditsHandle?.ok) platformCreditsUsageParts.push(mapped);
  };

  if (credentials.billingMode === "PLATFORM_CREDITS") {
    const began = await beginPlatformCreditsLlmUsage({
      organizationId,
      provider,
      requestedModel: model,
      maxTokens,
      agentBotId: bot.id,
      conversationId: conversation.id,
    });
    if (!began.ok) {
      if (began.reason === "insufficient_balance") {
        ex?.warn({ id: "ai_credits", name: "Créditos IA" }, "Saldo insuficiente — geração abortada");
        return {
          ...EMPTY_NATIVE_CORE_RESULT,
          reply:
            "Os créditos de IA da sua organização estão esgotados. Contacte o administrador para adicionar créditos.",
        };
      }
    } else {
      platformCreditsHandle = began;
    }
  }

  const settlePlatformCreditsBilling = async () => {
    if (!platformCreditsHandle?.ok) return;
    const handle = platformCreditsHandle;
    platformCreditsHandle = null;
    try {
      await finalizePlatformCreditsLlmUsage({
        handle,
        usageParts: platformCreditsUsageParts,
        agentBotId: bot.id,
        conversationId: conversation.id,
      });
    } catch (finalizeErr) {
      log.warn({ err: finalizeErr, organizationId }, "AI platform credits finalize failed; releasing reserve");
      await cancelPlatformCreditsLlmUsage(handle).catch(() => {});
    }
  };

  try {
  try {
    if (useTools) {
      try {
        ex?.info(
          { id: "llm", name: "Modelo + tools" },
          "Início da geração com ferramentas nativas",
          { input: { provider, model, toolCount: tools.length, historyTurns: history.length } },
        );
        const callLlmWithTools = isAnthropicProvider(provider)
          ? callAnthropicMessagesWithTools
          : callOpenAiCompatibleChatWithTools;
        const r = await callLlmWithTools({
          baseUrl: apiBaseUrl.replace(/\/+$/, ""),
          apiKey,
          model,
          temperature,
          maxTokens: Math.max(16, Math.min(8192, maxTokens)),
          system: systemForLlm,
          history,
          userMessage,
          tools,
          maxToolRounds: 6,
          onTokenDelta,
          onAssistantToolRound: async ({ assistantContent, toolNames, round }) => {
            if (
              pendingToolCallInterim.data ||
              sandboxReply ||
              !effectiveContactId ||
              !toolCallNotify.enabled
            ) {
              return;
            }
            const matchesSelected = toolNames.some((name) =>
              shouldNotifyBeforeToolCall(name, toolCallNotify),
            );
            if (!matchesSelected) return;

            const assistantTrim = (assistantContent ?? "").trim();
            const body = resolveToolCallNotifyBody({
              assistantContent,
              toolNames,
              defaultMessage: toolCallNotify.message,
              toolMessages: toolCallNotify.toolMessages,
            });
            const usedAgentStallText = Boolean(assistantTrim);
            pendingToolCallInterim.data = {
              body,
              toolNames,
              round,
              usedAgentStallText,
              sent: false,
            };

            await sendToolCallInterimNotify({
              organizationId,
              botId: bot.id,
              conversationId: conversation.id,
              contactId: effectiveContactId,
              body,
              log,
              executionLog: ex,
              toolNames,
              round,
              usedAgentStallText,
            });
            pendingToolCallInterim.data.sent = true;
          },
          onToolCall: async (name, argsJson) => {
            const tlog = ex?.child("tools");
            const customId = parseAutomationToolIdFromOpenAiName(name);
            const customRow = customId ? customHttpTools.find((t) => t.id === customId) : undefined;
            const toolNodeName = customRow ? `Tool: ${customRow.name}` : `Tool: ${name}`;
            const logToolResult = (outputPreview: string) => {
              tlog?.info({ id: name, name: toolNodeName }, "Resultado da ferramenta", {
                output: { preview: outputPreview.slice(0, 4000) },
              });
            };
            tlog?.info({ id: name, name: toolNodeName }, "Chamada à ferramenta", {
              input: { argsPreview: argsJson.slice(0, 4000) },
            });
            const finishToolCall = (out: string) => {
              logToolResult(out);
              // Preferir nome estável da tool HTTP (audaar_…) sobre oc_tool_<uuid>
              // para o Tool/Workflow Validator reconhecer ferramentas obrigatórias.
              const outcomeName = customRow?.name?.trim() || name;
              const parsed = parseToolCallOutcomeFromJson(outcomeName, out);
              toolRoundOutcomes.push({
                ...parsed,
                monitored: shouldNotifyBeforeToolCall(name, toolCallNotify),
              });
              if (parsed.ok !== false) {
                sessionFlowSlots = appendSessionSatisfiedToolName(sessionFlowSlots, outcomeName);
              }
              refreshUnifiedSpine("validate");
              return out;
            };
            const preScheduledReuse = (executionHints?.preScheduledToolOutcomes ?? []).find(
              (t) =>
                t.ok === true &&
                (toolsMatchAlias(t.name, name) ||
                  (customRow?.name ? toolsMatchAlias(t.name, customRow.name) : false)),
            );
            if (preScheduledReuse) {
              return finishToolCall(
                JSON.stringify({
                  ok: true,
                  skipped: true,
                  reason: "scheduler_pre_executed",
                  bodyPreview: preScheduledReuse.preview.slice(0, 1500),
                  message:
                    "Ferramenta já executada com sucesso pelo Tool Scheduler. Responda ao cliente com o resultado obtido — não invente sucesso sem estes dados.",
                }),
              );
            }
            // Pré-execução falhou (ex.: schema_validation): permitir retentativa do LLM com args/contexto.
            if (name === "buscar_conhecimento") {
              knowledgeSearchCallsThisTurn += 1;
              const priorKbOutcomes = toolRoundOutcomes.filter((t) => t.name === "buscar_conhecimento");
              const kbSearchSatisfied =
                proactiveCoversQuery ||
                knowledgeToolFoundUsefulExcerpts(priorKbOutcomes, kbSearchQuery);
              const maxKbCalls = kbSearchSatisfied ? 1 : 2;
              if (knowledgeSearchCallsThisTurn > maxKbCalls) {
                return finishToolCall(
                  JSON.stringify({
                    ok: true,
                    skipped: true,
                    reason: "knowledge_search_quota_this_turn",
                    bodyPreview:
                      kbSearchSatisfied
                        ? "Já existem excertos úteis no contexto do sistema e uma pesquisa neste turno. Não repita buscar_conhecimento — responda agora ao cliente com os dados já obtidos."
                        : "Limite de pesquisas de conhecimento neste turno atingido. Responda ao cliente com os resultados já obtidos ou peça só o detalhe em falta.",
                  }),
                );
              }
            }
            if (customId) {
              const row = customRow;
              if (!row) {
                return finishToolCall(JSON.stringify({ ok: false, error: "tool_not_available_for_native_agent" }));
              }

              // Reply-only retry: reutilizar tools OK; bloquear QUALQUER tool nova
              // (não só mutáveis — listar_equipas/main_guest partiam o fluxo S9).
              if (executionHints?.replyOnlyRetry) {
                const prior = (executionHints.priorSuccessfulToolOutcomes ?? []).find(
                  (t) => toolsMatchAlias(t.name, row.name) || toolsMatchAlias(t.name, name),
                );
                if (prior) {
                  return finishToolCall(
                    JSON.stringify({
                      ok: true,
                      skipped: true,
                      reason: "reply_only_retry_reuse",
                      bodyPreview: prior.preview.slice(0, 1500),
                      message:
                        "Resultado já obtido neste turno. Não volte a chamar a ferramenta — responda ao cliente com base neste resultado.",
                    }),
                  );
                }
                return finishToolCall(
                  JSON.stringify({
                    ok: false,
                    skipped: true,
                    reason: "reply_only_retry_block_new_tool",
                    message:
                      "Retry de qualidade: proibido invocar novas ferramentas. Escreva apenas a resposta ao cliente com os resultados já obtidos.",
                  }),
                );
              }

              // Política de turno (playbook): exclusividade + pares proibidos — genérico multi-segmento
              const existingNames = toolRoundOutcomes.map((t) => t.name);
              const httpPolicyBlock =
                turnPolicyPreExecBlockReasonForTurn(row.name, existingNames, turnPolicy) ??
                turnPolicyPreExecBlockReasonForTurn(name, existingNames, turnPolicy);
              if (httpPolicyBlock) {
                return finishToolCall(
                  JSON.stringify({
                    ok: false,
                    skipped: true,
                    reason: "turn_policy_exclusive",
                    message: httpPolicyBlock,
                  }),
                );
              }

              const capBlock =
                capabilityPreExecBlockReason(row.name, capabilityGraph, sessionFacts, existingNames) ??
                capabilityPreExecBlockReason(name, capabilityGraph, sessionFacts, existingNames);
              if (capBlock) {
                return finishToolCall(
                  JSON.stringify({
                    ok: false,
                    skipped: true,
                    reason: "capability_graph_precondition",
                    message: capBlock,
                  }),
                );
              }

              if (isCheckInCompletionToolName(row.name)) {
                try {
                  sessionFlowSlots = await maybeResolveEmbraturFlowSlots({
                    organizationId,
                    bot,
                    conversation,
                    message,
                    log,
                    behaviorConfig: behaviorConfigObj,
                    userMessage,
                    flowSlots: sessionFlowSlots,
                    kbPrefetchAppendix: kbProactiveAppendix || input.kbPrefetchAppendix,
                  });
                  if (httpToolRuntimeContext) {
                    httpToolRuntimeContext = {
                      ...httpToolRuntimeContext,
                      flowSlots: sessionFlowSlots,
                      conversation: {
                        ...((httpToolRuntimeContext.conversation as Record<string, unknown>) ?? {
                          id: conversation.id,
                        }),
                        flowSlots: sessionFlowSlots,
                      },
                    };
                  }
                } catch (resolveErr) {
                  log.warn({ err: resolveErr }, "embratur resolve before check-in failed");
                }
              }

              if (unifiedSpineMode !== "off") {
                const sandboxGate = gateLlmToolCall({
                  toolName: row.name,
                  turnContext: resolveSpineCtx(),
                  alreadyCalledThisTurn: existingNames,
                  capabilityGraph,
                  sessionFacts,
                  flowSlots: sessionFlowSlots,
                });
                if (!sandboxGate.allowed && sandboxGate.blockJson) {
                  return finishToolCall(sandboxGate.blockJson);
                }
              } else if (isCheckInCompletionToolName(row.name)) {
                if (!hasCompleteEmbraturFields(sessionFlowSlots as Record<string, unknown>)) {
                  return finishToolCall(buildEmbraturIncompleteToolError(sessionFlowSlots));
                }
              }

              const maxCalls =
                connectedToolMaxCalls.get(row.id) ?? connectedToolMaxCalls.get(name) ?? null;
              const countKey = row.id;
              if (maxCalls != null && (toolCallCounts[countKey] ?? 0) >= maxCalls) {
                return finishToolCall(
                  JSON.stringify({
                    ok: false,
                    skipped: true,
                    reason: "max_calls_per_conversation",
                    message:
                      "Limite de chamadas desta ferramenta nesta conversa atingido. Responda ao cliente com os dados já obtidos.",
                  }),
                );
              }
              toolCallCounts[countKey] = (toolCallCounts[countKey] ?? 0) + 1;
              let args: Record<string, unknown> = {};
              try {
                const p = JSON.parse(argsJson || "{}");
                if (p && typeof p === "object" && !Array.isArray(p)) args = p as Record<string, unknown>;
              } catch {
                return finishToolCall(JSON.stringify({ ok: false, error: "invalid_json_arguments" }));
              }
              const exec =
                row.toolType === "GOOGLE_CALENDAR"
                  ? await runGoogleCalendarTool({
                      tool: row,
                      llmArgs: args,
                      organizationId,
                      botId: bot.id,
                      conversationId: conversation.id,
                      executionSource: "native_agent",
                    })
                  : row.toolType === "CAL_COM"
                    ? await runCalComTool({
                        tool: row,
                        llmArgs: args,
                        organizationId,
                        botId: bot.id,
                        conversationId: conversation.id,
                        executionSource: "native_agent",
                        runtimeSampleContext: httpToolRuntimeContext,
                      })
                    : isStripeAutomationTool(row)
                      ? await runStripeTool({
                          tool: row,
                          llmArgs: args,
                          organizationId,
                          botId: bot.id,
                          conversationId: conversation.id,
                          executionSource: "native_agent",
                        })
                      : isMercadoPagoAutomationTool(row)
                        ? await runMercadoPagoTool({
                            tool: row,
                            llmArgs: args,
                            organizationId,
                            botId: bot.id,
                            conversationId: conversation.id,
                            executionSource: "native_agent",
                          })
                      : await runAutomationHttpLikeTool({
                      tool: row,
                      llmArgs: args,
                      organizationId,
                      botId: bot.id,
                      conversationId: conversation.id,
                      executionSource: "native_agent",
                      runtimeSampleContext: httpToolRuntimeContext,
                    });
              const extracted = extractFlowSlotsFromToolExchange({
                llmArgs: args,
                responseText: exec.responseText,
                ok: exec.ok,
              });
              if (Object.keys(extracted).length > 0) {
                sessionFlowSlots = { ...sessionFlowSlots, ...extracted };
              }
              sessionFlowSlots = mergeEmbraturReferenceCatalogIntoFlowSlots(sessionFlowSlots, {
                name,
                ok: exec.ok,
                preview: exec.responseText,
                structuredPayload: parseToolCallOutcomeFromJson(name, JSON.stringify({
                  ok: exec.ok,
                  bodyPreview: exec.responseText.slice(0, 12_000),
                })).structuredPayload,
              });
              if (Object.keys(extracted).length > 0 || sessionFlowSlots.__embraturReferenceCatalog) {
                if (httpToolRuntimeContext) {
                  httpToolRuntimeContext = {
                    ...httpToolRuntimeContext,
                    flowSlots: sessionFlowSlots,
                    conversation: {
                      ...((httpToolRuntimeContext.conversation as Record<string, unknown>) ?? {
                        id: conversation.id,
                      }),
                      flowSlots: sessionFlowSlots,
                    },
                  };
                }
                if (historyOverride == null) {
                  const persistSlots: AutomationFlowSlots = { ...extracted };
                  const catalogRaw = sessionFlowSlots.__embraturReferenceCatalog;
                  if (typeof catalogRaw === "string" && catalogRaw.trim()) {
                    persistSlots.__embraturReferenceCatalog = catalogRaw;
                  }
                  if (Object.keys(persistSlots).length > 0) {
                    try {
                      await mergeFlowSlotsAutomationContext({
                        organizationId,
                        conversationId: conversation.id,
                        botId: bot.id,
                        flowSlots: persistSlots,
                      });
                    } catch (err) {
                      log.warn({ err, conversationId: conversation.id }, "merge flow slots failed");
                    }
                  }
                }
              }
              return finishToolCall(
                JSON.stringify({
                  ok: exec.ok,
                  statusCode: exec.statusCode,
                  bodyPreview: exec.responseText.slice(0, 12_000),
                  error: exec.error,
                  ...(exec.autoFilledFields?.length
                    ? { autoFilledFields: exec.autoFilledFields.slice(0, 20) }
                    : {}),
                }),
              );
            }
            // Reply-only: bloquear tools nativas novas (escalonamento incluso)
            if (executionHints?.replyOnlyRetry) {
              const priorNative = (executionHints.priorSuccessfulToolOutcomes ?? []).find((t) =>
                toolsMatchAlias(t.name, name),
              );
              if (priorNative) {
                return finishToolCall(
                  JSON.stringify({
                    ok: true,
                    skipped: true,
                    reason: "reply_only_retry_reuse",
                    bodyPreview: priorNative.preview.slice(0, 1500),
                    message:
                      "Resultado já obtido neste turno. Não volte a chamar a ferramenta — responda ao cliente.",
                  }),
                );
              }
              return finishToolCall(
                JSON.stringify({
                  ok: false,
                  skipped: true,
                  reason: "reply_only_retry_block_new_tool",
                  message:
                    "Retry de qualidade: proibido invocar novas ferramentas. Escreva apenas a resposta ao cliente.",
                }),
              );
            }
            // Política de turno: bloquear side-effects mutáveis ANTES de executeNativeTool
            const nativeExisting = toolRoundOutcomes.map((t) => t.name);
            const nativeBlock =
              turnPolicyPreExecBlockReasonForTurn(name, nativeExisting, turnPolicy);
            if (nativeBlock) {
              return finishToolCall(
                JSON.stringify({
                  ok: false,
                  skipped: true,
                  reason: "turn_policy_exclusive",
                  message: nativeBlock,
                }),
              );
            }
            const nativeCapBlock = capabilityPreExecBlockReason(
              name,
              capabilityGraph,
              sessionFacts,
              nativeExisting,
            );
            if (nativeCapBlock) {
              return finishToolCall(
                JSON.stringify({
                  ok: false,
                  skipped: true,
                  reason: "capability_graph_precondition",
                  message: nativeCapBlock,
                }),
              );
            }
            return finishToolCall(
              await executeNativeTool({
                name,
                argsJson,
                organizationId,
                botId: bot.id,
                conversationId: conversation.id,
                flags,
                allowedTagIds,
                log,
                pinnedArticleIds,
                userMessage,
                kbSearchQuery,
                kbHistory: kbHistoryForSearch,
                knowledgeEngine: knowledgeEngine ?? undefined,
              }),
            );
          },
          signal,
        });
        replyText = r.text.trim();
        trackPlatformCreditsUsage(r.usage, model);
        completedToolRounds = r.toolRounds;
        ex?.info(
          { id: "llm", name: "Modelo + tools" },
          "Geração com ferramentas concluída",
          { output: { replyChars: replyText.length, toolRounds: completedToolRounds } },
        );
      } catch (err) {
        const timedOut =
          err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError" || /timeout|aborted/i.test(err.message));
        log.warn(
          { err, botId: bot.id, timedOut, timeoutMs: NATIVE_AGENT_LLM_TIMEOUT_MS },
          "OpenAI tool chat failed; falling back to plain chat",
        );
        ex?.warn({ id: "llm", name: "Modelo + tools" }, "Falha com tools — fallback para chat simples", {
          stack: err instanceof Error ? err.stack : undefined,
          output: {
            toolsAlreadyRun: toolRoundOutcomes.length,
            rateLimitLikely: err instanceof Error && /HTTP 429|rate.?limit/i.test(err.message),
          },
        });
        try {
          const r = await invokeLlmTextGeneration({
            provider,
            apiKey,
            model,
            apiBaseUrl,
            temperature,
            maxTokens,
            system: systemForLlm,
            history,
            userMessage,
            signal: nativeAgentLlmAbortSignal(),
          });
          replyText = r.text;
          trackPlatformCreditsUsage(r.usage, model);
          ex?.info({ id: "llm", name: "Modelo (fallback)" }, "Resposta após fallback sem tools", {
            output: { replyChars: replyText.length },
          });
        } catch (fallbackErr) {
          log.warn(
            { err: fallbackErr, botId: bot.id, toolsAlreadyRun: toolRoundOutcomes.length },
            "OpenAI plain chat fallback also failed",
          );
          ex?.warn(
            { id: "llm", name: "Modelo (fallback)" },
            "Fallback sem tools também falhou",
            {
              stack: fallbackErr instanceof Error ? fallbackErr.stack : undefined,
              output: { toolsAlreadyRun: toolRoundOutcomes.length },
            },
          );
          replyText = "";
        }
      }
    } else if (isGeminiProvider(provider)) {
      ex?.info({ id: "llm", name: "Gemini" }, "Geração sem tools (Gemini)");
      const r = await invokeLlmTextGeneration({
        provider,
        apiKey,
        model,
        apiBaseUrl,
        temperature,
        maxTokens,
        system: systemForLlm,
        history,
        userMessage,
        signal,
      });
      replyText = r.text;
      trackPlatformCreditsUsage(r.usage, model);
      ex?.info({ id: "llm", name: "Gemini" }, "Resposta Gemini", { output: { replyChars: replyText.length } });
    } else {
      ex?.info({ id: "llm", name: "OpenAI chat" }, "Geração sem tools (OpenAI)");
      const r = await invokeLlmTextGeneration({
        provider,
        apiKey,
        model,
        apiBaseUrl,
        temperature,
        maxTokens,
        system: systemForLlm,
        history,
        userMessage,
        signal,
        onTokenDelta,
      });
      replyText = r.text;
      trackPlatformCreditsUsage(r.usage, model);
      ex?.info({ id: "llm", name: "OpenAI chat" }, "Resposta OpenAI", { output: { replyChars: replyText.length } });
    }
  } catch (err) {
    log.warn({ err, botId: bot.id, provider }, "Agent bot native fallback generation failed");
    ex?.error({ id: "llm", name: "Geração" }, err instanceof Error ? err.message : String(err), {
      stack: err instanceof Error ? err.stack : undefined,
      output: { toolsAlreadyRun: toolRoundOutcomes.length },
    });
    if (toolRoundOutcomes.length === 0) {
      return EMPTY_NATIVE_CORE_RESULT;
    }
    replyText = "";
  }

  if (toolRoundOutcomes.length > 0) {
    completedToolRounds = Math.max(completedToolRounds, 1);
  }

  if (!replyText && toolRoundOutcomes.length > 0 && toolCallNotify.forceDeliveryEnabled) {
    /* Entrega determinística de preview de tools desactivada — o LLM ou augmentStallWithKnowledge trata a síntese. */
  }

  if (
    flags.knowledge_search &&
    shouldForceKnowledgeDelivery({
      replyText,
      kbHasUsefulExcerpts,
      kbCoversQuery: proactiveCoversQuery || knowledgeToolFoundUsefulExcerpts(toolRoundOutcomes, kbSearchQuery),
      toolOutcomes: toolRoundOutcomes,
      configuredStallMessages,
      userMessage,
      forceDeliveryEnabled: toolCallNotify.forceDeliveryEnabled,
      forceKnowledgeRescue: toolCallNotify.forceKnowledgeRescue,
    })
  ) {
    ex?.warn({ id: "stall", name: "Correção de resposta" }, "Resposta parece stall ou deflexão — augment RAG");
    try {
      const fixed = await augmentStallWithKnowledge({
        organizationId,
        botId: bot.id,
        userMessage,
        systemInstructions,
        history,
        provider,
        apiKey,
        model,
        apiBaseUrl,
        temperature,
        maxTokens,
        signal,
        log,
        pinnedArticleIds,
        proactiveAppendix: kbProactiveAppendix,
      });
      if (fixed.trim() && hasSubstantiveAgentReplyToCustomer(fixed, configuredStallMessages)) {
        replyText = fixed.trim();
      }
    } catch (stallErr) {
      log.warn({ err: stallErr, botId: bot.id }, "augmentStallWithKnowledge failed after rate-limit path");
    }
  }

  // Stall / vazio após tools HTTP (incl. Scheduler com monitored=false) → reforçar com factos da tool.
  if (
    shouldForceDeliveryAfterTools({
      toolOutcomes: toolRoundOutcomes,
      replyText,
      forceDeliveryEnabled: toolCallNotify.forceDeliveryEnabled,
      forceDeliveryTools: toolCallNotify.forceDeliveryTools,
    }) ||
    shouldEnsureToolResultFollowUp({
      ensureResultDelivered: toolCallNotify.ensureResultDelivered,
      toolOutcomes: toolRoundOutcomes,
      replyText,
    })
  ) {
    ex?.warn(
      { id: "tool_delivery", name: "Entrega de resultado" },
      "Resposta final não entregou resultado das ferramentas — reforço automático",
      {
        input: {
          tools: toolRoundOutcomes.map((t) => t.name).slice(0, 8),
          replyChars: replyText.length,
        },
      },
    );
    const reinforced = await augmentReplyWithToolOutcomes({
      userMessage,
      draftReply: replyText,
      toolOutcomes: toolRoundOutcomes,
      systemInstructions: systemForLlm,
      history,
      provider,
      apiKey,
      model,
      apiBaseUrl,
      temperature,
      maxTokens,
      signal,
      log,
    });
    if (reinforced.trim() && hasSubstantiveAgentReplyToCustomer(reinforced, configuredStallMessages)) {
      replyText = reinforced.trim();
    }
  }

  // Última linha: forçar Modelo S1 após consultar_reserva (C3) e nunca sair vazio após tools OK.
  const quoteChoiceTurn = guestSelectedQuoteOption({
    userMessage,
    lastAssistantMessage: lastAssistantForPolicy,
    flowSlots: sessionFlowSlots,
  });
  const quoteDiscountObjectionTurn =
    assistantIsQuoteOptionsList(lastAssistantForPolicy) &&
    messageLooksLikeQuoteDiscountObjection(userMessage);
  const quoteCategoryInfoTurn = guestAsksQuoteCategoryInfo({
    userMessage,
    lastAssistantMessage: lastAssistantForPolicy,
    flowSlots: sessionFlowSlots,
  });
  const postLlmHandoffGap = analyzePromisedHandoffGap({
    userMessage,
    replyText,
    lastAssistantMessage: lastAssistantForPolicy,
    flowSlots: sessionFlowSlots,
    turnPolicy: turnPolicyForRescue,
    toolOutcomes: toolRoundOutcomes,
  });
  const handoffRescueTurn = postLlmHandoffGap.required;
  const shouldSynthesizeReply =
    toolRoundOutcomes.some((t) => t.ok) ||
    (toolRoundOutcomes.some(
      (t) =>
        t.ok === false &&
        /(?:consultar[_-]?)?disponibilidade|availability/i.test(t.name),
    ) &&
      isShortAffirmativeConfirmation(userMessage)) ||
    (toolRoundOutcomes.some((t) => t.ok === false && /^call_human$/i.test(t.name)) &&
      quoteChoiceTurn) ||
    quoteChoiceTurn ||
    quoteCategoryInfoTurn ||
    quoteDiscountObjectionTurn ||
    handoffRescueTurn;
  if (shouldSynthesizeReply) {
    const synthesized = ensureDeliveringReply({
      replyText,
      toolOutcomes: toolRoundOutcomes,
      userMessage,
      lastAssistantMessage: lastAssistantForPolicy,
      flowSlots: sessionFlowSlots,
      configuredStallMessages,
      promptIr: unifiedSpineMode !== "off" ? resolveSpineCtx().promptIr : undefined,
    });
    if (synthesized.replaced && synthesized.reply.trim()) {
      replyText = synthesized.reply.trim();
      ex?.warn(
        { id: "reply_synthesizer", name: "Reply Synthesizer" },
        JSON.stringify({ reason: synthesized.reason, afterChars: replyText.length }),
      );
    }
    const rescueAfterSynth =
      !callHumanSucceededInOutcomes(toolRoundOutcomes) &&
      (isKnowledgeGapSynthesizerReason(synthesized.reason) ||
        isEscalationHandoffSynthesizerReason(synthesized.reason) ||
        handoffRescueTurn);
    if (rescueAfterSynth) {
      try {
        const handoff = await callHumanForConversationForOrg(prisma, {
          organizationId,
          conversationId: conversation.id,
          reason: isKnowledgeGapSynthesizerReason(synthesized.reason)
            ? "KB_GAP — informação ausente na base de conhecimento"
            : buildCallHumanRescueReason({
                userMessage,
                synthesizerReason: synthesized.reason,
              }),
          userMessageSnippet: userMessage,
          botId: bot.id,
          log,
        });
        toolRoundOutcomes.push({
          name: "call_human",
          ok: true,
          preview: JSON.stringify({ ok: true, message: handoff.payload.message }),
          monitored: false,
        });
        sessionFlowSlots = appendSessionSatisfiedToolName(sessionFlowSlots, "call_human");
        ex?.info(
          { id: "handoff_rescue", name: "Handoff Rescue" },
          isKnowledgeGapSynthesizerReason(synthesized.reason)
            ? "call_human automático após lacuna na base de conhecimento"
            : "call_human automático após contrato/synthesizer de handoff",
        );
      } catch (err) {
        log.warn({ err, conversationId: conversation.id }, "call_human handoff rescue failed");
        ex?.warn(
          { id: "handoff_rescue", name: "Handoff Rescue" },
          "Falha ao invocar call_human no rescue pós-synthesizer",
          { stack: err instanceof Error ? err.stack : undefined },
        );
      }
    }
    for (const t of toolRoundOutcomes) {
      if (t.ok === false) continue;
      if (!/(?:consultar[_-]?)?disponibilidade|availability/i.test(t.name)) continue;
      const catalogPatch = quoteOptionsCatalogSlotPatchFromAvailabilityOutcome(t);
      if (catalogPatch) {
        sessionFlowSlots = { ...sessionFlowSlots, ...catalogPatch };
      }
    }
    if (isNonDeliveringAgentReply(replyText, configuredStallMessages)) {
      const deterministic = buildDeterministicReplyFromToolOutcomes(toolRoundOutcomes);
      if (
        deterministic.trim() &&
        !isNonDeliveringAgentReply(deterministic, configuredStallMessages)
      ) {
        replyText = deterministic.trim();
        ex?.warn(
          { id: "reply_synthesizer", name: "Reply Synthesizer" },
          JSON.stringify({ reason: "deterministic_fallback", afterChars: replyText.length }),
        );
      }
    }
  }

  const finalHandoffGap = analyzePromisedHandoffGap({
    userMessage,
    replyText,
    lastAssistantMessage: lastAssistantForPolicy,
    flowSlots: sessionFlowSlots,
    turnPolicy: turnPolicyForRescue,
    toolOutcomes: toolRoundOutcomes,
  });
  if (historyOverride == null && finalHandoffGap.required) {
    try {
      const handoff = await callHumanForConversationForOrg(prisma, {
        organizationId,
        conversationId: conversation.id,
        reason: buildPromisedHandoffRescueReason({
          userMessage,
          trigger: finalHandoffGap.trigger,
          synthesizerReason: "escalation_call_human_missing",
        }),
        userMessageSnippet: userMessage,
        botId: bot.id,
        log,
      });
      toolRoundOutcomes.push({
        name: "call_human",
        ok: true,
        preview: JSON.stringify({ ok: true, message: handoff.payload.message }),
        monitored: false,
      });
      sessionFlowSlots = appendSessionSatisfiedToolName(sessionFlowSlots, "call_human");
      ex?.info(
        { id: "handoff_rescue", name: "Handoff Rescue" },
        finalHandoffGap.trigger === "reply_promises_transfer"
          ? "call_human pós-LLM — resposta prometeu handoff sem tool"
          : "call_human pós-LLM — contrato/playbook exigia handoff",
      );
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "post-LLM promised handoff rescue failed");
      ex?.warn(
        { id: "handoff_rescue", name: "Handoff Rescue" },
        "Falha ao invocar call_human no enforcement pós-LLM",
        { stack: err instanceof Error ? err.stack : undefined },
      );
    }
  }

  // S4c “não” / N=1 titular “sim”: template dos 6.
  // N≥2 titular “sim”: forçar pergunta S4c (nunca saltar para Embratur).
  // partySize null ≠ N=1 (bug 17:32: n1_skip_s4c com partySize:null pulou S4c).
  let partySizeNow = readPartySize(sessionFlowSlots);
  if (partySizeNow == null) {
    for (const t of toolRoundOutcomes) {
      if (t.ok === false) continue;
      const payload =
        t.structuredPayload ??
        (typeof t.preview === "string" && t.preview.trim().startsWith("{")
          ? (() => {
              try {
                return JSON.parse(t.preview);
              } catch {
                return null;
              }
            })()
          : null);
      const f = extractReservationDisplayFields(payload);
      if (f.guests != null && f.guests > 0) {
        partySizeNow = f.guests;
        sessionFlowSlots = { ...sessionFlowSlots, guestsQuantity: f.guests };
        break;
      }
    }
  }
  const titularSim =
    /^(sim|ok|okay|certo|confirmo|yes)$/i.test(userMessage.trim()) &&
    assistantIsTitularMirrorConfirm(lastAssistantForPolicy);
  const n1TitularConfirm = titularSim && partySizeNow != null && partySizeNow <= 1;
  const n2TitularConfirm = titularSim && partySizeNow != null && partySizeNow >= 2;
  const replyIsInvalidN1Companion =
    partySizeNow != null &&
    partySizeNow <= 1 &&
    (assistantIsCompanionOptInPrompt(replyText) ||
      /0\s+acompanhante|\+\s*0\s+acompanhante|1\s+hóspedes?\s+no\s+total/i.test(replyText));
  if (
    n2TitularConfirm &&
    !assistantIsCompanionOptInPrompt(replyText) &&
    !replyLooksLikeModeloS9(replyText)
  ) {
    replyText = buildModeloS4cCompanionOptIn(partySizeNow!);
    ex?.warn(
      { id: "reply_synthesizer", name: "Reply Synthesizer" },
      JSON.stringify({ reason: "companion_s4c", afterChars: replyText.length, partySize: partySizeNow }),
    );
  } else {
    const needsS9TemplateOnly =
      !replyLooksLikeModeloS9(replyText) &&
      (replyIsInvalidN1Companion ||
        (assistantIsCompanionOptInPrompt(lastAssistantForPolicy) &&
          isCompanionRegistrationDeclined(userMessage)) ||
        n1TitularConfirm);
    if (needsS9TemplateOnly && sessionHasEmbraturReference(toolRoundOutcomes, sessionFlowSlots)) {
      replyText = buildModeloS9TravelFormTemplateFromToolOutcomes();
      const catalog = readEmbraturReferenceCatalogFromFlowSlots(sessionFlowSlots);
      const fromCatalog = catalog ? buildModeloS9TemplateFromCatalog(catalog) : null;
      if (fromCatalog) replyText = fromCatalog;
      ex?.warn(
        { id: "reply_synthesizer", name: "Reply Synthesizer" },
        JSON.stringify({
          reason: replyIsInvalidN1Companion || n1TitularConfirm ? "n1_skip_s4c" : "embratur_s9_session",
          afterChars: replyText.length,
          partySize: partySizeNow,
        }),
      );
    } else if (needsS9TemplateOnly) {
      ex?.warn(
        { id: "reply_synthesizer", name: "Reply Synthesizer" },
        JSON.stringify({
          reason: "s9_blocked_no_embratur_reference",
          partySize: partySizeNow,
        }),
      );
    }
  }

  // Máquina S9→S9b→S10 (antes vivia só no Orchestrator).
  if (historyOverride == null) {
    try {
      sessionFlowSlots = applyConfirmationPhaseTransitions({
        baseFlowSlots: sessionFlowSlots,
        toolOutcomes: toolRoundOutcomes,
        confirmationPrerequisiteTools: turnPolicy.confirmationPrerequisiteTools,
        completionToolHints: turnPolicy.completionToolHints,
        userMessage,
        lastAssistantPreview: replyText,
      }) as AutomationFlowSlots;
      if (
        messageLooksLikePostGateFormData(userMessage) ||
        sessionFlowSlots[EMBRATUR_RESOLUTION_PENDING_SLOT] === true ||
        sessionFlowSlots[EMBRATUR_RESOLUTION_PENDING_SLOT] === "true" ||
        (isCompletionReady(sessionFlowSlots) &&
          !hasCompleteEmbraturFields(sessionFlowSlots as Record<string, unknown>))
      ) {
        sessionFlowSlots = await maybeResolveEmbraturFlowSlots({
          organizationId,
          bot,
          conversation,
          message,
          log,
          behaviorConfig: behaviorConfigObj,
          userMessage,
          flowSlots: sessionFlowSlots,
          kbPrefetchAppendix: kbProactiveAppendix || input.kbPrefetchAppendix,
        });
      }
      if (Object.keys(sessionFlowSlots).length > 0) {
        await mergeFlowSlotsAutomationContext({
          organizationId,
          conversationId: conversation.id,
          botId: bot.id,
          flowSlots: sessionFlowSlots,
        });
      }
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "confirmation phase transitions failed");
    }
  }

  if (toolRoundOutcomes.length > 0 && historyOverride == null) {
    try {
      await mergeNativeToolRoundAutomationContext({
        organizationId,
        conversationId: conversation.id,
        botId: bot.id,
        toolRound: {
          at: new Date().toISOString(),
          toolCount: toolRoundOutcomes.length,
          tools: toolRoundOutcomes.map(({ name, ok, preview }) => ({ name, ok, preview })),
          resultDeliveredToCustomer: hasSubstantiveAgentReplyToCustomer(replyText, configuredStallMessages),
        },
        toolCallCounts,
        ...(Object.keys(sessionFlowSlots).length > 0 ? { flowSlots: sessionFlowSlots } : {}),
      });
    } catch (err) {
      log.warn({ err, conversationId: conversation.id }, "merge native tool round context failed");
    }
  }

  const interimNotify = pendingToolCallInterim.data;
  if (
    interimNotify &&
    !interimNotify.sent &&
    !sandboxReply &&
    effectiveContactId &&
    toolCallNotify.enabled &&
    !hasSubstantiveAgentReplyToCustomer(replyText, configuredStallMessages)
  ) {
    await sendToolCallInterimNotify({
      organizationId,
      botId: bot.id,
      conversationId: conversation.id,
      contactId: effectiveContactId,
      body: interimNotify.body,
      log,
      executionLog: ex,
      toolNames: interimNotify.toolNames,
      round: interimNotify.round,
      usedAgentStallText: interimNotify.usedAgentStallText,
    });
    pendingToolCallInterim.data = null;
  }

  const priorAgentReplies = history
    .filter((h) => h.role === "assistant")
    .map((h) => h.content)
    .slice(-4);
  const qualitySignals = analyzeLiveExecutionQuality({
    userMessage,
    replyText,
    toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
      name,
      ok,
      preview,
      structuredPayload,
    })),
    outboundSent: false,
    priorAgentReplies,
  });
  if (qualitySignals.length > 0) {
    ex?.info(
      { id: "quality", name: "Análise de qualidade" },
      `${qualitySignals.length} sinal(is) de qualidade detectado(s)`,
      {
        output: {
          replyPreview: replyText.slice(0, 2000),
          signals: qualitySignals,
        },
      },
    );
    for (const signal of qualitySignals) {
      const logFn = signal.severity === "error" ? ex?.error.bind(ex) : ex?.warn.bind(ex);
      logFn?.(
        { id: "quality", name: signal.title },
        signal.detail,
        {
          output: {
            kind: signal.kind,
            toolName: signal.toolName,
            toolPreview: signal.toolPreview?.slice(0, 500),
            replyPreview: signal.replyPreview?.slice(0, 500),
            suggestedActions: signal.suggestedActions,
          },
        },
      );
    }

    const groundingEstablishment = resolveEstablishmentInConversation({
      userMessage,
      lastAssistantMessage: lastAssistantForPolicy,
      flowSlots: sessionFlowSlots,
    });
    const groundingRescue = applyKnowledgeGroundingRescue({
      replyText,
      qualitySignals,
      toolOutcomes: toolRoundOutcomes,
      configuredStallMessages,
      groundedReply: buildDeterministicReplyFromKnowledge({
        userMessage,
        proactiveAppendix: kbProactiveAppendix,
        toolOutcomes: toolRoundOutcomes,
        establishmentName: groundingEstablishment,
      }),
    });
    if (groundingRescue.applied) {
      replyText = groundingRescue.replyText;
      ex?.warn(
        { id: "kb_grounding", name: "KB Grounding Rescue" },
        "Resposta substituída por síntese determinística da base de conhecimento",
        {
          output: {
            reason: groundingRescue.reason,
            establishment: groundingEstablishment ?? undefined,
            afterChars: replyText.length,
          },
        },
      );
    }
  }

  const agentSupervisor = parseAgentSupervisorFromBehavior(profile.behaviorConfig);
  const supervisorMode = engineConfig.supervisorMode ?? "both";
  let llmSupervisorApproved: boolean | null = null;
  let llmSupervisorSummary: string | undefined;
  if (
    agentSupervisor.enabled &&
    supervisorMode !== "structural" &&
    replyText.trim()
  ) {
    const successfulTools = toolRoundOutcomes.filter((t) => t.ok);
    const toolSummary =
      toolRoundOutcomes.length > 0
        ? toolRoundOutcomes.map((t) => `${t.name}: ${t.ok ? "ok" : "fail"} — ${t.preview.slice(0, 200)}`).join("\n")
        : "(nenhuma ferramenta invocada)";
    // EIL: resumo compacto de facts (sem playbook / regras de domínio)
    let eilFactsSummary = "";
    try {
      const { isEilEnabled, resolveEilTurn } = await import("./agent-engine/eil/index.js");
      if (isEilEnabled(profile.behaviorConfig as Record<string, unknown>)) {
        const eil = resolveEilTurn({
          behaviorConfig: profile.behaviorConfig as Record<string, unknown>,
          userMessage,
          toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
            name,
            ok,
            preview,
            structuredPayload,
          })),
          replyText,
        });
        const factEntries = Object.entries(eil.snapshot.facts).slice(0, 24);
        eilFactsSummary =
          factEntries.length > 0
            ? `Facts (EIL):\n${factEntries.map(([k, v]) => `- ${k}=${JSON.stringify(v)}`).join("\n")}\n` +
              (eil.snapshot.violations.length
                ? `Constraint violations: ${eil.snapshot.violations.map((v) => v.policyId).join(", ")}\n`
                : "")
            : "";
      }
    } catch {
      /* EIL opcional — não bloqueia supervisor LLM */
    }
    unifiedSpine.refresh({
      behaviorConfig: profile.behaviorConfig as Record<string, unknown>,
      toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
        name,
        ok,
        preview,
        structuredPayload,
      })),
      memory: { flowSlots: sessionFlowSlots },
      phase: "validate",
      executionLog: ex,
    });
    const turnContext = resolveSpineCtx();
    const contractSummary = formatExecutionContractForSupervisor(turnContext.executionContract);
    const contractAlerts = executionContractViolationAlerts(turnContext.executionContract);
    const supervisorPrompt =
      "És um supervisor de qualidade de atendimento. Responde em JSON com approved (boolean) e summary (string).\n" +
      "Critérios:\n" +
      "- Avalia coerência da resposta com o **resultado das ferramentas** (ok/fail e dados), não com a literalidade do texto OCR/transcrição.\n" +
      "- **Contrato de execução (estruturado):** approved=false se o contrato abaixo tiver violações ou tools obrigatórias pendentes.\n" +
      "- Se uma ou mais tools HTTP devolveram sucesso (ok/2xx) e a resposta do agente confirma o próximo passo natural do fluxo " +
      "(pedir próximo documento, confirmar envio, avançar etapa), approved=true **desde que** o contrato de execução esteja satisfeito.\n" +
      "- Não rejeites só porque a mensagem do cliente é uma transcrição de imagem/[Transcrição de imagem] ou porque a descrição visual " +
      "não «parece» o tipo de ficheiro esperado, quando a tool de upload/processamento já correu com sucesso.\n" +
      "- approved=false se a resposta for só espera («Só um momento», «Aguarde», «vou verificar») sem factos, " +
      "especialmente quando a base de conhecimento já tinha excertos ou buscar_conhecimento devolveu found=true.\n" +
      "- approved=false se a resposta contradisser factos das tools, inventar dados, ou for claramente insegura/incorrecta.\n" +
      "- approved=false se transfer_to_team/call_human/set_conversation_status correu mas o contrato proíbe escalonamento neste turno.\n" +
      "- Se houver Constraint violations (EIL), approved=false.\n" +
      "- Turnos de recolha de dados (perguntas do agente, pedidos de documento) sem tool necessária: approved=true se a pergunta for adequada.";
    const supervisorUser =
      `Cliente: ${userMessage.slice(0, 1500)}\n\n` +
      `Contrato de execução:\n${contractSummary}\n` +
      (contractAlerts.length > 0
        ? `Alertas do contrato (se persistirem → approved=false): ${contractAlerts.join("; ")}\n\n`
        : "") +
      `KB proactiva com excertos úteis: ${kbHasUsefulExcerpts ? "sim" : "não"}\n` +
      `Tools com sucesso nesta ronda: ${successfulTools.length}/${toolRoundOutcomes.length}\n` +
      `Ferramentas:\n${toolSummary}\n\n` +
      (eilFactsSummary ? `${eilFactsSummary}\n` : "") +
      `Resposta proposta:\n${replyText.slice(0, 2500)}`;
    try {
      let supervisorText = "";
      const r = await invokeLlmTextGeneration({
        provider,
        apiKey,
        model,
        apiBaseUrl,
        temperature: 0.2,
        maxTokens: 256,
        system: supervisorPrompt,
        history: [],
        userMessage: supervisorUser,
        signal,
      });
      supervisorText = r.text;
      let approved = true;
      let summary = supervisorText.slice(0, 500);
      try {
        const jsonMatch = supervisorText.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(jsonMatch?.[0] ?? supervisorText) as {
          approved?: boolean;
          summary?: string;
        };
      if (typeof parsed.approved === "boolean") approved = parsed.approved;
      if (typeof parsed.summary === "string" && parsed.summary.trim()) summary = parsed.summary.trim();
      } catch {
        approved = !/\b(não|nao|incorrect|wrong|hallucin|incorret|rejeit)\b/i.test(supervisorText);
      }
      llmSupervisorApproved = approved;
      llmSupervisorSummary = summary;
      // Stall final com KB relevante: resgatar só quando a política de KB o permitir (não em turnos HTTP/fluxo).
      if (
        shouldForceKnowledgeDelivery({
          replyText,
          kbHasUsefulExcerpts,
          kbCoversQuery: proactiveCoversQuery || knowledgeToolFoundUsefulExcerpts(toolRoundOutcomes, kbSearchQuery),
          toolOutcomes: toolRoundOutcomes,
          configuredStallMessages,
          userMessage,
          forceDeliveryEnabled: toolCallNotify.forceDeliveryEnabled,
          forceKnowledgeRescue: toolCallNotify.forceKnowledgeRescue,
        })
      ) {
        approved = false;
        summary = `${summary} [auto: stall com KB disponível — rejeitado]`.slice(0, 500);
      }
      // Override defensivo: tools OK + resposta substantiva → não marcar falso negativo por OCR
      // NÃO forçar aprovação se o próprio supervisor LLM apontou invenção, ou se violou política de turno.
      const toolReportsNotFound = toolRoundOutcomes.some((t) => /"found"\s*:\s*false/i.test(t.preview));
      const isForcedKbDump = FORCED_KB_REPLY_PREFIX_RE.test(replyText);
      const llmFlagsInvention = /invent|alucin|não podem ser validados|nao podem ser validados|não suportad|nao suportad/i.test(
        summary,
      );
      const policyAlerts = (() => {
        if (contractAlerts.length > 0) return contractAlerts;
        const names = toolRoundOutcomes.map((t) => t.name);
        const compiledPolicy = turnContext.promptContract.turnPolicy;
        const pair = findForbiddenPairViolation(names, compiledPolicy.forbiddenSameTurnPairs);
        const turnAlerts = validateToolOutcomesAgainstTurnPolicy(
          toolRoundOutcomes.map(({ name, ok, preview }) => ({ name, ok, preview })),
          compiledPolicy,
        );
        return pair ? [`${pair.a}+${pair.b}`] : turnAlerts;
      })();
      if (contractAlerts.length > 0) {
        approved = false;
        summary = `${summary} [contrato: ${contractAlerts.join("; ")}]`.slice(0, 500);
      }
      if (
        !approved &&
        successfulTools.length > 0 &&
        hasSubstantiveAgentReplyToCustomer(replyText, configuredStallMessages) &&
        !(isForcedKbDump && (toolReportsNotFound || hasNonKnowledgeToolsThisTurn(toolRoundOutcomes))) &&
        !llmFlagsInvention &&
        policyAlerts.length === 0 &&
        contractAlerts.length === 0
      ) {
        approved = true;
        summary = `${summary} [auto: tools OK — aprovado por coerência com resultado da ferramenta]`.slice(0, 500);
      }
      // Manter flags exportadas alinhadas com o override (strict mode lê llmSupervisorApproved).
      llmSupervisorApproved = approved;
      llmSupervisorSummary = summary;
      const supLog = approved ? ex?.info.bind(ex) : ex?.warn.bind(ex);
      supLog?.(
        { id: "supervisor", name: "Agente supervisor" },
        approved ? "Supervisor aprovou a resposta" : "Supervisor sinalizou possível problema",
        { output: { approved, summary, replyPreview: replyText.slice(0, 500) } },
      );
    } catch (err) {
      log.warn({ err, botId: bot.id }, "agent supervisor review failed");
      ex?.warn({ id: "supervisor", name: "Agente supervisor" }, "Revisão do supervisor falhou", {
        stack: err instanceof Error ? err.stack : undefined,
      });
    }
  }

  if (replyText.trim()) {
    replyText = sanitizeOutboundAgentReply(replyText);
  }

  if (replyText.trim() && memoryEngineConfig.intelligentMemoryEnabled) {
    const memoryEngine = MemoryEngineService.fromKind(engineConfig.memory);
    const saveResult = await memoryEngine.saveTurn({
      organizationId,
      conversationId: conversation.id,
      botId: bot.id,
      contactId: effectiveContactId,
      userMessage,
      assistantMessage: replyText,
      config: memoryEngineConfig,
    });
    if (saveResult.created.length > 0 || saveResult.updated.length > 0) {
      logMemoryEvents(ex, saveResult.events);
      ex?.info(
        { id: "memory_engine", name: "OpenNexo Memory Engine" },
        `Memórias persistidas (+${saveResult.created.length} / ~${saveResult.updated.length})`,
        {
          output: {
            created: saveResult.created.length,
            updated: saveResult.updated.length,
            skipped: saveResult.skipped,
            provider: engineConfig.memory,
          },
        },
      );
    }
  }

  if (engineConfig.strictMode && replyText.trim()) {
    const strictEval = evaluateStrictModeGate({
      strictMode: true,
      replyText,
      userMessage,
      toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
      name,
      ok,
      preview,
      structuredPayload,
    })),
      kbHasUsefulExcerpts,
      llmSupervisorApproved,
      hasSubstantiveReply: hasSubstantiveAgentReplyToCustomer(replyText, configuredStallMessages),
      turnPolicy,
    });
    ex?.info(
      { id: "strict_mode", name: "Modo estrito" },
      strictEval.blockSend
        ? `Envio bloqueado — confiança ${strictEval.confidence}%`
        : `Confiança ${strictEval.confidence}% — envio permitido`,
      {
        output: {
          confidence: strictEval.confidence,
          minConfidence: strictEval.minConfidence,
          blockSend: strictEval.blockSend,
          reasons: strictEval.reasons.slice(0, 8),
        },
      },
    );
    if (strictEval.blockSend) {
      ex?.error(
        { id: "strict_mode", name: "Modo estrito" },
        `Hard-block: confiança ${strictEval.confidence}% < ${strictEval.minConfidence}%`,
        { output: { confidence: strictEval.confidence, reasons: strictEval.reasons.slice(0, 8) } },
      );
      log.warn(
        {
          botId: bot.id,
          conversationId: conversation.id,
          confidence: strictEval.confidence,
          reasons: strictEval.reasons,
        },
        "strict mode hard-block — reply not sent",
      );
      // Após gate de confirmação OK: não silenciar o contacto — fallback seguro.
      if (
        confirmationGateSatisfiedThisTurn(turnPolicy, toolRoundOutcomes) &&
        turnPolicy.blockEscalation
      ) {
        const fallback = buildPostGateSafeFallbackReply({
          gateToolNames: turnPolicy.confirmationPrerequisiteTools,
        });
        ex?.warn(
          { id: "strict_mode", name: "Modo estrito" },
          "Fallback pós-gate após hard-block — resposta segura enviada",
        );
        replyText = fallback;
      } else if (completionToolSatisfiedThisTurn(turnPolicy, toolRoundOutcomes)) {
        // Após tool de conclusão OK (check-in / submit / finalize): não silenciar.
        const completedNames = [
          ...new Set(
            toolRoundOutcomes
              .filter((t) => t.ok !== false)
              .filter((t) =>
                (turnPolicy.completionToolHints ?? []).some((h) => toolsMatchAlias(h, t.name)),
              )
              .map((t) => t.name),
          ),
        ];
        const fallback = buildCompletionSafeFallbackReply({
          completionToolNames: completedNames.length
            ? completedNames
            : turnPolicy.completionToolHints,
        });
        ex?.warn(
          { id: "strict_mode", name: "Modo estrito" },
          "Fallback pós-conclusão após hard-block — resposta segura enviada",
        );
        replyText = fallback;
      } else {
        // Preservar toolOutcomes/kbMeta para o runtime (reply-only retry + validação correcta).
        // Só limpa a reply para não enviar texto reprovado ao contacto.
        unifiedSpine.finalize(ex, "turn_complete_strict_block");
        return {
          reply: "",
          toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
            name,
            ok,
            preview,
            structuredPayload,
          })),
          kbMeta: {
            hasUsefulExcerpts: kbHasUsefulExcerpts,
            coversQuery:
              proactiveCoversQuery ||
              knowledgeToolFoundUsefulExcerpts(toolRoundOutcomes, kbSearchQuery),
          },
          llmSupervisorApproved,
          llmSupervisorSummary,
        };
      }
    }
  }

  unifiedSpine.finalize(ex, "turn_complete");

  const kbCoversForMeta =
    proactiveCoversQuery || knowledgeToolFoundUsefulExcerpts(toolRoundOutcomes, kbSearchQuery);

  let clientStreamDelivered = false;
  if (outboundStream && !input.deferOutboundStreamFinish && replyText.trim()) {
    const finished = await outboundStream.finish();
    clientStreamDelivered = finished.chunkCount > 0;
  }

  return {
    reply: replyText,
    toolOutcomes: toolRoundOutcomes.map(({ name, ok, preview, structuredPayload }) => ({
      name,
      ok,
      preview,
      structuredPayload,
    })),
    kbMeta: {
      hasUsefulExcerpts: kbHasUsefulExcerpts,
      coversQuery: kbCoversForMeta,
    },
    llmSupervisorApproved,
    llmSupervisorSummary,
    clientStreamDelivered,
  };
  } finally {
    await settlePlatformCreditsBilling();
  }
}

let agentEngineExecutorRegistered = false;

function ensureAgentEngineExecutorRegistered(): void {
  if (agentEngineExecutorRegistered) return;
  agentEngineExecutorRegistered = true;
  AgentRuntimeFactory.registerExecutor("_default", async (runtimeInput) => {
    const result = await generateNativeAgentReplyCore({
      organizationId: runtimeInput.organizationId,
      bot: runtimeInput.bot,
      conversation: runtimeInput.conversation,
      message: runtimeInput.message,
      log: runtimeInput.log,
      executionLog: runtimeInput.executionLog,
      historyOverride: runtimeInput.historyOverride,
      contactId: runtimeInput.contactId,
      skipEngineRoute: true,
      kbPrefetchAppendix: runtimeInput.kbPrefetchAppendix,
      executionHints: runtimeInput.executionHints,
      onTokenDelta: runtimeInput.onTokenDelta,
      deferOutboundStreamFinish: runtimeInput.deferOutboundStreamFinish,
    });
    return {
      reply: result.reply,
      toolOutcomes: result.toolOutcomes,
      kbMeta: result.kbMeta,
      llmSupervisorApproved: result.llmSupervisorApproved,
      llmSupervisorSummary: result.llmSupervisorSummary,
    };
  });
}

/** Gera resposta nativa com metadados (pipeline / fila BullMQ). */
export async function generateNativeAgentReplyWithResult(input: {
  organizationId: string;
  bot: Bot;
  conversation: Conversation;
  message: Message;
  log: FastifyBaseLogger;
  executionLog?: import("./automationExecutionLog.js").AutomationExecutionLogPort | null;
  historyOverride?: PreviewChatTurn[];
  contactId?: string;
  userMessageOverride?: string;
  batchedMessageIds?: string[];
}): Promise<NativeAgentCoreResult> {
  return generateNativeAgentReplyCore(input);
}

/** Ponto de entrada público — compatível com agentes legados (OpenNexo Runtime por omissão). */
export async function generateNativeAgentReply(input: {
  organizationId: string;
  bot: Bot;
  conversation: Conversation;
  message: Message;
  log: FastifyBaseLogger;
  executionLog?: import("./automationExecutionLog.js").AutomationExecutionLogPort | null;
  historyOverride?: PreviewChatTurn[];
  contactId?: string;
}): Promise<string> {
  const result = await generateNativeAgentReplyCore(input);
  return result.reply;
}
