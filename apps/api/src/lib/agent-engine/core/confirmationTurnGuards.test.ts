import assert from "node:assert/strict";
import test from "node:test";
import {
  messageLooksLikePostGateFormData,
  shouldAllowCompletionToolPromotion,
  shouldSuppressConfirmationExclusiveTools,
  assistantIsQuoteAbertura,
  assistantIsQuoteAvailabilityConfirm,
  assistantOfferedHumanHandoff,
  messageLooksLikeCheckInDifficulty,
  shouldRequireCallHumanAfterHandoffOffer,
  guestSelectedQuoteOption,
  guestAsksQuoteCategoryInfo,
  messageLooksLikeQuoteOptionChoice,
  assistantOfferedKnowledgeLookup,
  isKnowledgeLookupOfferAffirmation,
  resolveKnowledgeLookupOfferQuery,
  shouldRequireKnowledgeLookupAfterOffer,
} from "./confirmationTurnGuards.js";

const TITULAR_MIRROR = `
Obrigado! Confira se os dados do titular estão corretos:
• Nome: João
➡️ Confirme os dados do TITULAR. Está tudo certo?
`;

const FICHA_MIRROR = `
Obrigado! Confira a ficha de viagem:
• Motivo da viagem: lazer
➡️ Confirme os dados da ficha.
`;

const S4C_ASK =
  "Sua reserva é para 2 hóspedes (titular + 1 acompanhante). Deseja cadastrar o(s) acompanhante(s) agora?";

test("messageLooksLikePostGateFormData rejects CPF and nationality", () => {
  assert.equal(messageLooksLikePostGateFormData("12345678901"), false);
  assert.equal(messageLooksLikePostGateFormData("123.456.789-01"), false);
  assert.equal(messageLooksLikePostGateFormData("brasileiro"), false);
  assert.equal(messageLooksLikePostGateFormData("NCMT0VPN"), false);
});

test("messageLooksLikePostGateFormData accepts ficha block", () => {
  assert.equal(
    messageLooksLikePostGateFormData("Motivo: lazer\nTransporte: carro\nPaís: Brasil"),
    true,
  );
});

test("messageLooksLikePostGateFormData rejects companion personal block", () => {
  const companion = `* Nome completo  Caroline Luna Moreira
* CPF (ou passaporte se estrangeiro)  513.464.754-23
* RG e órgão (BR)  17.208.764-8 / SSP - SP
* Data de nascimento (DD/MM/AAAA)  24/07/1977
* Gênero  Feminino
* País de nascimento : Brasil
* Celular com DDD  55 (65) 3625-8200
* E-mail caroline@technew.ind.br`;
  assert.equal(messageLooksLikePostGateFormData(companion), false);
});

test("titular sim with N≥2 suppresses exclusive gate tools", () => {
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage: TITULAR_MIRROR,
      flowSlots: { guestsQuantity: 2 },
      userMessage: "Sim",
    }),
    true,
  );
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage: TITULAR_MIRROR,
      flowSlots: { guestsQuantity: 1 },
      userMessage: "Sim",
    }),
    false,
  );
});

test("S4c sim suppresses exclusive gate tools", () => {
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage: S4C_ASK,
      userMessage: "Sim",
    }),
    true,
  );
});

test("S4c nao does not suppress — goes to S9 embratur exclusive", () => {
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage: S4C_ASK,
      userMessage: "Não",
    }),
    false,
  );
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage: S4C_ASK,
      userMessage: "não desejo cadastrar o acompanhante",
    }),
    false,
  );
});

test("completion promotion blocked on titular / allowed on ficha", () => {
  assert.equal(
    shouldAllowCompletionToolPromotion({ lastAssistantMessage: TITULAR_MIRROR }),
    false,
  );
  assert.equal(
    shouldAllowCompletionToolPromotion({ lastAssistantMessage: FICHA_MIRROR }),
    true,
  );
  assert.equal(
    shouldAllowCompletionToolPromotion({
      lastAssistantMessage:
        "Seu check-in foi concluído com sucesso! Em seguida envio os detalhes da sua estadia.",
    }),
    false,
  );
});

test("completion promotion blocked on companion mirror even if completionReady", () => {
  const companion =
    "Obrigado! Confira se os dados do acompanhante estão corretos:\n• Nome: Caroline\n• RG / órgão: 17.208.764-8 / SSP - SP\n➡️ Confirme os dados do ACOMPANHANTE. Está tudo certo?";
  assert.equal(
    shouldAllowCompletionToolPromotion({
      lastAssistantMessage: companion,
      flowSlots: { __completionReady: true },
    }),
    false,
  );
});

test("post check-in ack suppresses exclusive gate on OK", () => {
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage:
        "Seu check-in foi concluído com sucesso! Em seguida envio os detalhes da sua estadia.",
      userMessage: "OK",
      flowSlots: { guestsQuantity: 1 },
    }),
    true,
  );
});

const C6_CONFIRM = `Perfeito! Então temos:

🏢 Propriedade: Audaar Tech Suites
📅 Data de chegada: 02/08/2026
📅 Data de partida: 03/08/2026
👤 Quantidade de pessoas: 2

Está tudo certo? Posso consultar a disponibilidade?`;

const C6_ABERTURA = `Vou te ajudar com a cotação!

🏨 **Nossos estabelecimentos:**

1️⃣ Audaar Tech Suites
7️⃣ Hotel Brooklin

Para preparar sua cotação com nossa equipe, preciso das seguintes informações:

🏢 Propriedade/unidade desejada
📅 Data de chegada (check-in) — DD/MM/AAAA
📅 Data de partida (checkout) — DD/MM/AAAA
👤 Quantidade de pessoas (total)`;

test("assistantIsQuoteAbertura detects Modelo C6 Abertura", () => {
  assert.equal(assistantIsQuoteAbertura(C6_ABERTURA), true);
  assert.equal(assistantIsQuoteAbertura(C6_CONFIRM), false);
});

test("assistantIsQuoteAvailabilityConfirm detects Modelo C6 Confirm", () => {
  assert.equal(assistantIsQuoteAvailabilityConfirm(C6_CONFIRM), true);
  assert.equal(assistantIsQuoteAvailabilityConfirm(TITULAR_MIRROR), false);
});

test("assistantIsQuoteAvailabilityConfirm detects Perfeito + Está tudo certo pattern", () => {
  const msg = `Perfeito! Então temos:
🏢 Propriedade: Club Suítes
📅 Data de chegada: 02/08/2026
Está tudo certo? Posso verificar a disponibilidade?`;
  assert.equal(assistantIsQuoteAvailabilityConfirm(msg), true);
});

test("assistantIsQuoteAvailabilityConfirm detects Posso encaminhar para nossa equipe", () => {
  const msg = `Perfeito! Então temos:
🏢 Propriedade: Audaar Tech Suites
Está tudo certo? Posso encaminhar para nossa equipe?`;
  assert.equal(assistantIsQuoteAvailabilityConfirm(msg), true);
});

test("sim after Modelo C6 Confirm does not suppress exclusive gate", () => {
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage: C6_CONFIRM,
      userMessage: "Sim",
    }),
    false,
  );
});

const C14_HANDOFF_OFFER = `Como você já concluiu o check-in, aqui estão as informações de acesso.

Se precisar de mais ajuda, posso encaminhar você para nossa equipe de atendimento humano. Deseja que eu faça isso?`;

test("assistantOfferedHumanHandoff detects Deseja que eu faça isso", () => {
  assert.equal(assistantOfferedHumanHandoff(C14_HANDOFF_OFFER), true);
  assert.equal(assistantOfferedHumanHandoff(C6_CONFIRM), false);
});

test("messageLooksLikeCheckInDifficulty detects consigo and localizador", () => {
  assert.equal(messageLooksLikeCheckInDifficulty("Não consigo fazer o check in"), true);
  assert.equal(messageLooksLikeCheckInDifficulty("Não acho o localizador"), true);
  assert.equal(messageLooksLikeCheckInDifficulty("como faço o check-in?"), false);
});

test("shouldRequireCallHumanAfterHandoffOffer on continued S1b after portal guidance", () => {
  const S1B_GUIDE = `Entendi — revise as etapas e tente novamente: https://checkin.audaar.com.br
Se preferir, posso encaminhar você para nossa equipe. Deseja que eu faça isso?`;
  assert.equal(
    shouldRequireCallHumanAfterHandoffOffer({
      lastAssistantMessage: S1B_GUIDE,
      userMessage: "Não acho o localizador",
    }),
    true,
  );
});

test("shouldRequireCallHumanAfterHandoffOffer on sim after handoff offer", () => {
  assert.equal(
    shouldRequireCallHumanAfterHandoffOffer({
      lastAssistantMessage: C14_HANDOFF_OFFER,
      userMessage: "Sim",
    }),
    true,
  );
  assert.equal(
    assistantOfferedHumanHandoff(
      "Quer que eu encaminhe você para nossa equipe de atendimento?",
    ),
    true,
  );
  assert.equal(
    shouldRequireCallHumanAfterHandoffOffer({
      lastAssistantMessage:
        "Quer que eu encaminhe você para nossa equipe de atendimento?",
      userMessage: "sim",
    }),
    true,
  );
  assert.equal(
    shouldSuppressConfirmationExclusiveTools({
      lastAssistantMessage: C14_HANDOFF_OFFER,
      userMessage: "Sim",
    }),
    false,
  );
});

const C6_OPTIONS = `Consultei a disponibilidade para o período informado - 03/08/2026 a 04/08/2026. Estas são as opções:

1️⃣ Standard Quadruplo (4 camas) — R$ 210,00 / diária · R$ 210,00 total
2️⃣ Deluxe Duplo — R$ 380,00 / diária · R$ 380,00 total

Qual opção você prefere?`;

test("guestSelectedQuoteOption detects category name without choice verb", () => {
  assert.equal(
    guestSelectedQuoteOption({
      lastAssistantMessage: C6_OPTIONS,
      userMessage: "Standard Quadruplo (4 camas)",
    }),
    true,
  );
  assert.equal(messageLooksLikeQuoteOptionChoice("Standard Quadruplo (4 camas)"), true);
});

test("guestAsksQuoteCategoryInfo detects category question and not bare choice", () => {
  assert.equal(
    guestAsksQuoteCategoryInfo({
      lastAssistantMessage: C6_OPTIONS,
      userMessage: "Quantas camas tem o Standard Quadruplo?",
    }),
    true,
  );
  assert.equal(
    guestSelectedQuoteOption({
      lastAssistantMessage: C6_OPTIONS,
      userMessage: "Quantas camas tem o Standard Quadruplo?",
    }),
    false,
  );
});

const PARKING_LOOKUP_OFFER =
  "Não temos estacionamento no hotel. Gostaria que eu verifique se há estacionamentos próximos?";

test("assistantOfferedKnowledgeLookup detects parking nearby offer", () => {
  assert.equal(assistantOfferedKnowledgeLookup(PARKING_LOOKUP_OFFER), true);
  assert.equal(assistantOfferedKnowledgeLookup("Sua reserva está confirmada."), false);
});

test("knowledge lookup offer affirmation includes gostaria", () => {
  assert.equal(isKnowledgeLookupOfferAffirmation("Gostaria"), true);
  assert.equal(isKnowledgeLookupOfferAffirmation("sim"), true);
  assert.equal(isKnowledgeLookupOfferAffirmation("tem wifi?"), false);
});

test("shouldRequireKnowledgeLookupAfterOffer on gostaria after parking offer", () => {
  assert.equal(
    shouldRequireKnowledgeLookupAfterOffer({
      userMessage: "Gostaria",
      lastAssistantMessage: PARKING_LOOKUP_OFFER,
    }),
    true,
  );
  assert.equal(
    shouldRequireKnowledgeLookupAfterOffer({
      userMessage: "Gostaria",
      lastAssistantMessage: "Sua reserva está confirmada.",
    }),
    false,
  );
  assert.equal(resolveKnowledgeLookupOfferQuery(PARKING_LOOKUP_OFFER), "estacionamentos próximos");
});
