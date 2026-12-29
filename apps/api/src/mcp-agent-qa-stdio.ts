/**
 * Agent QA MCP — stdio local (requer DB + OPENNEXO_MCP_TOKEN).
 */
import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { initMcpProviders } from "./lib/mcp/providers/index.js";
import { verifyMcpToken } from "./lib/mcp/auth/mcpTokenService.js";
import { createAgentQaMcpServer } from "./lib/mcp/server/createAgentQaMcpServer.js";
import type { McpAuthContext } from "./lib/mcp/types.js";

async function main(): Promise<void> {
  const token = process.env.OPENNEXO_MCP_TOKEN?.trim();
  if (!token) {
    console.error("OPENNEXO_MCP_TOKEN is required for agent-qa stdio MCP");
    process.exit(1);
  }

  const record = await verifyMcpToken(token);
  if (!record) {
    console.error("Invalid or expired OPENNEXO_MCP_TOKEN");
    process.exit(1);
  }

  const ctx: McpAuthContext = {
    organizationId: record.organizationId,
    userId: record.userId,
    tokenId: record.id,
    role: record.role,
    permissions: record.permissions as McpAuthContext["permissions"],
    allowedBotIds: record.allowedBotIds,
    environment: record.environment,
    debugMode: record.debugMode,
    authMethod: "mcp_token",
    clientName: "agent-qa-stdio",
    ipAddress: null,
  };

  initMcpProviders();
  const server = createAgentQaMcpServer(ctx);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});