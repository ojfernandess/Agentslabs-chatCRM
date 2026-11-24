import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationMatchesListScope,
  mergeConversationListRowWithLocal,
  mergeConversationScopeHint,
  type ConversationListScopeState,
  type ConversationScopeRow,
} from "./conversationListScope.js";

const baseRow = {
  id: "conv-1",
  status: "OPEN",
  assignedToId: "user-1",
  assignedTo: { id: "user-1", name: "Maria" },
};

test("mergeConversationScopeHint — ignora assignedTo null espúrio do WS", () => {
  const merged = mergeConversationScopeHint(baseRow, {
    assignedToId: "user-1",
    assignedTo: null,
  });
  assert.equal(merged.assignedTo?.id, "user-1");
  assert.equal(merged.assignedTo?.name, "Maria");
});

test("mergeConversationScopeHint — limpa assignee quando assignedToId é null", () => {
  const merged = mergeConversationScopeHint(baseRow, {
    assignedToId: null,
    assignedTo: null,
  });
  assert.equal(merged.assignedToId, null);
  assert.equal(merged.assignedTo, null);
});

test("mergeConversationScopeHint — assignedToId sem nome usa utilizador actual", () => {
  const unassignedRow: ConversationScopeRow = {
    id: "conv-1",
    status: "OPEN",
    assignedToId: null,
    assignedTo: null,
  };
  const merged = mergeConversationScopeHint(
    unassignedRow,
    { assignedToId: "user-2" },
    { currentUserId: "user-2", currentUserName: "João" },
  );
  assert.equal(merged.assignedTo?.id, "user-2");
  assert.equal(merged.assignedTo?.name, "João");
});

test("mergeConversationScopeHint — assignedToId sem nome preserva nome existente", () => {
  const merged = mergeConversationScopeHint(baseRow, { assignedToId: "user-1" });
  assert.equal(merged.assignedTo?.name, "Maria");
});

const humanAllScope: ConversationListScopeState = {
  botAttendanceActive: false,
  attendanceScopeActive: false,
  mineActive: false,
  statusFilter: "OPEN",
  teamFilter: "",
  inboxFilter: "",
  leadTypeFilter: "",
  hideResolvedInAllScope: true,
  orgAllScopeHumanOnly: true,
};

test("conversationMatchesListScope — fila do bot OPEN não entra em Abertas humanas", () => {
  assert.equal(
    conversationMatchesListScope(
      {
        id: "conv-bot",
        status: "OPEN",
        assignedToId: null,
        awaitingHumanHandoff: false,
        agentBotTriageActive: true,
      },
      humanAllScope,
    ),
    false,
  );
});

test("conversationMatchesListScope — OPEN atribuída continua em Abertas", () => {
  assert.equal(
    conversationMatchesListScope(
      {
        id: "conv-human",
        status: "OPEN",
        assignedToId: "user-1",
        awaitingHumanHandoff: false,
        agentBotTriageActive: true,
      },
      humanAllScope,
    ),
    true,
  );
});

test("mergeConversationScopeHint — assignedTo vazio preserva nome da linha", () => {
  const merged = mergeConversationScopeHint(baseRow, {
    assignedToId: "user-1",
    assignedTo: { id: "user-1", name: "" },
  });
  assert.equal(merged.assignedTo?.name, "Maria");
});

test("mergeConversationListRowWithLocal — preserva preview WS mais recente que list-row", () => {
  const local = {
    updatedAt: "2026-11-13T19:00:00.000Z",
    messages: [{ id: "m-new", body: "resposta do bot", createdAt: "2026-11-13T19:00:00.000Z" }],
  };
  const remote = {
    updatedAt: "2026-11-13T18:59:59.000Z",
    messages: [{ id: "m-old", body: "mensagem antiga", createdAt: "2026-11-13T18:59:00.000Z" }],
  };
  const merged = mergeConversationListRowWithLocal(remote, local);
  assert.equal(merged.messages?.[0]?.id, "m-new");
  assert.equal(merged.updatedAt, local.updatedAt);
});

test("mergeConversationListRowWithLocal — usa servidor quando preview é mais novo", () => {
  const local = {
    updatedAt: "2026-11-13T18:58:00.000Z",
    messages: [{ body: "local", createdAt: "2026-11-13T18:58:00.000Z" }],
  };
  const remote = {
    updatedAt: "2026-11-13T19:01:00.000Z",
    messages: [{ body: "servidor", createdAt: "2026-11-13T19:01:00.000Z" }],
  };
  const merged = mergeConversationListRowWithLocal(remote, local);
  assert.equal(merged.messages?.[0]?.body, "servidor");
  assert.equal(merged.updatedAt, remote.updatedAt);
});
