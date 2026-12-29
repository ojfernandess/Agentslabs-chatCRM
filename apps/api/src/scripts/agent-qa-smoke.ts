import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

async function main() {
  loadEnv({ path: resolve(process.cwd(), ".env") });
  const token = process.env.AGENT_QA_MCP_TOKEN?.trim() || process.env.OPENNEXO_MCP_TOKEN?.trim();
  if (!token) {
    console.error("No MCP token in .env");
    process.exit(1);
  }
  const base = (process.env.OPENNEXO_MCP_URL?.trim() || "https://chat.agentslabs.cloud/api/v1/super/mcp").replace(/\/$/, "");
  const url = `${base}/agent-qa`;
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "agent-qa-smoke", version: "0.0.1" });
  await client.connect(transport);

  const tools = await client.listTools();
  console.log("URL:", url);
  console.log("Tools:", tools.tools.map((t) => t.name).join(", "));

  async function call(name: string, args: Record<string, unknown>) {
    const res = await client.callTool({ name, arguments: args });
    const text = (res.content as Array<{ type: string; text?: string }>).map((c) => c.text ?? "").join("\n");
    const parsed = JSON.parse(text);
    console.log(`\n=== ${name} ===`);
    console.log(JSON.stringify(parsed, null, 2).slice(0, 6000));
    if (res.isError) throw new Error(`Tool ${name} failed`);
    return parsed;
  }

  await call("list_qa_scenarios", {});
  const convArg = process.argv[2] ?? "32f860cf-9fe8-4b30-83ed-902513e5088e";
  await call("analyze_conversation", {
    conversationId: convArg,
    from: process.argv[3],
    to: process.argv[4],
    limit: 10,
  });
  if (convArg.startsWith("2335df29")) {
    await call("run_qa_scenario", {
      botId: "e8ca18c8-3088-4e75-b381-0d3163011584",
      scenarioId: "early-checkin",
    });
  }
  await call("analyze_execution", { executionId: "271a7de1-ecbb-47d8-9752-d975a6132a93" });
  await call("suggest_corrections", {
    conversationId: "32f860cf-9fe8-4b30-83ed-902513e5088e",
  });
  await call("run_qa_scenario", {
    botId: "e8ca18c8-3088-4e75-b381-0d3163011584",
    scenarioId: "address-tech-suites",
  });
  await client.close();
  await transport.close();
  console.log("\nOK agent-qa smoke test");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
