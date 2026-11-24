import type { Prisma, Message, Conversation, InboxChannelType } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import { prisma } from "../db.js";
import { WHATSAPP_SESSION_WINDOW_HOURS, pickMetaWhatsAppSendTo } from "@openconduit/shared";
import { getWhatsAppProviderBundleForInbox } from "../providers/factory.js";
import {
  getCachedInboxWithAgentBot,
  getCachedOrganizationSettings,
  runWithRequestLookupCache,
} from "./requestLookupCache.js";
import { MetaCloudApiProvider } from "../providers/meta.js";
import { isMetaCloudWhatsappProvider } from "./inboxWhatsappConfig.js";
import { sanitizeProviderErrorMessage } from "./providerErrorMessage.js";
import { appendTimelineEvent } from "./timeline.js";
import type { SendMessageInput } from "./messagePayload.js";
import {
  ensureConversationForChannelInbox,
  ensureConversationForWhatsAppContact,
  reopenResolvedConversationData,
} from "./conversationRouting.js";
import { computeAgentBotTriageActive, getAgentBotDispatchContextForInbox } from "./agentBotTriage.js";
import { broadcastConversationListSync } from "./conversationListRow.js";
import { isWebchatOutboundActive } from "./webchatSession.js";
import { getDefaultInboxId } from "./defaultInbox.js";
import {
  broadcastConversationMessageCreated,
  broadcastConversationMessageUpdated,
  notifyConversationNewMessage,
  serializeMessageForWorkspaceWs,
} from "./workspaceMessageBroadcast.js";
import {
  finishMessageTrace,
  maybeStartMessageTrace,
  runWithTraceHandle,
} from "./message-processing-monitor/service.js";
import { broadcastConversationUpdated } from "./workspaceHub.js";
import { promoteUserToOnlineIfInactive } from "./userAvailability.js";
import { assertCanSendOutboundMessage } from "./billing/planEnforcement.js";
import { evaluateWhatsappOutboundPolicy } from "./messagePolicyEngine.js";
import { recordMessageLedgerEntry } from "./messageBillingLedger.js";
import { META_CLOUD_HTTP_RETRY, withNetworkRetry } from "./networkRetry.js";
import { formatMetaSendErrorForStorage } from "./metaSendErrors.js";
import {
  messageReplyToInclude,
  resolveMessageReplyForApi,
  resolveOutboundReplyTarget,
  supportsWhatsAppQuotedReply,
} from "./messageReply.js";

import type { MessageTemplate } from "@prisma/client";
import {
  effectiveBodyVariableCount,
  extractBodyPlaceholdersInOrder,
  substituteBodyPlaceholders,
} from "./templateVariables.js";
import { sendTelegramNativeMessage } from "./telegramNativeSend.js";
import type { ChannelNativeConfig } from "./channelNativeTypes.js";
import { telegramChatIdFromContactPhone } from "./channelNativeTypes.js";
import {
  contactEmailForInboxChannel,
  defaultEmailSubject,
  resolveInboxEmailSmtpCredentials,
} from "./inboxEmailConfig.js";
import { sendInboxSmtpEmail } from "./inboxEmailSmtp.js";
import { buildEmailOutboundThreadHeaders } from "./emailThreadRouting.js";
import { loadEmailOutboundAttachment } from "./emailMediaAttachment.js";
import { composeEmailInboundBody, parseEmailAddressList } from "@openconduit/shared";
import {
  agentNameOnlyPrefixForExternalChannel,
  agentNameOnlyPrefixForced,
  botNameOnlyPrefix,
  prefixOutboundBodyForcedAgentName,
  prefixOutboundBodyForExternalChannel,
  prefixOutboundBodyWithBotName,
  telegramParseModeForAgentPrefix,
} from "./outboundAgentFormatting.js";

function outboundWebhookUrlFromConfig(config: unknown): string | null {
  if (config == null || typeof config !== "object") return null;
  const u = (config as { outboundWebhookUrl?: unknown }).outboundWebhookUrl;
  if (typeof u !== "string" || !u.trim()) return null;
  try {
    const parsed = new URL(u.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? u.trim() : null;
  } catch {
    return null;
  }
}

function notifyChannelOutboundWebhook(
  url: string,
  body: Record<string, unknown>,
  log: FastifyBaseLogger,
): void {
  void (async () => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) log.warn({ status: res.status, url }, "channel outbound webhook non-OK response");
    } catch (err) {
      log.warn({ err, url }, "channel outbound webhook request failed");
    }
  })();
}

async function isWhatsappSessionOpen(conversationId: string): Promise<boolean> {
  const lastInbound = await prisma.message.findFirst({
    where: { conversationId, direction: "INBOUND" },
    orderBy: { createdAt: "desc" },
  });
  if (!lastInbound) return false;
  const hoursSinceLastInbound =
    (Date.now() - lastInbound.createdAt.getTime()) / (1000 * 60 * 60);
  return hoursSinceLastInbound <= WHATSAPP_SESSION_WINDOW_HOURS;
}

async function resolveOutboundSenderNamePrefix(
  organizationId: string,
  actor: OutboundActor,
  isPrivate: boolean,
  channelType: InboxChannelType,
): Promise<string | null> {
  if (isPrivate) return null;
  if (actor.kind === "user" && actor.suppressNamePrefix) return null;
  if (actor.kind === "user") {
    return actor.forceNamePrefix
      ? await agentNameOnlyPrefixForced(organizationId, actor.userId, isPrivate, channelType)
      : await agentNameOnlyPrefixForExternalChannel(
          organizationId,
          actor.userId,
          isPrivate,
          channelType,
        );
  }
  if (actor.kind === "agent_bot") {
    return await botNameOnlyPrefix(organizationId, actor.botId, isPrivate, channelType);
  }
  return null;
}

export type OutboundActor =
  | { kind: "user"; userId: string; forceNamePrefix?: boolean; suppressNamePrefix?: boolean }
  | { kind: "agent_bot"; botId: string };

export type PostSendConversationPolicy = "default" | "bot_queue" | "human_handoff";

export async function deliverOutboundWhatsAppMessage(options: {
  organizationId: string;
  data: SendMessageInput;
  actor: OutboundActor;
  log: FastifyBaseLogger;
  /** Conversa nova quando ainda não existe (painel humano). */
  newConversation: { status: "OPEN" | "PENDING"; assignedToId?: string | null };
  /** Política após envio bem-sucedido (ex.: campanhas de follow-up). */
  postSendConversationPolicy?: PostSendConversationPolicy;
  /**
   * Anexa a mensagem a esta conversa (ex.: inquérito CSAT após RESOLVED), sem passar pelo
   * roteamento que poderia reabrir OUTRA conversa com `lockSingleConversation`.
   * Mantém status RESOLVED e preserva `csatSurveyToken` (não chama `reopenResolvedConversationData`).
   */
  pinnedConversationId?: string;
  /** Evita loop quando o envio veio de um fluxo CRM. */
  skipCrmFlowTrigger?: boolean;
  /**
   * Entrega pelo Web Chat externo (mesma conversa): não chama provider WhatsApp/Telegram/Email,
   * grava a mensagem com `channel = "WEBCHAT"` e o cliente recebe via sessão pública do Web Chat.
   */
  deliveryChannelOverride?: "WEBCHAT";
  /** Ignora roteamento automático para Web Chat (ex.: envio do link de continuidade). */
  forceWhatsAppDelivery?: boolean;
  /** Componentes Meta Cloud API completos (header/body/buttons) — integrações externas. */
  templateMetaComponents?: Array<Record<string, unknown>>;
  /** Regista mensagem OUTBOUND sem chamar o provider WhatsApp (template já enviado externamente). */
  skipWhatsappProviderDelivery?: boolean;
}): Promise<{ message: Message; conversation: Conversation }> {
  const {
    organizationId,
    data,
    actor,
    log,
    newConversation,
    pinnedConversationId,
    postSendConversationPolicy = "default",
    skipCrmFlowTrigger = false,
    deliveryChannelOverride,
    forceWhatsAppDelivery = false,
    templateMetaComponents,
    skipWhatsappProviderDelivery = false,
  } = options;

  const monitorHandle = maybeStartMessageTrace({
    direction: "OUTBOUND",
    organizationId,
    inboxId: data.inboxId ?? undefined,
    messageType: data.type,
    bodyLength: data.body?.length ?? 0,
  });

  const executeDelivery = async (): Promise<{ message: Message; conversation: Conversation }> => {
  let resolvedDeliveryChannel = deliveryChannelOverride;

  const {
    contactId,
    type,
    body,
    templateId,
    mediaUrl,
    mediaType,
    isPrivate,
    conversationId: dataConversationId,
    inboxId: dataInboxId,
    emailSubject,
    emailTo,
    emailCc,
    emailBcc,
    replyToMessageId,
  } = data;

  if (!isPrivate) {
    await assertCanSendOutboundMessage(organizationId);
  }

  if (actor.kind === "user" && !isPrivate) {
    await promoteUserToOnlineIfInactive(actor.userId, organizationId);
  }

  if (actor.kind === "agent_bot" && isPrivate) {
    throw new Error("Agent bot cannot send private notes");
  }

  const contact = await prisma.contact.findFirst({
    where: { id: contactId, organizationId },
  });
  if (!contact) {
    throw new Error("Contact not found");
  }
  if (contact.isBlocked && !isPrivate) {
    throw new Error("Contact is blocked");
  }

  const channelSettings = await getCachedOrganizationSettings(organizationId);
  const lockSingleConversation = channelSettings?.lockSingleConversation ?? false;
  let providerKind: string | null | undefined = channelSettings?.whatsappProvider;

  const targetConversationId = pinnedConversationId ?? dataConversationId;

  let conversation: Conversation;
  let inboxChannelType: InboxChannelType;
  let inboxChannelConfig: Prisma.JsonValue | null;
  let whatsappProviderBundle: Awaited<ReturnType<typeof getWhatsAppProviderBundleForInbox>> | null = null;

  if (targetConversationId) {
    const conv = await prisma.conversation.findFirst({
      where: { id: targetConversationId, organizationId, contactId },
      include: { inbox: { select: { channelType: true, channelConfig: true } } },
    });
    if (!conv) {
      throw new Error("Conversation not found");
    }
    inboxChannelType = conv.inbox.channelType;
    inboxChannelConfig = conv.inbox.channelConfig ?? null;
    const { inbox: _inbox, ...rest } = conv;
    conversation = rest;
    if (conversation.status === "RESOLVED" && !pinnedConversationId) {
      const agentCtxPre = await getAgentBotDispatchContextForInbox(organizationId, conversation.inboxId);
      const botTriageActive = Boolean(agentCtxPre);
      let activeConversationStatus: "OPEN" | "PENDING" =
        actor.kind === "user" ? "OPEN" : botTriageActive ? "PENDING" : "OPEN";
      if (postSendConversationPolicy === "bot_queue" || postSendConversationPolicy === "human_handoff") {
        activeConversationStatus = "PENDING";
      }
      conversation = await prisma.conversation.update({
        where: { id: conversation.id },
        data: reopenResolvedConversationData(activeConversationStatus),
      });
    }
    whatsappProviderBundle = await getWhatsAppProviderBundleForInbox(organizationId, conversation.inboxId);
    providerKind = whatsappProviderBundle.kind ?? providerKind;
  } else {
    const explicitInboxId = dataConversationId ? undefined : dataInboxId;
    if (explicitInboxId) {
      const inboxRow = await getCachedInboxWithAgentBot(organizationId, explicitInboxId);
      if (!inboxRow) {
        throw new Error("Inbox not found");
      }
      const agentCtxPre = await getAgentBotDispatchContextForInbox(organizationId, explicitInboxId);
      const botTriageActive = Boolean(agentCtxPre);
      let activeConversationStatus: "OPEN" | "PENDING" =
        actor.kind === "user" ? "OPEN" : botTriageActive ? "PENDING" : "OPEN";
      if (postSendConversationPolicy === "bot_queue" || postSendConversationPolicy === "human_handoff") {
        activeConversationStatus = "PENDING";
      }
      const base = await ensureConversationForChannelInbox({
        organizationId,
        contactId,
        inboxId: explicitInboxId,
        lockSingleConversation,
        activeConversationStatus,
        createDefaults: {
          status: newConversation.status,
          assignedToId: newConversation.assignedToId ?? null,
        },
      });
      const conv = await prisma.conversation.findFirst({
        where: { id: base.id },
        include: { inbox: { select: { channelType: true, channelConfig: true } } },
      });
      if (!conv) {
        throw new Error("Conversation not found");
      }
      inboxChannelType = conv.inbox.channelType;
      inboxChannelConfig = conv.inbox.channelConfig ?? null;
      const { inbox: _inbox, ...rest } = conv;
      conversation = rest;
    } else {
      const defInbox = await getDefaultInboxId(organizationId);
      const agentCtxPre = await getAgentBotDispatchContextForInbox(organizationId, defInbox);
      const botTriageActive = Boolean(agentCtxPre);
      let activeConversationStatus: "OPEN" | "PENDING" =
        actor.kind === "user" ? "OPEN" : botTriageActive ? "PENDING" : "OPEN";
      if (postSendConversationPolicy === "bot_queue" || postSendConversationPolicy === "human_handoff") {
        activeConversationStatus = "PENDING";
      }
      const base = await ensureConversationForWhatsAppContact({
        organizationId,
        contactId,
        lockSingleConversation,
        activeConversationStatus,
        createDefaults: {
          status: newConversation.status,
          assignedToId: newConversation.assignedToId ?? null,
        },
      });
      const conv = await prisma.conversation.findFirst({
        where: { id: base.id },
        include: { inbox: { select: { channelType: true, channelConfig: true } } },
      });
      if (!conv) {
        throw new Error("Conversation not found");
      }
      inboxChannelType = conv.inbox.channelType;
      inboxChannelConfig = conv.inbox.channelConfig ?? null;
      const { inbox: _inbox, ...rest } = conv;
      conversation = rest;
    }
    whatsappProviderBundle = await getWhatsAppProviderBundleForInbox(organizationId, conversation.inboxId);
    providerKind = whatsappProviderBundle.kind ?? providerKind;
  }

  /** Continuidade Web Chat na mesma conversa (ex.: inbox WhatsApp + link /s/…): só WhatsApp quando `forceWhatsAppDelivery`. */
  if (!resolvedDeliveryChannel && !forceWhatsAppDelivery && !isPrivate && type !== "TEMPLATE") {
    if (await isWebchatOutboundActive(organizationId, conversation.id)) {
      resolvedDeliveryChannel = "WEBCHAT";
    }
  }

  const isMetaCloudWhatsapp =
    inboxChannelType === "WHATSAPP" && isMetaCloudWhatsappProvider(providerKind);
  const isMetaProvider = isMetaCloudWhatsapp;

  if (type === "TEMPLATE" && !isPrivate && inboxChannelType !== "WHATSAPP") {
    throw new Error("WhatsApp message templates are only supported for WhatsApp inboxes");
  }

  /** Janela de 24h é política da WhatsApp Cloud API (Meta / 360dialog / Twilio). Evolution API não aplica. */
  const enforceWhatsapp24hSession =
    inboxChannelType === "WHATSAPP" &&
    providerKind !== "evolution" &&
    providerKind !== "evolution_go" &&
    (isMetaCloudWhatsappProvider(providerKind) ||
      providerKind === "twilio" ||
      providerKind == null);

  if (!isPrivate && type !== "TEMPLATE" && enforceWhatsapp24hSession && !resolvedDeliveryChannel) {
    const sessionOpen = await isWhatsappSessionOpen(conversation.id);
    if (!sessionOpen) {
      /** Message Policy Engine: registar decisão bloqueada no ledger (observabilidade; nunca quebra o fluxo). */
      void recordMessageLedgerEntry({
        organizationId,
        conversationId: conversation.id,
        contactId,
        inboxId: conversation.inboxId,
        channel: "WHATSAPP",
        provider: isMetaCloudWhatsapp ? "meta_cloud_api" : (providerKind ?? null),
        category: "UNKNOWN",
        billingStatus: "BLOCKED",
        policyDecision: "REQUIRES_TEMPLATE",
        policyReason: "Fora da janela de 24h — apenas templates aprovados",
        recipientPhone: contact.phone,
      });
      throw new Error("Outside 24-hour session window. Only template messages can be sent.");
    }
  }

  let templateRow: MessageTemplate | null = null;
  let messageBody = body;
  if (type === "TEMPLATE" && templateId) {
    templateRow = await prisma.messageTemplate.findFirst({
      where: { id: templateId, organizationId },
    });
    if (!templateRow) {
      throw new Error("Template not found");
    }
    const params = data.templateBodyParameters ?? [];
    const templateVarCount = effectiveBodyVariableCount(templateRow.body, templateRow.bodyVariableCount);
    if (templateVarCount > 0 && params.length !== templateVarCount) {
      throw new Error(
        `Template requires exactly ${templateVarCount} variable(s) for the message body`,
      );
    }
    messageBody = substituteBodyPlaceholders(templateRow.body, params);
  } else if (type === "TEMPLATE") {
    throw new Error("Template not found");
  }

  if (type === "TEMPLATE" && !isPrivate && inboxChannelType === "WHATSAPP" && isMetaProvider && templateRow) {
    if (!templateRow.providerTemplateId?.trim()) {
      throw new Error(
        "Template is missing the WhatsApp Business template name. Reload templates (sync runs when you open the list) or pick a synced model.",
      );
    }
  }

  const needsSeparateSenderPrefix =
    !isPrivate &&
    (type === "TEMPLATE" ||
      (type === "AUDIO" && !messageBody?.trim()) ||
      (inboxChannelType === "TELEGRAM" && type !== "TEXT"));

  /**
   * Meta Cloud API: texto livre antes de template só é permitido dentro da janela de 24h.
   * Campanhas (contatos frios) enviam só o template; Evolution suporta prefixo separado.
   */
  let shouldSendSeparateSenderPrefix = needsSeparateSenderPrefix;
  if (needsSeparateSenderPrefix && isMetaCloudWhatsapp && type === "TEMPLATE") {
    shouldSendSeparateSenderPrefix = await isWhatsappSessionOpen(conversation.id);
  }

  let bodyForExternal = messageBody ?? "";
  if (!isPrivate && !needsSeparateSenderPrefix && actor.kind === "user" && !actor.suppressNamePrefix) {
    bodyForExternal = actor.forceNamePrefix
      ? await prefixOutboundBodyForcedAgentName(
          organizationId,
          actor.userId,
          messageBody,
          Boolean(isPrivate),
          inboxChannelType,
        )
      : await prefixOutboundBodyForExternalChannel(
          organizationId,
          actor.userId,
          messageBody,
          Boolean(isPrivate),
          inboxChannelType,
        );
  } else if (!isPrivate && !needsSeparateSenderPrefix && actor.kind === "agent_bot") {
    bodyForExternal = await prefixOutboundBodyWithBotName(
      organizationId,
      actor.botId,
      messageBody,
      Boolean(isPrivate),
      inboxChannelType,
    );
  }

  let storedBody = messageBody;

  let outboundReply:
    | { replyToMessageId: string; replyToProviderMsgId: string }
    | null = null;
  if (!isPrivate && replyToMessageId) {
    outboundReply = await resolveOutboundReplyTarget({
      organizationId,
      conversationId: conversation.id,
      replyToMessageId,
    });
  }

  let message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: "OUTBOUND",
      type,
      body: storedBody,
      mediaUrl,
      mediaType: mediaType ?? (type === "AUDIO" ? "audio/*" : undefined),
      isPrivate: Boolean(isPrivate),
      providerMsgId: null,
      channel: resolvedDeliveryChannel ?? null,
      status: "SENT",
      actorUserId: actor.kind === "user" ? actor.userId : null,
      replyToMessageId: outboundReply?.replyToMessageId ?? null,
    },
    include: {
      actorUser: {
        select: { id: true, name: true, displayName: true, showAgentNameInChat: true },
      },
      replyTo: messageReplyToInclude,
    },
  });

  const deferWorkspaceMessageNotify =
    !isPrivate &&
    (postSendConversationPolicy === "bot_queue" || postSendConversationPolicy === "human_handoff");

  const publishWorkspaceMessageCreated = () => {
    const payload = serializeMessageForWorkspaceWs(message, {
      contactName: contact.name,
      replyTo: resolveMessageReplyForApi(message, contact.name),
    });
    if (deferWorkspaceMessageNotify) {
      broadcastConversationMessageCreated(organizationId, conversation.id, payload);
      return;
    }
    notifyConversationNewMessage(organizationId, conversation.id, payload);
  };

  if (!deferWorkspaceMessageNotify) {
    publishWorkspaceMessageCreated();
  }

  let providerMsgId: string | undefined;
  /** Assunto resolvido no canal EMAIL — persistido no body para listagens/títulos. */
  let resolvedEmailSubject: string | null = null;
  let providerDeliveryError: Error | null = null;
  if (!isPrivate && !resolvedDeliveryChannel && !skipWhatsappProviderDelivery && inboxChannelType === "WHATSAPP") {
    try {
      if (!whatsappProviderBundle) {
        whatsappProviderBundle = await getWhatsAppProviderBundleForInbox(organizationId, conversation.inboxId);
      }
      const provider = whatsappProviderBundle.provider;
      if (provider) {
        const to =
          contact.waId && contact.waId.includes("@g.us")
            ? contact.waId
            : isMetaProvider
              ? (pickMetaWhatsAppSendTo(contact.phone, contact.waId) ?? contact.phone)
              : contact.phone;

        if (shouldSendSeparateSenderPrefix) {
          const nameOnly = await resolveOutboundSenderNamePrefix(
            organizationId,
            actor,
            Boolean(isPrivate),
            inboxChannelType,
          );
          if (nameOnly) {
            try {
              await withNetworkRetry(
                () => provider.sendMessage({ to, type: "TEXT", body: nameOnly }),
                isMetaProvider ? META_CLOUD_HTTP_RETRY : undefined,
              );
            } catch (err) {
              log.warn(err, "Failed to send sender name prefix before WhatsApp message");
            }
          }
        }

        const usesMetaTemplateApi =
          type === "TEMPLATE" &&
          Boolean(templateRow?.providerTemplateId) &&
          (isMetaProvider || provider instanceof MetaCloudApiProvider);

        const templateVarCount = templateRow
          ? effectiveBodyVariableCount(templateRow.body, templateRow.bodyVariableCount)
          : 0;
        const templateBodyParams =
          templateVarCount > 0 ? (data.templateBodyParameters ?? []) : undefined;
        const templateBodyParamNames =
          templateBodyParams?.length && templateRow
            ? extractBodyPlaceholdersInOrder(templateRow.body)
            : undefined;

        const quotedReplyId =
          outboundReply && supportsWhatsAppQuotedReply(providerKind)
            ? outboundReply.replyToProviderMsgId
            : undefined;
        providerMsgId = await withNetworkRetry(
          () =>
            provider.sendMessage({
              to,
              type,
              body: bodyForExternal,
              mediaUrl,
              mediaType,
              ...(quotedReplyId ? { replyToProviderMsgId: quotedReplyId } : {}),
              ...(usesMetaTemplateApi
                ? {
                    templateName: templateRow!.providerTemplateId!,
                    templateLanguage: templateRow!.templateLanguage,
                    templateBodyParameters: templateBodyParams,
                    templateBodyParameterNames: templateBodyParamNames,
                    templateComponents: templateMetaComponents,
                  }
                : {}),
            }),
          isMetaProvider ? META_CLOUD_HTTP_RETRY : undefined,
        );
      }
    } catch (err) {
      log.error(err, "Failed to send message via WhatsApp provider");
      const rawErr = err instanceof Error ? err : new Error(String(err));
      providerDeliveryError = new Error(formatMetaSendErrorForStorage(rawErr), { cause: rawErr });
    }
  } else if (!isPrivate && !resolvedDeliveryChannel && inboxChannelType === "TELEGRAM") {
    const cfg = inboxChannelConfig as ChannelNativeConfig | null;
    const token = cfg?.telegramBotToken?.trim();
    const chatId = telegramChatIdFromContactPhone(contact.phone, "TELEGRAM");
    if (token && chatId) {
      if (needsSeparateSenderPrefix) {
        const nameOnly = await resolveOutboundSenderNamePrefix(
          organizationId,
          actor,
          Boolean(isPrivate),
          inboxChannelType,
        );
        if (nameOnly) {
          try {
            await sendTelegramNativeMessage({
              botToken: token,
              chatId,
              text: nameOnly,
              log,
              parseMode: telegramParseModeForAgentPrefix(nameOnly),
            });
          } catch (err) {
            log.warn(err, "Failed to send sender name prefix before telegram message");
          }
        }
      }
      if (type === "TEXT") {
        const text = bodyForExternal.trim();
        if (text) {
          const tgId = await sendTelegramNativeMessage({
            botToken: token,
            chatId,
            text,
            log,
            parseMode: telegramParseModeForAgentPrefix(text),
          });
          providerMsgId = tgId;
        }
      }
    }
  } else if (
    !isPrivate &&
    !resolvedDeliveryChannel &&
    inboxChannelType === "EMAIL" &&
    (type === "TEXT" || type === "IMAGE" || type === "DOCUMENT")
  ) {
    const creds = resolveInboxEmailSmtpCredentials(inboxChannelConfig);
    const contactEmail = contactEmailForInboxChannel(contact, "EMAIL");
    const toList = parseEmailAddressList(emailTo);
    const ccList = parseEmailAddressList(emailCc);
    const bccList = parseEmailAddressList(emailBcc);
    const to = toList.length > 0 ? toList : contactEmail ? [contactEmail] : [];
    if (!creds) {
      throw new Error("Email inbox SMTP is not configured");
    }
    if (to.length === 0) {
      throw new Error("Contact has no email address for this channel");
    }

    const emailAttachments = [];
    if ((type === "IMAGE" || type === "DOCUMENT") && mediaUrl?.trim()) {
      const loaded = await loadEmailOutboundAttachment({
        mediaUrl,
        mediaType,
        filenameHint: messageBody,
      });
      if (!loaded) {
        throw new Error("Attachment file not found or unreadable");
      }
      emailAttachments.push(loaded);
    }

    const text = bodyForExternal.trim();
    if (text || emailAttachments.length > 0) {
      const inboxRow = await prisma.inbox.findUnique({
        where: { id: conversation.inboxId },
        select: { name: true },
      });
      const priorOutbound = await prisma.message.count({
        where: { conversationId: conversation.id, direction: "OUTBOUND", isPrivate: false },
      });
      const subject =
        emailSubject?.trim() ||
        defaultEmailSubject(inboxRow?.name ?? "OpenNexo CRM", contact.name, priorOutbound > 0);
      resolvedEmailSubject = subject;
      const threadHeaders = await buildEmailOutboundThreadHeaders(conversation.id);
      const emailText =
        text ||
        (emailAttachments[0]?.filename ? `Anexo: ${emailAttachments[0].filename}` : "(anexo)");
      try {
        const sent = await sendInboxSmtpEmail({
          creds,
          to,
          cc: ccList.length > 0 ? ccList : undefined,
          bcc: bccList.length > 0 ? bccList : undefined,
          subject,
          text: emailText,
          replyTo: creds.fromAddress,
          inReplyTo: threadHeaders.inReplyTo,
          references: threadHeaders.references,
          attachments: emailAttachments,
        });
        providerMsgId = sent.messageId ?? undefined;
      } catch (err) {
        log.error(err, "Failed to send message via inbox SMTP");
        const rawErr = err instanceof Error ? err : new Error(String(err));
        providerDeliveryError = new Error(formatMetaSendErrorForStorage(rawErr), { cause: rawErr });
      }
    }
  }

  if (
    !isPrivate &&
    inboxChannelType === "EMAIL" &&
    resolvedEmailSubject &&
    type === "TEXT" &&
    messageBody != null
  ) {
    storedBody = composeEmailInboundBody(resolvedEmailSubject, messageBody, { stripQuotes: false });
  }

  const outboundStatus = skipWhatsappProviderDelivery && !isPrivate && inboxChannelType === "WHATSAPP"
    ? "SENT"
    : resolvedDeliveryChannel
    ? "SENT"
    : isPrivate
    ? "SENT"
    : inboxChannelType === "WHATSAPP"
      ? providerMsgId
        ? "SENT"
        : "FAILED"
      : inboxChannelType === "TELEGRAM" && type === "TEXT"
        ? providerMsgId
          ? "SENT"
          : "FAILED"
        : inboxChannelType === "EMAIL" &&
            (type === "TEXT" || type === "IMAGE" || type === "DOCUMENT")
          ? providerMsgId
            ? "SENT"
            : "FAILED"
          : "SENT";

  const nextProviderError =
    providerDeliveryError != null
      ? sanitizeProviderErrorMessage(providerDeliveryError.message)
      : outboundStatus !== "FAILED"
        ? null
        : undefined;

  const needsMessagePatch =
    (providerMsgId ?? null) !== message.providerMsgId ||
    outboundStatus !== message.status ||
    storedBody !== message.body ||
    (nextProviderError !== undefined &&
      (nextProviderError ?? null) !== (message.providerError ?? null));

  if (needsMessagePatch) {
    message = await prisma.message.update({
      where: { id: message.id },
      data: {
        providerMsgId: providerMsgId ?? null,
        status: outboundStatus,
        body: storedBody,
        ...(nextProviderError !== undefined ? { providerError: nextProviderError } : {}),
      },
      include: {
        actorUser: {
          select: { id: true, name: true, displayName: true, showAgentNameInChat: true },
        },
        replyTo: messageReplyToInclude,
      },
    });
    if (outboundStatus === "FAILED") {
      broadcastConversationMessageUpdated(organizationId, conversation.id, {
        id: message.id,
        status: outboundStatus,
        providerError: message.providerError ?? null,
      });
    }
  }

  if (providerDeliveryError) {
    throw providerDeliveryError;
  }

  /** Cost Policy: ledger de mensagens (ESTIMATIVA — nunca cobrança oficial; fire-and-forget). */
  if (!isPrivate) {
    void (async () => {
      try {
        const policy = await evaluateWhatsappOutboundPolicy({
          conversationId: conversation.id,
          isTemplate: type === "TEMPLATE",
          templateMetaCategory: templateRow?.metaCategory ?? null,
          windowEnforced: enforceWhatsapp24hSession,
          webchatDelivery: Boolean(resolvedDeliveryChannel),
        });
        await recordMessageLedgerEntry({
          organizationId,
          conversationId: conversation.id,
          contactId,
          inboxId: conversation.inboxId,
          messageId: message.id,
          providerMessageId: providerMsgId ?? null,
          channel: resolvedDeliveryChannel ?? inboxChannelType,
          provider: resolvedDeliveryChannel
            ? "opennexo_webchat"
            : inboxChannelType === "WHATSAPP"
              ? isMetaCloudWhatsapp
                ? "meta_cloud_api"
                : (providerKind ?? null)
              : inboxChannelType.toLowerCase(),
          category: resolvedDeliveryChannel ? "SERVICE" : policy.category,
          templateId: type === "TEMPLATE" ? (templateRow?.id ?? null) : null,
          isTemplate: type === "TEMPLATE",
          serviceWindowOpenAtSend:
            resolvedDeliveryChannel || policy.windowStatus === "NOT_APPLICABLE"
              ? null
              : policy.windowStatus === "OPEN",
          billingStatus: outboundStatus === "FAILED" ? "FAILED" : "SENT",
          policyDecision: policy.decision,
          policyReason: policy.reason,
          recipientPhone: contact.phone,
        });
      } catch (err) {
        log.warn({ err, messageId: message.id }, "message billing ledger record failed");
      }
    })();
  }

  const actorUserId = actor.kind === "user" ? actor.userId : undefined;
  const payload: Record<string, unknown> = {
    messageId: message.id,
    conversationId: conversation.id,
    type,
    body: storedBody,
    mediaUrl: mediaUrl ?? null,
    isPrivate: Boolean(isPrivate),
    status: message.status,
  };
  if (actor.kind === "agent_bot") {
    payload.agentBotId = actor.botId;
  }

  const timelineChannel = inboxChannelType.toLowerCase();

  await appendTimelineEvent({
    organizationId,
    subjectType: "CONTACT",
    subjectId: contactId,
    eventType: "message.outbound",
    channel: timelineChannel,
    payload: payload as Prisma.InputJsonValue,
    actorUserId,
    sourceId: message.id,
  }).catch((err) => {
    log.warn({ err }, "Failed to append contact timeline event");
  });

  const hookUrl = outboundWebhookUrlFromConfig(inboxChannelConfig);
  if (hookUrl && !isPrivate && inboxChannelType !== "WHATSAPP") {
    notifyChannelOutboundWebhook(
      hookUrl,
      {
        event: "message.outbound",
        organizationId,
        conversationId: conversation.id,
        contactId,
        messageId: message.id,
        inboxChannelType,
        type,
        body: (bodyForExternal || messageBody) ?? null,
        mediaUrl: mediaUrl ?? null,
        mediaType: mediaType ?? null,
      },
      log,
    );
  }

  const convPatch: {
    updatedAt: Date;
    assignedToId?: string | null;
    status?: "OPEN" | "PENDING";
    awaitingHumanHandoff?: boolean;
  } = {
    updatedAt: new Date(),
  };
  /** Só atribuir ao agente / passar a OPEN quando a mensagem **ao cliente** foi entregue com sucesso.
   * Antes: QUALQUER tentativa (incl. WhatsApp FAILED) já punha `assignedToId`, bloqueando o webhook do agent bot. */
  const deliveredToClient = !isPrivate && outboundStatus === "SENT";
  if (deliveredToClient && postSendConversationPolicy === "bot_queue") {
    convPatch.status = "PENDING";
    convPatch.assignedToId = null;
    convPatch.awaitingHumanHandoff = false;
  } else if (deliveredToClient && postSendConversationPolicy === "human_handoff") {
    convPatch.status = "PENDING";
    convPatch.assignedToId = null;
    convPatch.awaitingHumanHandoff = true;
  } else if (actor.kind === "user" && deliveredToClient && conversation.status !== "RESOLVED") {
    convPatch.assignedToId = actor.userId;
    convPatch.awaitingHumanHandoff = false;
    if (conversation.status === "PENDING") {
      convPatch.status = "OPEN";
    }
  }

  const updatedConversation = await prisma.conversation.update({
    where: { id: conversation.id },
    data: convPatch,
    include: {
      assignedTo: { select: { id: true, name: true } },
    },
  });

  if (deferWorkspaceMessageNotify) {
    publishWorkspaceMessageCreated();
  }

  const hasStructuralConvPatch =
    convPatch.status !== undefined ||
    convPatch.assignedToId !== undefined ||
    typeof convPatch.awaitingHumanHandoff === "boolean";

  if (hasStructuralConvPatch) {
    const agentCtx = await getAgentBotDispatchContextForInbox(organizationId, updatedConversation.inboxId);
    const agentBotTriageActive = computeAgentBotTriageActive(agentCtx, inboxChannelType);
    broadcastConversationListSync(
      organizationId,
      {
        id: updatedConversation.id,
        status: updatedConversation.status,
        assignedToId: updatedConversation.assignedToId,
        assignedTo: updatedConversation.assignedTo,
        teamId: updatedConversation.teamId,
        inboxId: updatedConversation.inboxId,
        awaitingHumanHandoff: updatedConversation.awaitingHumanHandoff,
        updatedAt: updatedConversation.updatedAt,
      },
      agentBotTriageActive,
    );
  } else {
    broadcastConversationUpdated(organizationId, conversation.id, {
      updatedAt: updatedConversation.updatedAt.toISOString(),
    });
  }

  if (!skipCrmFlowTrigger && !isPrivate && outboundStatus === "SENT") {
    const { fireCrmFlowTriggers } = await import("./crmFlowHooks.js");
    fireCrmFlowTriggers(
      organizationId,
      "message_sent",
      {
        messageId: message.id,
        conversationId: updatedConversation.id,
        contactId,
        body: message.body ?? "",
        channel: inboxChannelType,
      },
      log,
    );
  }

  return { message, conversation: updatedConversation };
  };

  try {
    const runDelivery = async () =>
      monitorHandle
        ? await runWithTraceHandle(monitorHandle, executeDelivery)
        : await executeDelivery();
    const result = await runWithRequestLookupCache(runDelivery);
    finishMessageTrace(monitorHandle, "completed");
    return result;
  } catch (err) {
    finishMessageTrace(monitorHandle, "error", err instanceof Error ? err.message : String(err));
    throw err;
  }
}
