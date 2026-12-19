import type { ExecutionQualitySignal } from "./automationExecutionQuality.js";
import { hasSubstantiveAgentReplyToCustomer } from "./agentReplyQuality.js";
import { buscarConhecimentoPreviewHasArticles } from "./knowledgeToolResult.js";
import { ESTABLISHMENT_MENU } from "./unitKnowledgeFlow.js";

export type KnowledgeGroundingToolOutcome = {
  name: string;
  ok?: boolean;
  preview?: string;
};

/** Filtra excertos que não mencionam a unidade confirmada (evita procedimento de outro hotel). */
export function filterKnowledgeSnippetsForEstablishment(
  snippets: string[],
  establishmentName: string | null | undefined,
): string[] {
  const est = (establishmentName ?? "").trim();
  if (!est || snippets.length === 0) return snippets;

  const estLower = est.toLowerCase();
  const tokens = new Set<string>([estLower]);
  for (const { name } of ESTABLISHMENT_MENU) {
    if (name.toLowerCase() === estLower) {
      for (const part of name.toLowerCase().split(/\s+/).filter((p) => p.length >= 4)) {
        tokens.add(part);
      }
      break;
    }
  }

  const matched = snippets.filter((s) => {
    const lower = s.toLowerCase();
    for (const t of tokens) {
      if (t.length >= 4 && lower.includes(t)) return true;
    }
    return false;
  });

  return matched.length > 0 ? matched : snippets;
}

export function shouldGroundReplyInKnowledgeTool(input: {
  qualitySignals: ExecutionQualitySignal[];
  toolOutcomes: KnowledgeGroundingToolOutcome[];
}): boolean {
  const kbOutcome = input.toolOutcomes.find(
    (t) => t.ok !== false && /^buscar_conhecimento$/i.test(t.name),
  );
  if (!kbOutcome?.preview?.trim()) return false;
  if (!buscarConhecimentoPreviewHasArticles(kbOutcome.preview)) return false;

  const kbSignal = (kind: ExecutionQualitySignal["kind"]) =>
    input.qualitySignals.some(
      (s) => s.kind === kind && (!s.toolName || /^buscar_conhecimento$/i.test(s.toolName)),
    );

  if (kbSignal("lost_context") || kbSignal("possible_hallucination")) return true;

  if (kbSignal("conversation_loop")) return true;

  return false;
}

export function buildUnitKbCollectionGuardAppendix(): string {
  return (
    "\n\n[OpenConduit — coleta de estabelecimento obrigatória]\n" +
    "O hóspede ainda **não** confirmou a unidade (menu 1–7 ou nome do hotel). " +
    "**PROIBIDO** responder com procedimento de check-out, endereço, Wi‑Fi, andar, horários ou políticas de **qualquer** unidade — " +
    "**mesmo que** appendix proactivo, memória ou histórico tragam trechos.\n" +
    "Envie **somente** o modelo de **coleta de estabelecimento** do playbook (C17/C5e/C18/C19) · **`toolRounds:0`** neste turno.\n"
  );
}

export function applyKnowledgeGroundingRescue(input: {
  replyText: string;
  qualitySignals: ExecutionQualitySignal[];
  toolOutcomes: KnowledgeGroundingToolOutcome[];
  groundedReply: string;
  configuredStallMessages: string[];
}): { replyText: string; applied: boolean; reason?: string } {
  if (!shouldGroundReplyInKnowledgeTool(input)) {
    return { replyText: input.replyText, applied: false };
  }

  const grounded = input.groundedReply.trim();
  if (
    !grounded ||
    !hasSubstantiveAgentReplyToCustomer(grounded, input.configuredStallMessages) ||
    grounded === input.replyText.trim()
  ) {
    return { replyText: input.replyText, applied: false };
  }

  const reason = input.qualitySignals.find(
    (s) =>
      s.kind === "lost_context" ||
      s.kind === "possible_hallucination" ||
      s.kind === "conversation_loop",
  )?.kind;

  return {
    replyText: grounded,
    applied: true,
    reason: reason ?? "kb_grounding",
  };
}