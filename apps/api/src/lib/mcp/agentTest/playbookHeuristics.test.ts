import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzePlaybookHeuristics } from "./playbookHeuristics.js";

describe("analyzePlaybookHeuristics", () => {
  it("flags address request without tools", () => {
    const signals = analyzePlaybookHeuristics([
      {
        id: "1",
        sequence: 1,
        level: "INFO",
        nodeId: "inbound",
        nodeName: "inbound",
        nodePath: "native_agent/inbound",
        message: "in",
        inputContext: { userMessage: "Qual o endereço da Tech Suites?" },
      },
      {
        id: "2",
        sequence: 2,
        level: "DEBUG",
        nodeId: "rag",
        nodeName: "rag",
        nodePath: "native_agent/rag",
        message: "Appendix proactivo preparado",
      },
      {
        id: "3",
        sequence: 3,
        level: "INFO",
        nodeId: "llm",
        nodeName: "llm",
        nodePath: "native_agent/llm",
        message: "Geração sem tools (OpenAI)",
      },
    ]);
    assert.ok(signals.some((s) => s.title.includes("Endereço sem buscar_conhecimento")));
  });

  it("flags early check-in confirmed without C25 policy", () => {
    const signals = analyzePlaybookHeuristics([
      {
        id: "1",
        sequence: 1,
        level: "INFO",
        nodeId: "inbound",
        nodeName: "inbound",
        nodePath: "native_agent/inbound",
        message: "in",
        inputContext: { userMessage: "Quero saber se podemos entrar às 12h?" },
      },
      {
        id: "2",
        sequence: 2,
        level: "DEBUG",
        nodeId: "rag",
        nodeName: "rag",
        nodePath: "native_agent/rag",
        message: "Appendix proactivo preparado",
      },
      {
        id: "3",
        sequence: 3,
        level: "INFO",
        nodeId: "llm",
        nodeName: "llm",
        nodePath: "native_agent/llm",
        message: "Geração sem tools (OpenAI)",
      },
      {
        id: "4",
        sequence: 4,
        level: "INFO",
        nodeId: "quality",
        nodeName: "quality",
        nodePath: "native_agent/quality",
        message: "quality",
        outputContext: { replyPreview: "Sim, podem entrar às 12h sem problema." },
      },
    ]);
    assert.ok(signals.some((s) => s.title.includes("Antecipação confirmada")));
  });
});