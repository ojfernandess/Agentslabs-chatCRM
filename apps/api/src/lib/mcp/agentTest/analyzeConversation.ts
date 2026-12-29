import { randomUUID } from "node:crypto";
import { prisma } from "../../../db.js";
import {
  analyzeExecutionQualityFromLogs,
  buildExecutionFlowGraph,
  type ExecutionLogEntryLike,
  type ExecutionQualitySignal,
} from "../../automationExecutionQuality.js";
import { analyzePlaybookHeuristics } from "./playbookHeuristics.js";
import { suggestFixesFromSignals, type QaFixSuggestion } from "./suggestFixes.js";

export type ConversationQaTurnReport = {
  executionId: string;
  startedAt: string;
  userMessage: string | null;
  status: string;
  flowSummary: string[];
  signals: ExecutionQualitySignal[];
};

export type ConversationQaReport = {
  conversationId: string;
  botId: string | null;
  botName: string | null;
  turnsAnalyzed: number;
  signalCount: number;
  errorCount: number;
  warnCount: number;
  turns: ConversationQaTurnReport[];
  aggregatedSignals: ExecutionQualitySignal[];
  suggestedFixes: QaFixSuggestion[];
  summary: string;
};

function logEntryLike(
  e: {
    id: string;
    sequence: number;
    level: string;
    nodeId: string;
    nodeName: string;
    nodePath: string;
    message: string;
    inputContext: unknown;
    outputContext: unknown;
  },
): ExecutionLogEntryLike {
  return {
    id: e.id,
    sequence: e.sequence,
    level: e.level,
    nodeId: e.nodeId,
    nodeName: e.nodeName,
    nodePath: e.nodePath,
    message: e.message,
    inputContext: e.inputContext,
    outputContext: e.outputContext,
  };
}

export async function analyzeConversationForQa(input: {
  organizationId: string;
  conversationId: string;
  limit?: number;
  from?: string;
  to?: string;
}): Promise<ConversationQaReport> {
  const limit = Math.min(input.limit ?? 25, 80);
  const executions = await prisma.automationExecution.findMany({
    where: {
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      ...(input.from || input.to
        ? {
            startedAt: {
              ...(input.from ? { gte: new Date(input.from) } : {}),
              ...(input.to ? { lte: new Date(input.to) } : {}),
            },
          }
        : {}),
    },
    orderBy: { startedAt: "asc" },
    take: limit,
    include: {
      logEntries: { orderBy: { sequence: "asc" } },
      bot: { select: { id: true, name: true } },
    },
  });

  const turns: ConversationQaTurnReport[] = [];
  const allSignals: ExecutionQualitySignal[] = [];

  for (const ex of executions) {
    const entries = ex.logEntries.map(logEntryLike);
    const core = analyzeExecutionQualityFromLogs(entries);
    const playbook = analyzePlaybookHeuristics(entries);
    const signals = [...core, ...playbook.map((s, i) => ({ ...s, id: `pb-${ex.id.slice(0, 8)}-${i}` }))];
    allSignals.push(...signals);

    let userMessage: string | null = null;
    if (ex.triggerMessageId) {
      const msg = await prisma.message.findUnique({
        where: { id: ex.triggerMessageId },
        select: { body: true },
      });
      userMessage = msg?.body?.trim() ?? null;
    }

    const graph = buildExecutionFlowGraph(entries);
    const flowSummary = graph.nodes.slice(-8).map((n) => `${n.kind}:${n.label}`);

    turns.push({
      executionId: ex.id,
      startedAt: ex.startedAt.toISOString(),
      userMessage,
      status: ex.status,
      flowSummary,
      signals,
    });
  }

  const errorCount = allSignals.filter((s) => s.severity === "error").length;
  const warnCount = allSignals.filter((s) => s.severity === "warn").length;
  const suggestedFixes = suggestFixesFromSignals(allSignals);

  const bot = executions[0]?.bot ?? null;
  let summary: string;
  if (executions.length === 0) {
    summary = "Nenhuma execução de agente encontrada para esta conversa.";
  } else if (errorCount === 0 && warnCount === 0) {
    summary = `${executions.length} turno(s) analisado(s) — nenhum sinal de qualidade/playbook.`;
  } else {
    summary = `${executions.length} turno(s): ${errorCount} erro(s), ${warnCount} aviso(s). Veja suggestedFixes.`;
  }

  return {
    conversationId: input.conversationId,
    botId: bot?.id ?? null,
    botName: bot?.name ?? null,
    turnsAnalyzed: executions.length,
    signalCount: allSignals.length,
    errorCount,
    warnCount,
    turns,
    aggregatedSignals: allSignals,
    suggestedFixes,
    summary,
  };
}

export async function analyzeExecutionForQa(input: {
  organizationId: string;
  executionId: string;
}): Promise<{
  executionId: string;
  conversationId: string;
  signals: ExecutionQualitySignal[];
  flowGraph: ReturnType<typeof buildExecutionFlowGraph>;
  suggestedFixes: QaFixSuggestion[];
  userMessage: string | null;
}> {
  const ex = await prisma.automationExecution.findFirst({
    where: { id: input.executionId, organizationId: input.organizationId },
    include: { logEntries: { orderBy: { sequence: "asc" } } },
  });
  if (!ex) throw new Error("Execution not found");
  if (!ex.conversationId) throw new Error("Execution has no conversationId");

  const entries = ex.logEntries.map(logEntryLike);
  const signals = [
    ...analyzeExecutionQualityFromLogs(entries),
    ...analyzePlaybookHeuristics(entries),
  ];

  let userMessage: string | null = null;
  if (ex.triggerMessageId) {
    const msg = await prisma.message.findUnique({
      where: { id: ex.triggerMessageId },
      select: { body: true },
    });
    userMessage = msg?.body?.trim() ?? null;
  }

  return {
    executionId: ex.id,
    conversationId: ex.conversationId,
    signals,
    flowGraph: buildExecutionFlowGraph(entries),
    suggestedFixes: suggestFixesFromSignals(signals),
    userMessage,
  };
}

/** ID sintético para dry-run (não persiste conversa). */
export function syntheticQaIds(): { conversationId: string; messageId: string } {
  return { conversationId: randomUUID(), messageId: randomUUID() };
}