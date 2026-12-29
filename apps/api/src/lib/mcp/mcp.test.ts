import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MCP_ROLE_PERMISSIONS,
  hasPermission,
  requirePermission,
  McpForbiddenError,
} from "./access/permissions.js";
import { sanitizeForMcp, llmConfigSafeSummary } from "./security/sanitize.js";
import { MCP_TOKEN_PREFIX, generateMcpTokenParts } from "./auth/mcpTokenService.js";

describe("MCP permissions", () => {
  it("admin has debug permissions", () => {
    const perms = new Set(MCP_ROLE_PERMISSIONS.admin);
    assert.ok(hasPermission({ permissions: perms }, "agents:debug"));
    assert.ok(hasPermission({ permissions: perms }, "audit:read"));
  });

  it("read_only lacks debug permissions", () => {
    const perms = new Set(MCP_ROLE_PERMISSIONS.read_only);
    assert.ok(!hasPermission({ permissions: perms }, "agents:debug"));
    assert.ok(hasPermission({ permissions: perms }, "agents:read"));
  });

  it("requirePermission throws McpForbiddenError", () => {
    const perms = new Set(MCP_ROLE_PERMISSIONS.read_only);
    assert.throws(
      () => requirePermission({ permissions: perms }, "agents:debug"),
      McpForbiddenError,
    );
  });
});

describe("MCP sanitize", () => {
  it("redacts apiKey and tokens", () => {
    const out = sanitizeForMcp({
      name: "test",
      apiKey: "sk-secret",
      nested: { webhookSecret: "whsec_abc" },
    }) as Record<string, unknown>;
    assert.equal(out.apiKey, "[REDACTED]");
    assert.deepEqual(out.nested, { webhookSecret: "[REDACTED]" });
  });

  it("llmConfigSafeSummary hides key value", () => {
    const summary = llmConfigSafeSummary({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "sk-test",
    }) as Record<string, unknown>;
    assert.equal(summary.hasLlmKey, true);
    assert.equal(summary.apiKey, undefined);
  });
});

describe("MCP token service", () => {
  it("generates ocm_ prefixed tokens", () => {
    const { token, prefix } = generateMcpTokenParts();
    assert.ok(token.startsWith(MCP_TOKEN_PREFIX));
    assert.equal(prefix, token.slice(0, 12));
  });
});

describe("MCP provider registry URI", () => {
  it("parses opennexo URIs", async () => {
    const { parseMcpUri } = await import("./providers/ProviderRegistry.js");
    const parsed = parseMcpUri("opennexo://agents/550e8400-e29b-41d4-a716-446655440000");
    assert.equal(parsed?.domain, "agents");
    assert.ok(parsed?.id.startsWith("550e8400"));
  });

  it("parses turn and contract URIs", async () => {
    const { parseMcpUri } = await import("./providers/ProviderRegistry.js");
    assert.equal(parseMcpUri("opennexo://turn/abc-123")?.domain, "turn");
    assert.equal(parseMcpUri("opennexo://contract/abc-123")?.domain, "contract");
  });
});

describe("MCP agent_test permissions", () => {
  it("admin can run agent QA", () => {
    const perms = new Set(MCP_ROLE_PERMISSIONS.admin);
    assert.ok(hasPermission({ permissions: perms }, "agent_test:run"));
    assert.ok(hasPermission({ permissions: perms }, "agent_test:read"));
  });
});

describe("MCP webhook permissions", () => {
  it("admin and support can read webhooks", () => {
    const admin = new Set(MCP_ROLE_PERMISSIONS.admin);
    const support = new Set(MCP_ROLE_PERMISSIONS.support);
    assert.ok(hasPermission({ permissions: admin }, "webhook:read"));
    assert.ok(hasPermission({ permissions: support }, "webhook:read"));
  });
});

describe("MCP turn/contract permissions", () => {
  it("admin and read_only can read turn/contract", () => {
    const admin = new Set(MCP_ROLE_PERMISSIONS.admin);
    const ro = new Set(MCP_ROLE_PERMISSIONS.read_only);
    assert.ok(hasPermission({ permissions: admin }, "turn:read"));
    assert.ok(hasPermission({ permissions: admin }, "contract:read"));
    assert.ok(hasPermission({ permissions: ro }, "turn:read"));
    assert.ok(hasPermission({ permissions: ro }, "contract:read"));
  });
});
