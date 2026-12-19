import assert from "node:assert/strict";
import test from "node:test";
import {
  applyKnowledgeGroundingRescue,
  filterKnowledgeSnippetsForEstablishment,
  shouldGroundReplyInKnowledgeTool,
} from "./knowledgeReplyGrounding.js";

test("filterKnowledgeSnippetsForEstablishment keeps only matching unit", () => {
  const snippets = [
    "Hotel Brooklin — checkout: deixe a chave na recepção.",
    "Rock CGH Suítes — checkout: self-service no totem.",
  ];
  const filtered = filterKnowledgeSnippetsForEstablishment(snippets, "Hotel Brooklin");
  assert.equal(filtered.length, 1);
  assert.match(filtered[0], /Brooklin/i);
});

test("shouldGroundReplyInKnowledgeTool on lost_context with buscar_conhecimento", () => {
  const preview = JSON.stringify({
    found: true,
    articles: [{ title: "Hotel", excerpt: "Andar 3 para suítes premium." }],
  });
  assert.equal(
    shouldGroundReplyInKnowledgeTool({
      qualitySignals: [
        {
          id: "q1",
          kind: "lost_context",
          severity: "warn",
          title: "Contexto perdido",
          detail: "…",
          toolName: "buscar_conhecimento",
        },
      ],
      toolOutcomes: [{ name: "buscar_conhecimento", ok: true, preview }],
    }),
    true,
  );
});

test("applyKnowledgeGroundingRescue replaces ignored KB reply", () => {
  const preview = JSON.stringify({
    found: true,
    articles: [{ title: "Suíte", excerpt: "O andar correto é o 4º andar." }],
  });
  const grounded =
    "Encontrei isto na nossa base de conhecimento:\n\nO andar correto é o 4º andar.";
  const result = applyKnowledgeGroundingRescue({
    replyText: "A suíte fica no 2º andar.",
    qualitySignals: [
      {
        id: "q1",
        kind: "possible_hallucination",
        severity: "error",
        title: "Possível alucinação",
        detail: "…",
        toolName: "buscar_conhecimento",
      },
    ],
    toolOutcomes: [{ name: "buscar_conhecimento", ok: true, preview }],
    groundedReply: grounded,
    configuredStallMessages: [],
  });
  assert.equal(result.applied, true);
  assert.match(result.replyText, /4º andar/);
});