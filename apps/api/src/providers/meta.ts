import crypto from "node:crypto";
import {
  WhatsAppProviderInterface,
  SendMessageParams,
  IncomingMessage,
  ReactionUpdate,
  StatusUpdate,
  WebhookParseResult,
} from "./types.js";
import { formatMetaWebhookStatusError } from "../lib/providerErrorMessage.js";
import { metaGraphFetch } from "../lib/metaGraphHttp.js";
import {
  MetaSendError,
  buildMetaMessagesUrl,
  extractFetchErrorDiagnostics,
  maskPhoneNumberId,
  validateMetaSendConfig,
} from "../lib/metaSendErrors.js";
import { recordMetaSendOutcome } from "../lib/message-processing-monitor/service.js";
import {
  formatMetaWhatsAppRecipient,
  isMetaQuotedProviderMessageId,
} from "@openconduit/shared";

function metaIdDigits(value: string | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function metaLooksLikePhoneId(value: string | undefined): boolean {
  const digits = metaIdDigits(value);
  return digits.length >= 10 && digits.length <= 15;
}

/** Prefers contacts.wa_id when messages.from is a LID, not the E.164 already in the CRM. */
export function resolveMetaInboundFrom(from: string, contactWaId?: string): string {
  const fromDigits = metaIdDigits(from);
  const waDigits = metaIdDigits(contactWaId);
  if (metaLooksLikePhoneId(contactWaId) && !metaLooksLikePhoneId(from)) {
    return `+${waDigits}`;
  }
  if (
    metaLooksLikePhoneId(contactWaId) &&
    metaLooksLikePhoneId(from) &&
    waDigits.startsWith("55") &&
    !fromDigits.startsWith("55")
  ) {
    return `+${waDigits}`;
  }
  return `+${fromDigits || from.replace(/^\+/, "")}`;
}

export class MetaCloudApiProvider implements WhatsAppProviderInterface {
  private apiKey: string;
  private phoneNumberId: string;
  private webhookVerifyToken: string | null;
  private baseUrl = "https://graph.facebook.com/v21.0";

  constructor(apiKey: string, phoneNumberId: string, webhookVerifyToken: string | null = null) {
    this.apiKey = apiKey;
    this.phoneNumberId = phoneNumberId;
    this.webhookVerifyToken = webhookVerifyToken;
  }

  private async postMessages(
    payload: Record<string, unknown>,
    logContext: { messageType: string },
  ): Promise<string> {
    validateMetaSendConfig(this.phoneNumberId, this.apiKey);
    const url = buildMetaMessagesUrl(this.baseUrl, this.phoneNumberId);
    const started = Date.now();
    console.info("[META][SEND][START]", {
      phoneNumberId: maskPhoneNumberId(this.phoneNumberId),
      messageType: logContext.messageType,
      graphApiVersion: this.baseUrl.replace("https://graph.facebook.com/", ""),
    });

    let response: Response;
    try {
      response = await metaGraphFetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      const networkErr = MetaSendError.network(err, extractFetchErrorDiagnostics(err));
      recordMetaSendOutcome({
        durationMs: Date.now() - started,
        error: networkErr.message,
      });
      throw networkErr;
    }

    if (!response.ok) {
      const errorText = await response.text();
      let metaCode: number | undefined;
      let metaMessage: string | undefined;
      try {
        const parsed = JSON.parse(errorText) as { error?: { code?: number; message?: string } };
        metaCode = parsed.error?.code;
        metaMessage = parsed.error?.message;
      } catch {
        // resposta não-JSON da Meta
      }
      console.error("[META][SEND][API_ERROR]", {
        phoneNumberId: maskPhoneNumberId(this.phoneNumberId),
        httpStatus: response.status,
        metaCode,
        durationMs: Date.now() - started,
      });
      const apiErr = MetaSendError.api(response.status, metaCode, metaMessage, errorText);
      recordMetaSendOutcome({
        durationMs: Date.now() - started,
        httpStatus: response.status,
        error: apiErr.message,
      });
      throw apiErr;
    }

    const data = (await response.json()) as { messages?: { id?: string }[] };
    const wamid = data.messages?.[0]?.id?.trim();
    if (!wamid) {
      console.error("[META][SEND][MISSING_MESSAGE_ID]", {
        phoneNumberId: maskPhoneNumberId(this.phoneNumberId),
        httpStatus: response.status,
        durationMs: Date.now() - started,
      });
      const missingErr = MetaSendError.missingMessageId();
      recordMetaSendOutcome({
        durationMs: Date.now() - started,
        httpStatus: response.status,
        error: missingErr.message,
      });
      throw missingErr;
    }

    recordMetaSendOutcome({
      durationMs: Date.now() - started,
      httpStatus: response.status,
      wamid,
    });

    console.info("[META][SEND][SUCCESS]", {
      phoneNumberId: maskPhoneNumberId(this.phoneNumberId),
      httpStatus: response.status,
      hasWamid: true,
      durationMs: Date.now() - started,
    });
    return wamid;
  }

  async sendMessage(params: SendMessageParams): Promise<string> {
    const toTrimmed = params.to.trim();
    const toDigits =
      toTrimmed.includes("@") ? toTrimmed.replace(/^\+/, "") : formatMetaWhatsAppRecipient(toTrimmed);
    if (!toTrimmed.includes("@") && !toDigits) {
      throw MetaSendError.configuration(`invalid WhatsApp recipient (E.164 required): ${toTrimmed.slice(0, 24)}`);
    }

    const payload: Record<string, unknown> = {
      messaging_product: "whatsapp",
      to: toDigits ?? toTrimmed,
    };

    const replyId = params.replyToProviderMsgId?.trim();
    if (replyId && isMetaQuotedProviderMessageId(replyId)) {
      payload.context = { message_id: replyId };
    }

    if (params.type === "TEXT") {
      payload.type = "text";
      payload.text = { body: params.body };
    } else if (params.type === "TEMPLATE" && params.templateName) {
      payload.type = "template";
      const tpl: Record<string, unknown> = {
        name: params.templateName,
        language: { code: params.templateLanguage ?? "en" },
      };
      if (params.templateComponents?.length) {
        tpl.components = params.templateComponents;
      } else {
        const comps = params.templateBodyParameters?.filter((x) => x.length > 0);
        if (comps && comps.length > 0) {
          const names = params.templateBodyParameterNames;
          tpl.components = [
            {
              type: "body",
              parameters: comps.map((text, i) => {
                const param: Record<string, unknown> = {
                  type: "text",
                  text: text.length > 1024 ? text.slice(0, 1024) : text,
                };
                const name = names?.[i]?.trim();
                if (name && !/^\d+$/.test(name)) {
                  param.parameter_name = name;
                }
                return param;
              }),
            },
          ];
        }
      }
      payload.template = tpl;
    } else if (params.type === "IMAGE" && params.mediaUrl) {
      payload.type = "image";
      payload.image = {
        link: params.mediaUrl,
        ...(params.body?.trim() ? { caption: params.body.trim().slice(0, 1024) } : {}),
      };
    } else if (params.type === "DOCUMENT" && params.mediaUrl) {
      payload.type = "document";
      payload.document = {
        link: params.mediaUrl,
        ...(params.body?.trim() ? { caption: params.body.trim().slice(0, 1024) } : {}),
      };
    } else if (params.type === "AUDIO" && params.mediaUrl) {
      payload.type = "audio";
      payload.audio = { link: params.mediaUrl };
    } else if (params.type === "VIDEO" && params.mediaUrl) {
      payload.type = "video";
      payload.video = {
        link: params.mediaUrl,
        ...(params.body?.trim() ? { caption: params.body.trim().slice(0, 1024) } : {}),
      };
    } else if (params.type === "INTERACTIVE" && params.interactiveButtons?.length) {
      payload.type = "interactive";
      payload.interactive = {
        type: "button",
        body: { text: (params.body ?? "Escolha uma opção:").trim().slice(0, 1024) },
        action: {
          buttons: params.interactiveButtons.slice(0, 3).map((b) => ({
            type: "reply",
            reply: {
              id: b.id.slice(0, 256),
              title: b.title.trim().slice(0, 20) || "Opção",
            },
          })),
        },
      };
    }

    if (!("type" in payload) || typeof payload.type !== "string") {
      throw new Error(
        `Meta Cloud API: cannot build payload for type ${params.type} (check body, templateName, or mediaUrl)`,
      );
    }

    return await this.postMessages(payload, { messageType: params.type });
  }

  parseWebhook(
    _headers: Record<string, string | undefined>,
    body: unknown,
  ): WebhookParseResult {
    const messages: IncomingMessage[] = [];
    const statusUpdates: StatusUpdate[] = [];
    const reactionUpdates: ReactionUpdate[] = [];

    const payload = body as {
      entry?: {
        changes?: {
          value?: {
            contacts?: {
              wa_id: string;
              profile?: { name?: string };
            }[];
            messages?: {
              from: string;
              id: string;
              type: string;
              text?: { body: string };
              interactive?: {
                type?: string;
                button_reply?: { id: string; title: string };
                list_reply?: { id: string; title: string };
              };
              button?: { text?: string; payload?: string };
              sticker?: { id: string; mime_type?: string };
              reaction?: { message_id: string; emoji?: string };
              context?: { from?: string; id?: string };
              location?: { latitude?: number; longitude?: number; name?: string; address?: string };
              image?: { id: string; mime_type: string; caption?: string };
              document?: { id: string; mime_type: string; filename?: string; caption?: string };
              audio?: { id: string; mime_type: string };
              video?: { id: string; mime_type: string; caption?: string };
              timestamp: string;
            }[];
            statuses?: {
              id: string;
              status: string;
              timestamp: string;
              errors?: {
                code?: number;
                title?: string;
                message?: string;
                error_data?: { details?: string };
              }[];
              pricing?: {
                billable?: boolean;
                pricing_model?: string;
                type?: string;
                category?: string;
              };
            }[];
          };
        }[];
      }[];
    };

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (!value) continue;

        const pushNameByWaId = new Map<string, string>();
        for (const c of value.contacts ?? []) {
          const name = c.profile?.name?.trim();
          if (!name || !c.wa_id) continue;
          pushNameByWaId.set(c.wa_id, name);
          pushNameByWaId.set(`+${c.wa_id}`, name);
        }

        for (const msg of value.messages ?? []) {
          if (msg.type === "reaction" && msg.reaction?.message_id) {
            reactionUpdates.push({
              from: resolveMetaInboundFrom(
                msg.from,
                (value.contacts?.find((c) => c.wa_id === msg.from) ?? value.contacts?.[0])?.wa_id,
              ),
              targetWaMessageId: msg.reaction.message_id,
              emoji: msg.reaction.emoji ?? "",
              timestamp: new Date(parseInt(msg.timestamp, 10) * 1000),
            });
            continue;
          }

          const typeMap: Record<string, string> = {
            text: "TEXT",
            image: "IMAGE",
            document: "DOCUMENT",
            audio: "AUDIO",
            video: "VIDEO",
            interactive: "TEXT",
            button: "TEXT",
            sticker: "IMAGE",
          };

          const metaMediaId =
            msg.image?.id ??
            msg.document?.id ??
            msg.audio?.id ??
            msg.video?.id ??
            msg.sticker?.id ??
            undefined;
          const caption =
            msg.image?.caption ?? msg.document?.caption ?? msg.video?.caption ?? undefined;

          const interactiveBody =
            msg.interactive?.button_reply?.title ??
            msg.interactive?.button_reply?.id ??
            msg.interactive?.list_reply?.title ??
            msg.interactive?.list_reply?.id;

          const buttonBody = msg.button?.text ?? msg.button?.payload;
          const locationBody =
            msg.location?.name ??
            msg.location?.address ??
            (msg.location?.latitude != null && msg.location?.longitude != null
              ? `${msg.location.latitude}, ${msg.location.longitude}`
              : undefined);

          const mappedType = typeMap[msg.type] ?? "TEXT";
          const bodyText =
            msg.text?.body ??
            interactiveBody ??
            buttonBody ??
            locationBody ??
            caption ??
            (msg.type === "sticker" ? "[Sticker]" : undefined) ??
            (mappedType === "TEXT" && !typeMap[msg.type] ? `[${msg.type}]` : undefined);

          const contactRow =
            value.contacts?.find((c) => c.wa_id === msg.from) ?? value.contacts?.[0];
          const fromE164 = resolveMetaInboundFrom(msg.from, contactRow?.wa_id);
          messages.push({
            from: fromE164,
            waMessageId: msg.id,
            type: mappedType,
            quotedProviderMsgId: msg.context?.id ?? undefined,
            body: bodyText,
            mediaType:
              msg.image?.mime_type ??
              msg.document?.mime_type ??
              msg.audio?.mime_type ??
              msg.video?.mime_type ??
              msg.sticker?.mime_type,
            metaMediaId,
            metaFileName: msg.document?.filename,
            timestamp: new Date(parseInt(msg.timestamp, 10) * 1000),
            pushName: pushNameByWaId.get(msg.from) ?? pushNameByWaId.get(fromE164),
          });
        }

        for (const status of value.statuses ?? []) {
          const statusMap: Record<string, StatusUpdate["status"]> = {
            sent: "SENT",
            delivered: "DELIVERED",
            read: "READ",
            failed: "FAILED",
          };

          statusUpdates.push({
            waMessageId: status.id,
            status: statusMap[status.status] ?? "SENT",
            timestamp: new Date(parseInt(status.timestamp, 10) * 1000),
            errorMessage: formatMetaWebhookStatusError(status.errors),
            ...(status.pricing && typeof status.pricing.billable === "boolean"
              ? {
                  metaPricing: {
                    billable: status.pricing.billable,
                    pricingModel: status.pricing.pricing_model ?? null,
                    type: status.pricing.type ?? null,
                    category: status.pricing.category ?? null,
                  },
                }
              : {}),
          });
        }
      }
    }

    return { messages, statusUpdates, reactionUpdates };
  }

  /** Send or remove a reaction on a WhatsApp message (empty emoji removes). */
  async sendReaction(to: string, messageId: string, emoji: string): Promise<string> {
    return await this.postMessages(
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formatMetaWhatsAppRecipient(to) ?? to.replace(/\D/g, ""),
        type: "reaction",
        reaction: {
          message_id: messageId,
          emoji,
        },
      },
      { messageType: "reaction" },
    );
  }

  validateWebhookSignature(
    headers: Record<string, string | undefined>,
    rawBody: string,
    secret: string,
  ): boolean {
    const signature = headers["x-hub-signature-256"];
    if (!signature) return false;

    const expected = `sha256=${crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex")}`;

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;

    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  handleVerification(query: Record<string, string>): string | null {
    const mode = query["hub.mode"];
    const token = query["hub.verify_token"];
    const challenge = query["hub.challenge"];

    if (mode !== "subscribe" || !token || !challenge) {
      return null;
    }
    const expected = this.webhookVerifyToken?.trim();
    if (!expected || token !== expected) {
      return null;
    }
    return challenge;
  }

  async healthCheck(): Promise<boolean> {
    try {
      validateMetaSendConfig(this.phoneNumberId, this.apiKey);
      const url = `${this.baseUrl.replace(/\/+$/, "")}/${this.phoneNumberId.trim()}`;
      const response = await metaGraphFetch(url, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
