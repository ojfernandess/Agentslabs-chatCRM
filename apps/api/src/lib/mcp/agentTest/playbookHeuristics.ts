import type { ExecutionLogEntryLike, ExecutionQualitySignal } from "../../automationExecutionQuality.js";

const ADDRESS_INTENT_RE =
  /\b(endere[cç]o|rua\s+e\s+n[uú]mero|localiza[cç][aã]o|onde\s+fica|como\s+chegar|cep)\b/i;
const EARLY_CHECKIN_INTENT_RE =
  /\b(antecip|check[\s-]?in\s+antecip|early\s+check[\s-]?in|entrada\s+antecipad|chegar\s+mais\s+cedo|podemos\s+entrar|posso\s+entrar|entrar\s+às?\s*\d{1,2})\b/i;
const KNOWLEDGE_INTENT_RE =
  /\b(check[\s-]?out|check[\s-]?in|wifi|wi[\s-]?fi|pol[ií]tica|procedimento|hor[aá]rio|limpeza|entrada|portaria)\b/i;
const EARLY_CONFIRM_RE =
  /\b(sim[,!]?\s*(podem|pode)|pode\s+entrar|confirmad|sem\s+problema|está\s+liberad|tudo\s+certo)\b/i;
const C25_POLICY_RE =
  /\b(não consigo confirmar|depende se|limpo.*liberad|sem hóspedes|processo de saída)\b/i;
const HANDOFF_PROMISE_RE =
  /\b(encaminh(ei|ar)|vou\s+ac(io|ion)ar|transfer(i|ir)|passar\s+para\s+(um\s+)?(atendente|humano|equipe))\b/i;

function generationWithoutTools(entries: ExecutionLogEntryLike[]): boolean {
  const llmNoTools = entries.some(
    (e) => e.nodeId === "llm" && /Geração sem tools/i.test(e.message),
  );
  const anyTool = entries.some(
    (e) => e.nodePath.includes("/tools/") || /^Tool:/i.test(e.nodeName) || e.message.includes("Chamada à ferramenta"),
  );
  return llmNoTools && !anyTool;
}

function extractUserMessage(entries: ExecutionLogEntryLike[]): string {
  for (const e of entries) {
    if (e.nodeId !== "inbound") continue;
    if (e.inputContext && typeof e.inputContext === "object") {
      const um = (e.inputContext as Record<string, unknown>).userMessage;
      if (typeof um === "string" && um.trim()) return um.trim();
    }
  }
  return "";
}

function extractReply(entries: ExecutionLogEntryLike[]): string {
  for (const e of [...entries].reverse()) {
    if (e.nodeId === "quality" && e.outputContext && typeof e.outputContext === "object") {
      const rp = (e.outputContext as Record<string, unknown>).replyPreview;
      if (typeof rp === "string" && rp.trim()) return rp.trim();
    }
    if (e.nodeId === "outbound" && /enviada/i.test(e.message)) {
      const m = /— (\d+) caracteres/.exec(e.message);
      if (m) return `[outbound ~${m[1]} chars]`;
    }
  }
  return "";
}

/** Regras de playbook (GATE C5-addr, C17c, handoff, etc.) além da qualidade genérica. */
export function analyzePlaybookHeuristics(entries: ExecutionLogEntryLike[]): ExecutionQualitySignal[] {
  const sorted = [...entries].sort((a, b) => a.sequence - b.sequence);
  const userMessage = extractUserMessage(sorted);
  const replyText = extractReply(sorted);
  const signals: ExecutionQualitySignal[] = [];
  let seq = 0;
  const push = (signal: Omit<ExecutionQualitySignal, "id">) => {
    seq += 1;
    signals.push({ id: `pb${seq}`, ...signal });
  };

  const noTools = generationWithoutTools(sorted);
  const appendixOnly = sorted.some((e) => e.nodeId === "rag" && /Appendix proactivo/i.test(e.message));

  if (noTools && ADDRESS_INTENT_RE.test(userMessage)) {
    push({
      kind: "tool_ignored",
      severity: "error",
      title: "Endereço sem buscar_conhecimento",
      detail:
        "Pedido de endereço/localização com Geração sem tools — risco de endereço errado (appendix/memória). Esperado: GATE C5-addr + buscar_conhecimento.",
      replyPreview: replyText.slice(0, 400),
    });
  }

  const anyToolCalled = sorted.some(
    (e) => e.nodePath.includes("/tools/") || /^Tool:/i.test(e.nodeName) || e.message.includes("Chamada à ferramenta"),
  );
  if (EARLY_CHECKIN_INTENT_RE.test(userMessage)) {
    if (noTools && EARLY_CONFIRM_RE.test(replyText)) {
      push({
        kind: "possible_hallucination",
        severity: "error",
        title: "Antecipação confirmada sem GATE C25",
        detail:
          "Pedido de entrada antecipada com resposta que confirma horário/liberação sem call_human — esperado: Modelo C25 Política + handoff se verificar.",
        replyPreview: replyText.slice(0, 400),
      });
    } else if (noTools && !anyToolCalled && !C25_POLICY_RE.test(replyText) && replyText.length > 10) {
      push({
        kind: "supervisor_warning",
        severity: "warn",
        title: "Check-in antecipado sem política C25",
        detail:
          "Tema C25 (antecipação) sem explicar dependência limpeza/liberação nem oferta de call_human — revise GATE C25.",
        replyPreview: replyText.slice(0, 400),
      });
    } else if (noTools && appendixOnly && !C25_POLICY_RE.test(replyText)) {
      push({
        kind: "possible_hallucination",
        severity: "warn",
        title: "Antecipação respondida com appendix",
        detail:
          "Geração sem tools com appendix proactivo em pedido de antecipação — risco de confirmar horário indevidamente.",
      });
    }
  }

  if (
    noTools &&
    KNOWLEDGE_INTENT_RE.test(userMessage) &&
    !EARLY_CHECKIN_INTENT_RE.test(userMessage) &&
    !/^(oi|olá|bom dia|boa tarde|obrigad)/i.test(userMessage)
  ) {
    push({
      kind: "tool_ignored",
      severity: "warn",
      title: "FAQ operacional sem ferramenta",
      detail:
        "Tema de unidade (check-out, política, Wi-Fi, etc.) sem invocação de buscar_conhecimento neste turno — revise GATE C5/C17/C17c no playbook.",
      replyPreview: replyText.slice(0, 400),
    });
  }

  if (appendixOnly && noTools && (ADDRESS_INTENT_RE.test(userMessage) || KNOWLEDGE_INTENT_RE.test(userMessage))) {
    push({
      kind: "possible_hallucination",
      severity: "warn",
      title: "Appendix proactivo sem tool",
      detail: "RAG preparou appendix mas o LLM respondeu sem buscar_conhecimento — alta chance de conteúdo desalinhado com a unidade.",
    });
  }

  const handoffRescue = sorted.find((e) => e.nodeId === "handoff_rescue" || /call_human automático/i.test(e.message));
  const synthesizerGap = sorted.find((e) => e.nodeId === "reply_synthesizer" && /escalation_call_human_missing/i.test(e.message));
  if (synthesizerGap || (HANDOFF_PROMISE_RE.test(replyText) && !handoffRescue)) {
    push({
      kind: "supervisor_warning",
      severity: "error",
      title: "Handoff prometido sem call_human",
      detail:
        "Resposta sugeriu encaminhamento humano sem call_human neste turno (ou gap no synthesizer). Revise ordem: tool primeiro, depois texto.",
      replyPreview: replyText.slice(0, 400),
    });
  }

  const schedulerOff = sorted.some((e) =>
    /schedulerEnabled:\s*false/i.test(e.message),
  );
  if (schedulerOff && noTools && KNOWLEDGE_INTENT_RE.test(userMessage)) {
    push({
      kind: "tool_ignored",
      severity: "warn",
      title: "Scheduler desligado",
      detail:
        "toolExecutionMode=runtime_owned com schedulerEnabled=false — o modelo pode ignorar ferramentas obrigatórias; reforce playbook e considere habilitar scheduler.",
    });
  }

  return signals;
}