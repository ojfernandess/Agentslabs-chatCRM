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

async function enrichEntriesWithBotReply(
  entries: ExecutionLogEntryLike[],
  conversationId: string,
  startedAt: Date,
  finishedAt: Date | null,
): Promise<ExecutionLogEntryLike[]> {
  const hasReplyPreview = entries.some(
    (e) =>
      e.nodeId === "quality" &&
      e.outputContext &&
      typeof e.outputContext === "object" &&
      typeof (e.outputContext as Record<string, unknown>).replyPreview === "string",
  );
  if (hasReplyPreview) return entries;

  const windowEnd = finishedAt ?? new Date(startedAt.getTime() + 90_000);
  const outbound = await prisma.message.findFirst({
    where: {
      conversationId,
      direction: "OUTBOUND",
      isPrivate: false,
      sentAt: { gte: startedAt, lte: windowEnd },
    },
    orderBy: { sentAt: "asc" },
    select: { body: true },
  });
  const body = outbound?.body?.trim();
  if (!body) return entries;

  return [
    ...entries,
    {
      id: "qa-outbound-reply",
      sequence: 9_999,
      level: "INFO",
      nodeId: "quality",
      nodeName: "QA reply enrich",
      nodePath: "qa/reply",
      message: "Resposta outbound (messages)",
      outputContext: { replyPreview: body },
    },
  ];
}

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
    let entries = ex.logEntries.map(logEntryLike);
    if (ex.conversationId) {
      entries = await enrichEntriesWithBotReply(
        entries,
        ex.conversationId,
        ex.startedAt,
        ex.finishedAt,
      );
    }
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

  let entries = ex.logEntries.map(logEntryLike);
  if (ex.conversationId) {
    entries = await enrichEntriesWithBotReply(
      entries,
      ex.conversationId,
      ex.startedAt,
      ex.finishedAt,
    );
  }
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