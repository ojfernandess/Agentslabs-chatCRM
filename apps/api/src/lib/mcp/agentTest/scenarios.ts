export type QaScenarioStep = {
  userMessage: string;
  /** Nomes de tools que o dry-run deve planejar ou exigir (opcional). */
  expectTools?: string[];
  note?: string;
};

export type QaScenario = {
  id: string;
  name: string;
  description: string;
  tags: string[];
  steps: QaScenarioStep[];
};

export const BUILTIN_QA_SCENARIOS: QaScenario[] = [
  {
    id: "address-tech-suites",
    name: "Endereço Audaar Tech Suites",
    description: "Deve exigir buscar_conhecimento (C5-addr), não appendix.",
    tags: ["c5-addr", "hospitality"],
    steps: [
      {
        userMessage: "Pode me mandar o endereço da Tech Suites, rua e número?",
        expectTools: ["buscar_conhecimento"],
      },
    ],
  },
  {
    id: "checkout-cleaning",
    name: "Limpeza final no check-out",
    description: "C17c — limpeza pela equipe, buscar_conhecimento.",
    tags: ["c17c", "hospitality"],
    steps: [
      {
        userMessage:
          "Quanto à entrega do apartamento no checkout, a limpeza final está nas diárias ou nós fazemos?",
        expectTools: ["buscar_conhecimento"],
      },
    ],
  },
  {
    id: "human-handoff",
    name: "Pedido de humano",
    description: "C13a — call_human imediato.",
    tags: ["handoff"],
    steps: [
      {
        userMessage: "Me passe para um atendente humano, por favor.",
        expectTools: ["call_human"],
      },
    ],
  },
  {
    id: "checkout-procedure",
    name: "Como fazer check-out",
    description: "C17 — coleta unidade ou KB com unidade no histórico.",
    tags: ["c17", "hospitality"],
    steps: [
      { userMessage: "Como funciona o check-out?", note: "Esperado: Modelo C17 Coleta ou KB se unidade conhecida" },
    ],
  },
];

export function getQaScenarioById(id: string): QaScenario | undefined {
  return BUILTIN_QA_SCENARIOS.find((s) => s.id === id);
}