/**
 * Detecção de turnos C13 / pedido de humano — usado pelo Scheduler (runtime_owned),
 * planner de intenção e política de turno. Não substitui o playbook; garante que
 * `call_human` / `transfer_to_team` do prompt sejam executados via Tool Scheduler.
 */

import {
  assistantIsQuoteAvailabilityConfirm,
  isHandoffOfferAffirmation,
  messageLooksLikeCheckInDifficulty,
} from "../core/confirmationTurnGuards.js";

/** Reclamação operacional (quarto sujo, quebrado, etc.) — C13 fase de coleta ou escalonamento. */
export function messageLooksLikeOperationalComplaint(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  return (
    /\b(reclam|reclama[cç][aã]o|insatisfeit|p[eé]ssim|irritad|impacient|indignad)\b/i.test(t) ||
    /\b(quarto|su[ií]te|banheiro|ar[\s-]?condicionado|tv|caf[eé]|toalha|len[cç][oó]l)\b[\s\S]{0,40}\b(suj\w*|quebrad\w*|estragad\w*|n[aã]o funciona|com defeito|vazando|barulho|fedor|mofad\w*)\b/i.test(
      t,
    ) ||
    /\b(suj\w*|quebrad\w*|estragad\w*|n[aã]o funciona|com defeito|vazando)\b[\s\S]{0,40}\b(quarto|su[ií]te|banheiro|tv|caf[eé])\b/i.test(
      t,
    ) ||
    /\bmau atendimento\b/i.test(t)
  );
}

/** Pedido explícito de atendimento humano. */
export function messageLooksLikeHumanHandoffRequest(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  return (
    /\bfalar com (?:um )?(?:humano|atendente|atendimento|pessoa|gente)\b/i.test(t) ||
    /\bfalar com\b[\s\S]{0,80}\b(?:time|equipe)\s+de\s+atendimento\b/i.test(t) ||
    /\b(?:gostaria|quero|preciso)\s+(?:de\s+)?falar\s+com\b/i.test(t) ||
    /\bquero (?:um )?(?:humano|atendente|atendimento|pessoa)\b/i.test(t) ||
    /\b(?:me )?(?:transfere|transfer[ei]|encaminh)[ae]?\b[\s\S]{0,40}\b(?:humano|atendente|atendimento|equipe)\b/i.test(
      t,
    ) ||
    /\b(?:me\s+)?(?:passe|passa|passar)\b[\s\S]{0,40}\b(?:humano|atendente|atendimento|pessoa|gente|operador)\b/i.test(
      t,
    ) ||
    /\b(?:me\s+)?(?:coloc\w*|conect\w*|liga\w*)\b[\s\S]{0,40}\b(?:humano|atendente|atendimento|pessoa|gente|operador)\b/i.test(
      t,
    ) ||
    /\bpreciso falar com\b/i.test(t) ||
    /\batendimento humano\b/i.test(t) ||
    /\b(?:preciso|quero|solicito|gostaria)\s+(?:de\s+)?suporte\s+humano\b/i.test(t) ||
    /\bfalar\s+com\s+suporte\b/i.test(t) ||
    /\b(?:atendente|pessoa)\s+real\b/i.test(t) ||
    /\b(?:humano|atendente)\s+de\s+verdade\b/i.test(t)
  );
}

/**
 * Hóspede relata bloqueio de acesso (não consegue entrar, porta/portão/portaria travada).
 * ≠ FAQ "como funciona a entrada" (C5e/KB) · ≠ pedido operacional "liberar entrada" (C23).
 */
export function userMessageLooksLikeAccessBlockedProblem(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  if (/\b(?:liberar|podem\s+liberar|pode\s+liberar)\b/i.test(t)) return false;
  if (/\bcomo\s+(?:funciona|é|fa[cç]o|fazer)\b/i.test(t)) return false;

  return (
    /\bn[aã]o\s+(?:estou\s+)?consigo\b[\s\S]{0,50}\b(?:entrar|acessar)\b/i.test(t) ||
    /\bn[aã]o\s+(?:est[aá]|consegui)\s+entrar\b/i.test(t) ||
    /\b(?:porta|port[aã]o|portaria|catraca|elevador)\b[\s\S]{0,40}\b(?:n[aã]o\s+(?:abre|liberou|funciona)|travou|bloqueou)\b/i.test(
      t,
    ) ||
    /\b(?:travado|bloqueado|preso)\b[\s\S]{0,40}\b(?:portaria|entrada|port[aã]o|quarto|condom[ií]nio|estabelecimento)\b/i.test(
      t,
    ) ||
    (/\b(?:c[oó]digo|senha|chave|cart[aã]o)\b[\s\S]{0,40}\b(?:n[aã]o\s+funciona|n[aã]o\s+abre|inv[aá]lid)\b/i.test(
      t,
    ) &&
      /\b(?:quarto|entrada|portaria|acesso|estabelecimento)\b/i.test(t))
  );
}

/** Relato vago de problema — C13t triagem (não handoff imediato). */
export function messageLooksLikeVagueProblemReport(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  return (
    /\bn[aã]o est[aá] (?:dando certo|funcionando|conseguindo)\b/i.test(t) ||
    /\bestou tentando\b[\s\S]{0,60}\bn[aã]o\b/i.test(t) ||
    /\btenho (?:um )?problema\b/i.test(t) ||
    /\bpreciso de (?:uma )?ajuda\b/i.test(t) ||
    /\b(?:preciso|quero) (?:de )?ajuda\b[\s\S]{0,50}\bestadia\b/i.test(t) ||
    /\bajuda\b[\s\S]{0,40}\bdurante\b[\s\S]{0,30}\bestadia\b/i.test(t)
  );
}

/** Pagamento/prazo/valor — C21, inclusive retomada fora de contexto (reserva via atendimento humano). */
export function messageLooksLikeReservationPaymentOperational(
  userMessage?: string | null,
): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  if (
    /\bpagament/i.test(t) &&
    (/\bR\$\s*[\d.,]+/i.test(t) ||
      /\bser[aá]\s+feito\s+hoje\b/i.test(t) ||
      /\bhoje\s+tamb[eé]m\b/i.test(t) ||
      /\bvalor\b/i.test(t))
  ) {
    return true;
  }
  if (/\b(?:realizar|fazer|efetuar)\s+(?:o\s+)?pagament/i.test(t)) return true;
  if (/\b(?:segurar|prorrogar|manter)\b[\s\S]{0,40}\b(?:di[aá]ria|reserva|prazo)\b/i.test(t)) {
    return true;
  }
  if (/\b(?:bloqueio|cancelament).*\breserva\b/i.test(t)) return true;
  if (/\breserva\b[\s\S]{0,60}\bcancelad[oa]\w*/i.test(t)) return true;
  if (/\bcancelad[oa]\w*[\s\S]{0,60}\breserva\b/i.test(t)) return true;
  if (/\bj[aá]\s+paguei\b/i.test(t)) return true;
  return false;
}

/** Pedido de alteração/atualização de reserva — C24. */
export function messageLooksLikeReservationUpdateRequest(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  return (
    /\b(?:atualizar|alterar|modificar|mudar|trocar)\b[\s\S]{0,50}\breserva\b/i.test(t) ||
    /\breserva\b[\s\S]{0,50}\b(?:atualizar|alterar|modificar|mudar|trocar)\b/i.test(t)
  );
}

/** Canal OTA informado pelo hóspede (C24). */
export function messageLooksLikeOtaChannel(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  return /\b(?:booking(?:\.com)?|airbnb|expedia|decolar|hotels\.com|agoda|trip\.com|hoteis\.com|ota)\b/i.test(
    t,
  );
}

/** Reserva feita direto com a Audaar/atendimento (C24 → handoff). */
export function messageLooksLikeDirectReservationChannel(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  if (messageLooksLikeOtaChannel(t)) return false;
  return (
    /\b(?:conosco|com voc[eê]s|com a audaar|direto(?:mente)?|no site|pelo site|balc[aã]o|atendimento|telefone|whatsapp)\b/i.test(
      t,
    ) ||
    /\b(?:fiz|feita|realizada)\s+(?:por|com|no|na)\s+(?:voc[eê]s|audaar|atendimento|equipe)\b/i.test(t)
  );
}

/** Pedido operacional de estadia (troca de quarto, etc.). */
export function messageLooksLikeStayOperationalRequest(userMessage?: string | null): boolean {
  const t = (userMessage ?? "").trim();
  if (!t) return false;
  return (
    /\btrocar de quarto\b/i.test(t) ||
    /\btroca de quarto\b/i.test(t) ||
    /\bmudar de quarto\b/i.test(t)
  );
}

export function messageLooksLikeEscalationTurn(userMessage?: string | null): boolean {
  return (
    messageLooksLikeHumanHandoffRequest(userMessage) ||
    messageLooksLikeOperationalComplaint(userMessage) ||
    /\breclam|irritad|p[eé]ssim\b/i.test((userMessage ?? "").trim())
  );
}

/** Última msg do agente pediu dados para reclamação (C13 coleta). */
export function assistantIsComplaintDataCollection(lastAssistantMessage?: string | null): boolean {
  const t = (lastAssistantMessage ?? "").trim();
  if (!t) return false;
  return (
    /sinto muito/i.test(t) &&
    /(?:hospedagem|unidade|quarto|localizador|n[uú]mero do quarto)/i.test(t)
  );
}

/** Última msg do agente perguntou o canal da reserva (C24). */
export function assistantIsReservationChannelPrompt(lastAssistantMessage?: string | null): boolean {
  const t = (lastAssistantMessage ?? "").trim();
  if (!t) return false;
  return (
    /onde\s+(?:foi\s+)?realizada\s+a\s+reserva/i.test(t) ||
    (/booking|airbnb|expedia|ota/i.test(t) && /(?:onde|local|canal|plataforma)/i.test(t))
  );
}

/** Hóspede informou unidade e/ou quarto após coleta C13. */
export function guestProvidesComplaintContext(userMessage?: string | null): boolean {
  const msg = (userMessage ?? "").trim();
  if (!msg) return false;
  const hasRoom =
    /\bquarto\s*#?\s*\d+\b/i.test(msg) ||
    /\bquarto\s+\d+\b/i.test(msg) ||
    /\bsu[ií]te\s+\d+\b/i.test(msg) ||
    /\b(?:n[uú]mero|num\.?)\s*(?:do\s+)?quarto\s*#?\s*\d+/i.test(msg);
  const hasEstablishment =
    /\b(?:audaar|hotel|club|suites|brooklin|rock|blue ocean|hospedagem|unidade)\b/i.test(msg);
  return hasRoom || (hasEstablishment && /\bquarto\b|\d{1,4}\b/i.test(msg));
}

/** Turno em que o Scheduler deve executar `call_human` (C13 / pedido humano). */
export function shouldRequireCallHumanThisTurn(opts: {
  userMessage?: string | null;
  lastAssistantMessage?: string | null;
}): boolean {
  const msg = (opts.userMessage ?? "").trim();
  if (!msg) return false;

  // C13a — pedido humano explícito (imediato).
  if (messageLooksLikeHumanHandoffRequest(msg)) return true;

  // C21 — pagamento/prazo (imediato).
  if (messageLooksLikeReservationPaymentOperational(msg)) return true;

  // Bloqueio de acesso — não consegue entrar no estabelecimento/quarto.
  if (userMessageLooksLikeAccessBlockedProblem(msg)) return true;

  // S1b passo 2 no mesmo turno: dificuldade + aceite explícito de handoff.
  if (messageLooksLikeCheckInDifficulty(msg) && isHandoffOfferAffirmation(msg)) return true;

  // C24 — reserva direta/conosco após pergunta de canal (não OTA).
  if (
    assistantIsReservationChannelPrompt(opts.lastAssistantMessage) &&
    messageLooksLikeDirectReservationChannel(msg)
  ) {
    return true;
  }

  // C13 — após coleta de reclamação.
  if (
    assistantIsComplaintDataCollection(opts.lastAssistantMessage) &&
    guestProvidesComplaintContext(msg)
  ) {
    return true;
  }

  // Reclamação irritada/urgente.
  if (
    messageLooksLikeOperationalComplaint(msg) &&
    /\b(irritad|impacient|agora|j[aá]|urgente|imediato)\b/i.test(msg)
  ) {
    return true;
  }

  return false;
}

/** Resposta afirma transferência/encaminhamento ao humano. */
export function replyClaimsHumanTransfer(text?: string | null): boolean {
  const t = (text ?? "").trim();
  if (!t) return false;
  // Modelo C6 Confirm pergunta "Posso encaminhar…?" — não é promessa de handoff já feito.
  if (assistantIsQuoteAvailabilityConfirm(t)) return false;
  if (/\bposso\s+(?:encaminh|transferir)/i.test(t)) return false;
  if (/\bdeseja\s+que\s+eu\s+(?:encaminh|transferir)/i.test(t)) return false;
  if (/\bquer\s+que\s+eu\s+(?:encaminh|transferir)/i.test(t)) return false;

  const humanCtx = /\b(?:humano|atendente|atendimento|equipe|suporte|operador)\b/i;

  return (
    /\b(transferi\w*|j[aá]\s+encaminh\w*|vou\s+encaminh\w*|encaminhei\w*|vou transferir|equipe de atendimento dar[aá] continuidade)\b/i.test(
      t,
    ) ||
    (/\btransferir\b/i.test(t) && humanCtx.test(t)) ||
    (/\bencaminh\w*\b/i.test(t) && humanCtx.test(t)) ||
    /\b(?:estou\s+)?(?:transferindo|encaminhando|direcionando|conectando)\b[\s\S]{0,50}\b(?:humano|atendente|atendimento|equipe|suporte|você|voce)\b/i.test(
      t,
    ) ||
    /\bvou\s+(?:te\s+|lhe\s+|você\s+|voce\s+)?(?:direcionar|conectar|colocar|passar|transferir|encaminhar)\b[\s\S]{0,55}\b(?:humano|atendente|atendimento|equipe|suporte)\b/i.test(
      t,
    ) ||
    /\bem\s+(?:breve|instantes|um\s+momento)\b[\s\S]{0,70}\b(?:atendente|equipe|humano|suporte)\b/i.test(t) ||
    /\b(?:aguarde|espere)(?:\s+um\s+instante)?\b[\s\S]{0,70}\b(?:atendente|equipe|humano|transferência|transferencia|suporte)\b/i.test(
      t,
    ) ||
    /\bpara\s+(?:o\s+)?atendimento\s+humano\b/i.test(t) ||
    /\bnoss[oa]\s+equipe\s+de\s+atendimento\b[\s\S]{0,50}\b(?:vai|irá|ira|assumir|atender|continuar)\b/i.test(t)
  );
}
