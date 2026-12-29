import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { analyzeConversationForQa } from "../lib/mcp/agentTest/analyzeConversation.js";
import { prisma } from "../db.js";

loadEnv({ path: resolve(process.cwd(), ".env") });
loadEnv({ path: resolve(process.cwd(), "../../.env") });

const conversationId = process.argv[2] ?? "2335df29-e84c-4cc1-bb78-4432359de11b";
const from = process.argv[3] ?? "2026-12-29T13:50:00.000Z";
const to = process.argv[4] ?? "2026-12-29T14:20:00.000Z";

const conv = await prisma.conversation.findUnique({
  where: { id: conversationId },
  select: { organizationId: true },
});
if (!conv) {
  console.error("Conversation not found");
  process.exit(1);
}

const report = await analyzeConversationForQa({
  organizationId: conv.organizationId,
  conversationId,
  from,
  to,
  limit: 10,
});

console.log(
  JSON.stringify(
    {
      summary: report.summary,
      turns: report.turns.map((t) => ({
        executionId: t.executionId,
        userMessage: t.userMessage,
        signals: t.signals,
      })),
      aggregatedSignals: report.aggregatedSignals,
      suggestedFixes: report.suggestedFixes,
    },
    null,
    2,
  ),
);

await prisma.$disconnect();