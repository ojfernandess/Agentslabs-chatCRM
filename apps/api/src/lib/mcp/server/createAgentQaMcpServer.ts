import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpAuthContext, McpToolResult } from "../types.js";
import { logMcpAudit } from "../audit/McpAuditLogger.js";
import { analyzeConversationForQa, analyzeExecutionForQa } from "../agentTest/analyzeConversation.js";
import { listQaScenarios, runQaScenarioDry } from "../agentTest/runScenario.js";
import { requirePermission } from "../access/permissions.js";
import { assertBotAccess } from "../auth/resolveMcpAuth.js";

function textResult(data: unknown, isError = false): McpToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    isError,
  };
}

async function withAudit<T>(ctx: McpAuthContext, action: string, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await fn();
    void logMcpAudit({ ctx, action, durationMs: Date.now() - started, ok: true });
    return result;
  } catch (err) {
    void logMcpAudit({
      ctx,
      action,
      durationMs: Date.now() - started,
      ok: false,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

/**
 * MCP focado em QA do agente: analisar conversas/execuções, cenários dry-run e sugestões de correção.
 */
export function createAgentQaMcpServer(ctx: McpAuthContext): McpServer {
  const server = new McpServer(
    {
      name: "openconduit-agent-qa-mcp",
      version: "1.0.0",
    },
    {
      instructions: `OpenConduit Agent QA MCP — teste e diagnóstico de chatbots (super admin).
Use analyze_conversation para varrer turnos, sinais de qualidade (tool ignorada, loop, handoff) e heurísticas de playbook.
Use analyze_execution para um turno isolado com grafo de fluxo.
Use run_qa_scenario para dry-run (simulador sem LLM) de fluxos catalogados.
Use suggest_corrections após analyze_* para ações recomendadas (prompt, KB, config, código).
Organização: ${ctx.organizationId}. Debug: ${ctx.debugMode ? "on" : "off"}.`,
      capabilities: {
        resources: { subscribe: false, listChanged: false },
        tools: {},
      },
    },
  );

  server.registerResource(
    "qa_scenario",
    "opennexo://agent_test/scenario/{scenarioId}",
    { description: "Built-in QA scenario definition", mimeType: "application/json" },
    async (uri) => {
      const m = /opennexo:\/\/agent_test\/scenario\/(.+)$/.exec(uri.href);
      const id = m?.[1] ?? "";
      const s = listQaScenarios().find((x) => x.id === id);
      if (!s) throw new Error("Scenario not found");
      return {
        contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(s, null, 2) }],
      };
    },
  );

  server.registerTool(
    "analyze_conversation",
    {
      description:
        "Analyze all agent executions in a conversation — quality signals, playbook heuristics (address without KB, handoff gaps), flow summary per turn, suggested fixes.",
      inputSchema: {
        conversationId: z.string().uuid(),
        from: z.string().optional().describe("ISO datetime filter (startedAt)"),
        to: z.string().optional(),
        limit: z.number().int().min(1).max(80).optional(),
      },
    },
    async (args) =>
      textResult(
        await withAudit(ctx, "tool:analyze_conversation", () => {
          requirePermission(ctx, "agent_test:read");
          return analyzeConversationForQa({
            organizationId: ctx.organizationId,
            conversationId: args.conversationId,
            from: args.from,
            to: args.to,
            limit: args.limit,
          });
        }),
      ),
  );

  server.registerTool(
    "analyze_execution",
    {
      description: "Analyze a single execution — signals, flow graph, suggested fixes.",
      inputSchema: {
        executionId: z.string().uuid(),
      },
    },
    async (args) =>
      textResult(
        await withAudit(ctx, "tool:analyze_execution", () => {
          requirePermission(ctx, "agent_test:read");
          return analyzeExecutionForQa({
            organizationId: ctx.organizationId,
            executionId: args.executionId,
          });
        }),
      ),
  );

  server.registerTool(
    "list_qa_scenarios",
    {
      description: "List built-in QA scenarios (address, checkout, handoff, etc.).",
      inputSchema: {},
    },
    async () =>
      textResult(
        await withAudit(ctx, "tool:list_qa_scenarios", async () => {
          requirePermission(ctx, "agent_test:read");
          return { items: listQaScenarios() };
        }),
      ),
  );

  server.registerTool(
    "run_qa_scenario",
    {
      description:
        "Dry-run a QA scenario against a bot (AgentTurnSimulator — no LLM/outbound). Checks scheduler plan and execution contract.",
      inputSchema: {
        botId: z.string().uuid(),
        scenarioId: z.string().describe("e.g. address-tech-suites, checkout-cleaning, human-handoff"),
      },
    },
    async (args) =>
      textResult(
        await withAudit(ctx, "tool:run_qa_scenario", async () => {
          requirePermission(ctx, "agent_test:run");
          assertBotAccess(ctx, args.botId);
          return runQaScenarioDry({ ctx, botId: args.botId, scenarioId: args.scenarioId });
        }),
      ),
  );

  server.registerTool(
    "suggest_corrections",
    {
      description:
        "Return suggested fixes for a conversation or execution (runs analysis and returns suggestedFixes only).",
      inputSchema: {
        conversationId: z.string().uuid().optional(),
        executionId: z.string().uuid().optional(),
      },
    },
    async (args) =>
      textResult(
        await withAudit(ctx, "tool:suggest_corrections", async () => {
          requirePermission(ctx, "agent_test:read");
          if (args.executionId) {
            const r = await analyzeExecutionForQa({
              organizationId: ctx.organizationId,
              executionId: args.executionId,
            });
            return { suggestedFixes: r.suggestedFixes, signalCount: r.signals.length };
          }
          if (args.conversationId) {
            const r = await analyzeConversationForQa({
              organizationId: ctx.organizationId,
              conversationId: args.conversationId,
            });
            return { suggestedFixes: r.suggestedFixes, summary: r.summary };
          }
          throw new Error("Provide conversationId or executionId");
        }),
      ),
  );

  return server;
}