import { requirePermission } from "../access/permissions.js";
import { sanitizeForMcp } from "../security/sanitize.js";
import type { McpAuthContext, McpProviderSearchParams, McpResourceDescriptor } from "../types.js";
import type { McpProvider } from "./ProviderRegistry.js";
import { analyzeConversationForQa, analyzeExecutionForQa } from "../agentTest/analyzeConversation.js";
import { listQaScenarios, runQaScenarioDry } from "../agentTest/runScenario.js";

export const agentTestProvider: McpProvider = {
  domain: "agent_test",

  async listResources(ctx, params): Promise<McpResourceDescriptor[]> {
    requirePermission(ctx, "agent_test:read");
    if (params?.conversationId) {
      return [
        {
          uri: `opennexo://agent_test/conversation/${params.conversationId}`,
          name: `QA ${params.conversationId.slice(0, 8)}`,
          description: "Relatório de QA da conversa",
          mimeType: "application/json",
        },
      ];
    }
    return listQaScenarios().map((s) => ({
      uri: `opennexo://agent_test/scenario/${s.id}`,
      name: s.name,
      description: s.description,
      mimeType: "application/json",
    }));
  },

  async readResource(ctx, uri): Promise<unknown> {
    requirePermission(ctx, "agent_test:read");
    const convMatch = /^opennexo:\/\/agent_test\/conversation\/(.+)$/.exec(uri);
    if (convMatch) {
      return sanitizeForMcp(
        await analyzeConversationForQa({
          organizationId: ctx.organizationId,
          conversationId: convMatch[1]!,
        }),
      );
    }
    const scenMatch = /^opennexo:\/\/agent_test\/scenario\/(.+)$/.exec(uri);
    if (scenMatch) {
      const scenarios = listQaScenarios();
      const s = scenarios.find((x) => x.id === scenMatch[1]);
      if (!s) throw new Error("Scenario not found");
      return sanitizeForMcp(s);
    }
    throw new Error(`Unknown agent_test resource: ${uri}`);
  },

  async search(ctx, params): Promise<unknown> {
    requirePermission(ctx, "agent_test:read");
    const action = params.action?.trim() || "analyze_conversation";

    if (action === "list_scenarios") {
      return { items: listQaScenarios() };
    }

    if (action === "analyze_execution" && params.executionId) {
      return sanitizeForMcp(
        await analyzeExecutionForQa({
          organizationId: ctx.organizationId,
          executionId: params.executionId,
        }),
      );
    }

    if (params.conversationId) {
      return sanitizeForMcp(
        await analyzeConversationForQa({
          organizationId: ctx.organizationId,
          conversationId: params.conversationId,
          limit: params.limit,
          from: params.from,
          to: params.to,
        }),
      );
    }

    return {
      error: "Provide conversationId (analyze) or action=list_scenarios",
      actions: ["analyze_conversation", "analyze_execution", "list_scenarios", "run_scenario"],
    };
  },
};

export async function runAgentQaScenario(
  ctx: McpAuthContext,
  botId: string,
  scenarioId: string,
): Promise<unknown> {
  requirePermission(ctx, "agent_test:run");
  return sanitizeForMcp(await runQaScenarioDry({ ctx, botId, scenarioId }));
}