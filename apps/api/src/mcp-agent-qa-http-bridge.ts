/**
 * Ponte stdio → HTTP para o Agent QA MCP remoto (Bearer token).
 *
 *   OPENNEXO_MCP_TOKEN=ocm_... npx tsx apps/api/src/mcp-agent-qa-http-bridge.ts
 */
import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const DEFAULT_OPENNEXO_URL = "https://chat.agentslabs.cloud/api/v1/super/mcp";
const DEFAULT_AGENT_QA_URL = `${DEFAULT_OPENNEXO_URL}/agent-qa`;

const projectRoot = resolve(fileURLToPath(import.meta.url), "../../../..");
loadEnv({ path: resolve(projectRoot, ".env") });

async function main(): Promise<void> {
  const token =
    process.env.AGENT_QA_MCP_TOKEN?.trim() || process.env.OPENNEXO_MCP_TOKEN?.trim();
  if (!token) {
    console.error(
      "AGENT_QA_MCP_TOKEN or OPENNEXO_MCP_TOKEN is required.\n" +
        "  Defina OPENNEXO_MCP_TOKEN=ocm_... no .env ou variáveis Windows e reinicie o Cursor.",
    );
    process.exit(1);
  }

  const opennexoBase = process.env.OPENNEXO_MCP_URL?.trim()?.replace(/\/$/, "");
  const remoteUrl = (
    process.env.AGENT_QA_MCP_URL?.trim() ||
    (opennexoBase ? `${opennexoBase}/agent-qa` : DEFAULT_AGENT_QA_URL)
  ).replace(/\/$/, "");

  const local = new StdioServerTransport();
  const remote = new StreamableHTTPClientTransport(new URL(remoteUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });

  let localClosed = false;
  let remoteClosed = false;

  local.onmessage = (message) => {
    void remote.send(message).catch((err) => console.error("[agent-qa-bridge] remote send failed:", err));
  };
  remote.onmessage = (message) => {
    void local.send(message).catch((err) => console.error("[agent-qa-bridge] local send failed:", err));
  };
  local.onclose = () => {
    if (remoteClosed) return;
    localClosed = true;
    void remote.close();
  };
  remote.onclose = () => {
    if (localClosed) return;
    remoteClosed = true;
    void local.close();
  };
  local.onerror = (err) => console.error("[agent-qa-bridge] local error:", err);
  remote.onerror = (err) => console.error("[agent-qa-bridge] remote error:", err);

  await local.start();
  await remote.start();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});