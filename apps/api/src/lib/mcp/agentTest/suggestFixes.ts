import type { ExecutionQualitySignal } from "../../automationExecutionQuality.js";

export type QaFixSuggestion = {
  signalId: string;
  priority: "high" | "medium" | "low";
  category: "prompt" | "config" | "knowledge_base" | "code";
  summary: string;
  actions: string[];
};

const FIX_BY_TITLE: Record<string, Omit<QaFixSuggestion, "signalId" | "priority">> = {
  "Endereço sem buscar_conhecimento": {
    category: "prompt",
    summary: "Reforçar GATE C5-addr e proibir endereço via appendix.",
    actions: [
      "Atualizar playbook: buscar_conhecimento obrigatório antes de rua/CEP.",
      "Adicionar caso de produção na matriz de erros do prompt.",
      "Indexar endereço por unidade na base de conhecimento.",
    ],
  },
  "FAQ operacional sem ferramenta": {
    category: "prompt",
    summary: "Gate C5/C17/C17c não aplicado — tool obrigatória.",
    actions: [
      "Revisar classificação de intents no prompt LangGraph.",
      "Incluir exemplos Errado/Certo do conversationId na seção do GATE.",
    ],
  },
  "Appendix proactivo sem tool": {
    category: "config",
    summary: "Modelo respondeu só com RAG proactivo.",
    actions: [
      "Considerar schedulerEnabled ou contrato EIL exigindo buscar_conhecimento.",
      "Instrução explícita: PROIBIDO citar appendix sem tool neste turno.",
    ],
  },
  "Antecipação confirmada sem GATE C25": {
    category: "prompt",
    summary: "Reforçar GATE C25 — não confirmar early check-in.",
    actions: [
      "Publicar playbook com Modelo C25 Política Antecipação.",
      "Adicionar conversa 2335df29 na matriz de erros.",
      "call_human quando hóspede quiser verificar disponibilidade.",
    ],
  },
  "Check-in antecipado sem política C25": {
    category: "prompt",
    summary: "Gate C25 não aplicado no turno de antecipação.",
    actions: [
      "Classificar C25 antes de S1/C5.",
      "Explicar dependência de limpeza/liberação sem saídas pendentes.",
    ],
  },
  "Handoff prometido sem call_human": {
    category: "code",
    summary: "Gap de handoff — promisedHandoffEnforcement / call_human.",
    actions: [
      "Verificar logs handoff_rescue e escalation_call_human_missing.",
      "Playbook: ordem call_human antes de avisar o cliente.",
    ],
  },
  "Ferramenta ignorada": {
    category: "prompt",
    summary: "Intent exige ferramenta mas nenhuma foi chamada.",
    actions: [
      "Mapear intent no playbook e exigir buscar_conhecimento ou call_human.",
      "Habilitar Tool Scheduler se runtime_owned.",
    ],
  },
  "Possível alucinação": {
    category: "knowledge_base",
    summary: "Resposta não alinhada à tool ou KB.",
    actions: [
      "Corrigir documentos RAG da unidade.",
      "Exigir buscar_conhecimento e filtro por nome da unidade no prompt.",
    ],
  },
  "Contexto perdido": {
    category: "prompt",
    summary: "Tool retornou dados mas a reply não os usou.",
    actions: [
      "Revisar runtime_owned appendix e scripts de fallback.",
      "Verificar ReplySynthesizer / qualidade.",
    ],
  },
  "Loop detectado": {
    category: "prompt",
    summary: "Resposta repetida ou genérica.",
    actions: [
      "Adicionar desempate e modelo de esclarecimento no GATE afetado.",
      "Evitar reenviar menu completo quando o hóspede já respondeu.",
    ],
  },
};

export function suggestFixesFromSignals(signals: ExecutionQualitySignal[]): QaFixSuggestion[] {
  const out: QaFixSuggestion[] = [];
  for (const s of signals) {
    const key =
      Object.keys(FIX_BY_TITLE).find((k) => s.title.includes(k) || k === s.title) ??
      (s.kind === "tool_ignored" ? "Ferramenta ignorada" : null);
    const template = key ? FIX_BY_TITLE[key] : null;
    const priority: QaFixSuggestion["priority"] =
      s.severity === "error" ? "high" : s.kind === "possible_hallucination" ? "high" : "medium";
    if (template) {
      out.push({ signalId: s.id, priority, ...template });
    } else {
      out.push({
        signalId: s.id,
        priority,
        category: "prompt",
        summary: s.title,
        actions: [s.detail, "Investigar execução com get_execution_inspector e search_turn."],
      });
    }
  }
  return out;
}