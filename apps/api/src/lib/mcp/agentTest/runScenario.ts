import { prisma } from "../../../db.js";
import { parseAgentEngineConfig } from "../../agent-engine/config/parseAgentEngineConfig.js";
import { simulateAgentTurn } from "../../agent-engine/simulator/AgentTurnSimulator.js";
import { syntheticQaIds } from "./analyzeConversation.js";
import { BUILTIN_QA_SCENARIOS, getQaScenarioById, type QaScenario } from "./scenarios.js";
import { assertBotAccess } from "../auth/resolveMcpAuth.js";
import type { McpAuthContext } from "../types.js";

export type QaScenarioStepResult = {
  stepIndex: number;
  userMessage: string;
  simulate: {
    wouldRunScheduler: boolean;
    scheduledTools: string[];
    warnings: string[];
    intent: string | null;
    requiredTools: string[];
    pendingTools: string[];
  };
  expectTools?: string[];
  passed: boolean;
  notes: string[];
};

export type QaScenarioRunResult = {
  scenarioId: string;
  scenarioName: string;
  botId: string;
  passed: boolean;
  steps: QaScenarioStepResult[];
};

async function loadBotForSimulation(organizationId: string, botId: string) {
  const profile = await prisma.automationAgentProfile.findFirst({
    where: { botId, bot: { organizationId } },
    select: { behaviorConfig: true },
  });
  if (!profile) throw new Error("Agent profile not found for bot");
  const behaviorConfig =
    profile.behaviorConfig && typeof profile.behaviorConfig === "object"
      ? (profile.behaviorConfig as Record<string, unknown>)
      : {};
  const engineConfig = parseAgentEngineConfig(profile.behaviorConfig);
  const tools = await prisma.automationCustomTool.findMany({
    where: {
      organizationId,
      isActive: true,
      OR: [{ botId }, { botId: null }],
    },
    select: { name: true },
  });
  const nativeNames = [
    "buscar_conhecimento",
    "transfer_to_team",
    "call_human",
    "set_conversation_status",
    "listar_equipas",
    "atribuir_etiquetas",
    "listar_etiquetas",
  ];
  const availableToolNames = [...new Set([...tools.map((t) => t.name), ...nativeNames])];
  return { behaviorConfig, engineConfig, availableToolNames };
}

export async function runQaScenarioDry(input: {
  ctx: McpAuthContext;
  botId: string;
  scenarioId: string;
}): Promise<QaScenarioRunResult> {
  assertBotAccess(input.ctx, input.botId);
  const scenario = getQaScenarioById(input.scenarioId);
  if (!scenario) throw new Error(`Unknown scenario: ${input.scenarioId}`);

  const { behaviorConfig, engineConfig, availableToolNames } = await loadBotForSimulation(
    input.ctx.organizationId,
    input.botId,
  );

  const steps: QaScenarioStepResult[] = [];
  let allPassed = true;

  for (let i = 0; i < scenario.steps.length; i++) {
    const step = scenario.steps[i]!;
    const ids = syntheticQaIds();
    const sim = await simulateAgentTurn({
      organizationId: input.ctx.organizationId,
      botId: input.botId,
      conversationId: ids.conversationId,
      messageId: ids.messageId,
      userMessage: step.userMessage,
      engineConfig,
      behaviorConfig,
      availableToolNames,
      runWorkflow: false,
    });

    const scheduledTools = sim.scheduledPlan.map((p) => p.toolName);
    const requiredTools = sim.turnContext.executionContract.requiredToolNames;
    const pendingTools = sim.turnContext.executionContract.pendingToolNames;
    const notes = [...sim.warnings];

    let passed = true;
    if (step.expectTools?.length) {
      for (const expected of step.expectTools) {
        const inPlan =
          scheduledTools.includes(expected) ||
          requiredTools.includes(expected) ||
          pendingTools.includes(expected);
        if (!inPlan && sim.wouldRunScheduler) {
          notes.push(`Esperava tool ${expected} no plano/contrato do turno.`);
          passed = false;
        }
        if (!sim.wouldRunScheduler && step.expectTools.length > 0) {
          notes.push(
            "Scheduler não rodaria neste dry-run — valide também com analyze_conversation em prod.",
          );
        }
      }
    }

    if (!passed) allPassed = false;

    steps.push({
      stepIndex: i,
      userMessage: step.userMessage,
      simulate: {
        wouldRunScheduler: sim.wouldRunScheduler,
        scheduledTools,
        warnings: sim.warnings,
        intent: sim.turnContext.intent.kind ?? null,
        requiredTools: sim.turnContext.executionContract.requiredToolNames,
        pendingTools: sim.turnContext.executionContract.pendingToolNames,
      },
      expectTools: step.expectTools,
      passed,
      notes,
    });
  }

  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    botId: input.botId,
    passed: allPassed,
    steps,
  };
}

export function listQaScenarios(): QaScenario[] {
  return BUILTIN_QA_SCENARIOS;
}