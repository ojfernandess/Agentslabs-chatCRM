import {
  useState,
  useEffect,
  useSyncExternalStore,
  useLayoutEffect,
  useRef,
  useMemo,
  useCallback,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useParams, Link, useNavigate, useMatch, useOutletContext, useLocation } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { ChatWallpaperLayer } from "@/components/chat/ChatWallpaperLayer";
import { getAppliedChatWallpaper, subscribeAppliedChatWallpaper } from "@/lib/chatWallpaper";
import { useDarkMode } from "@/hooks/useDarkMode";
import { EmojiPickerPopover } from "@/components/EmojiPickerPopover";
import { insertTextAtSelection } from "@/lib/insertTextAtSelection";
import type { EmojiCategoryId } from "@/lib/emojiPickerData";
import {
  Send,
  ArrowLeft,
  User,
  UserRound,
  AlertTriangle,
  CheckCircle,
  PauseCircle,
  RotateCcw,
  Mic,
  Square,
  Paperclip,
  ImagePlus,
  Lock,
  Check,
  CheckCheck,
  ArrowRightLeft,
  Smile,
  Sparkles,
  LayoutGrid,
  Kanban,
  Clock,
  ChevronRight,
  ChevronDown,
  Tag,
  Wrench,
  Plus,
  Pencil,
  X,
  Trash2,
  Maximize2,
  Minimize2,
  PenLine,
  FileText,
  Star,
  Bot,
  Headset,
  MessageSquare,
  Briefcase,
  Circle,
  Loader2,
  Brain,
  Mail,
  MoreHorizontal,
  PhoneCall,
  ShieldBan,
  ExternalLink,
  Globe,
  Search,
  Reply,
} from "lucide-react";
import { WebchatLinkModal } from "@/components/WebchatLinkModal";
import clsx from "clsx";
import { format, differenceInHours, differenceInMinutes, formatDistanceToNow } from "date-fns";
import { motion, AnimatePresence, backdropVariants, modalVariants } from "@/components/Motion";
import { useI18n } from "@/i18n/I18nProvider";
import { resolveCannedResponseVariables } from "@/lib/cannedResponseVariables";
import {
  buildNewContactNoteEntry,
  parseContactNotes,
  serializeContactNotes,
  type ContactNoteEntry,
} from "@/lib/contactNotes";
import { dispatchRemindersUpdated } from "@/hooks/useActionableReminders";
import { useAutoResizeTextarea } from "@/hooks/useAutoResizeTextarea";
import { useMobileConversationViewport } from "@/hooks/useMobileConversationViewport";
import { useAuth } from "@/hooks/useAuth";
import {
  isOnlineForTransfer,
  displayAvailabilityStatus,
  normalizeAvailabilityStatus,
  type UserAvailability,
} from "@/lib/userAvailability";
import { useDebouncedConversationUpdated } from "@/hooks/useDebouncedConversationUpdated";
import { conversationUpdateHasStructuralChange } from "@/lib/conversationUpdatedStructuralChange";
import { useWorkspaceWebSocketConnected } from "@/lib/workspaceWebSocket";
import {
  subscribeWorkspaceConversations,
  unsubscribeWorkspaceConversations,
} from "@/lib/workspaceSocketSubscribe";
import {
  CONVERSATION_MESSAGE_CREATED_EVENT,
  CONVERSATION_MESSAGE_REACTIONS_UPDATED_EVENT,
  CONVERSATION_MESSAGE_UPDATED_EVENT,
  type ConversationMessageCreatedDetail,
  type ConversationMessageReactionsUpdatedDetail,
  type ConversationMessageUpdatedDetail,
} from "@/lib/conversationMessagePush";
import {
  normalizeConversationMessageReactions,
  type ConversationMessageReaction,
} from "@/lib/conversationMessageReactions";
import { ConversationMessageReactions } from "@/components/conversation/ConversationMessageReactions";
import { ConversationComposerReplyPreview } from "@/components/conversation/ConversationComposerReplyPreview";
import { ConversationMessageReplyQuote } from "@/components/conversation/ConversationMessageReplyQuote";
import {
  buildComposerReplyFromMessage,
  normalizeConversationMessageReply,
  type ConversationMessageReply,
} from "@/lib/conversationMessageReply";
import { useConversationAgentTyping } from "@/hooks/useConversationAgentTyping";
import { BotTypingIndicator } from "@/components/conversation/BotTypingIndicator";
import { MessageFailedDeliveryHint } from "@/components/conversation/MessageFailedDeliveryHint";
import { useOrgAvailabilityRealtime } from "@/hooks/useOrgAvailabilityRealtime";
import { AssigneePickerList, type AssigneePickerRow } from "@/components/AssigneePickerList";
import { localDueToIso, tomorrowLocalYmd, isoToLocalDateParts } from "@/lib/reminderDue";
import {
  formatClosurePlaybookReminderNote,
  resolveLeadTypeClosurePlaybook,
  suggestReminderDueDateIso,
  shouldCreateDealOnConversationClosure,
  type LeadValueRollupKind,
} from "@openconduit/shared";
import {
  DealCategoryFieldsForm,
  type DealCategoryContext,
} from "@/components/crm/DealCategoryFieldsForm";
import { isTenantAdmin } from "@/lib/authRole";
import { readSendShortcutPref } from "@/lib/profilePrefs";
import { formatCurrencyUnits } from "@/lib/currency";
import {
  isPipelineClosureActiveForRollup,
  shouldDisplayClosureValueBadge,
} from "@/lib/closureValueRollup";
import { ComposerTemplatePickerModal } from "@/components/ComposerTemplatePickerModal";
import { TemplateSendModal, type TemplateSendModalMode } from "@/components/TemplateSendModal";
import { TelephonyCallButton } from "@/components/telephony/TelephonyCallButton";
import { WavoipConversationOnCallBadge } from "@/components/wavoip/WavoipConversationOnCallBadge";
import { WavoipForceEndCallButton } from "@/components/wavoip/WavoipForceEndCallButton";
import { NvoipForceEndCallButton } from "@/components/nvoip/NvoipForceEndCallButton";
import { ConversationVoiceCallListBadge } from "@/components/ConversationVoiceCallListBadge";
import type { ActiveVoiceCall } from "@/lib/activeVoiceCall";
import { ConversationListAvatar } from "@/components/ConversationListAvatar";
import { ContactAvatar } from "@/components/ContactAvatar";
import { WhatsAppBrandIcon } from "@/components/WhatsAppBrandIcon";
import {
  ConversationPriorityBadge,
  ConversationPriorityPicker,
} from "@/components/ConversationPriorityBadge";
import type { ConversationPriority } from "@/lib/conversationPriority";
import {
  ChatImageThumbnail,
  DocumentAttachmentCard,
  isLikelyDocumentCaption,
} from "@/components/conversation/MessageAttachmentViews";
import { ChatAudioPlayer } from "@/components/conversation/ChatAudioPlayer";
import { ConversationDismissibleBanner } from "@/components/conversation/ConversationDismissibleBanner";
import { MobileBottomSheet, MobileBottomSheetAction } from "@/components/conversation/MobileBottomSheet";
import { VoicePreviewPanel, VoiceRecordingPanel } from "@/components/conversation/VoiceMessageComposer";
import { AudioTranscriptionBlock } from "@/components/conversation/AudioTranscriptionBlock";
import {
  ImageTranscriptionBlock,
  parseImageTranscriptionBody,
} from "@/components/conversation/ImageTranscriptionBlock";
import { parseAudioTranscriptionBody } from "@/lib/messagePreviewText";
import { ImageLightboxModal } from "@/components/conversation/ImageLightboxModal";
import {
  contactEmailDisplay,
  emailConversationSubject,
  emailMessageContent,
  emailSubjectFromBody,
} from "@/lib/contactEmailDisplay";
import { EmailMessageBody } from "@/components/inboxes/EmailMessageBody";
import {
  EmailRecipientFields,
  emailRecipientsPayload,
  type EmailRecipientFieldsValue,
} from "@/components/inboxes/EmailRecipientFields";
import {
  clearInflightConversation,
  getCachedConversation,
  getInflightConversation,
  invalidateCachedConversation,
  setCachedConversation,
  setCachedConversationMerged,
  setInflightConversation,
} from "@/lib/conversationDetailCache";
import { mergeIncrementalConversationSnapshot } from "@/lib/conversationIncrementalLoad";
import {
  applyPersistedOutboundConfirmations,
  finalizeConversationMessages,
  mergeConversationWithRemote,
  persistedOutboundReplacesOptimistic,
} from "@/lib/mergeConversationMessages";
import {
  createOptimisticOutboundMessage,
  isOptimisticOutboundMessageId,
} from "@/lib/optimisticOutboundMessage";
import { parseInboxEmailFromChannelConfig } from "@/lib/inboxEmailConfig";
import {
  isWebsiteContactPhone,
  formatContactPhoneForDisplay,
  parseWebsiteSiteMeta,
  resolveContactDialPhone,
} from "@/lib/contactWebsiteDisplay";
import {
  timelineChannelLabel,
  timelineEventSummary,
  timelineEventTitle,
  type TimelinePayload,
} from "@/lib/contactTimeline";
import { buildConversationChatFeed, shouldShowChatDaySeparator } from "@/lib/conversationChatFeed";
import { ConversationTransferSystemEvent } from "@/components/conversation/ConversationTransferSystemEvent";
import {
  ConversationMessageSearchPanel,
  type ConversationMessageSearchResult,
} from "@/components/conversation/ConversationMessageSearchPanel";
import { ConversationScrollToLatestButton } from "@/components/conversation/ConversationScrollToLatestButton";
import { MessageTextWithHighlight } from "@/lib/conversationMessageSearchHighlight";

interface Message {
  id: string;
  direction: string;
  type: string;
  body: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  isPrivate?: boolean;
  status: string;
  providerError?: string | null;
  sentAt: string;
  createdAt: string;
  /** Canal de origem quando difere do canal da inbox (ex.: "WEBCHAT"). */
  channel?: string | null;
  actorUser?: { id: string; name: string; displayName: string | null; showAgentNameInChat?: boolean } | null;
  reactions?: ConversationMessageReaction[] | unknown[];
  replyTo?: ConversationMessageReply | unknown;
  replyToExternalMsgId?: string | null;
  replyToMessageId?: string | null;
}

interface LeadTypeRow {
  id: string;
  name: string;
  color: string;
  valueRollup?: LeadValueRollupKind;
  closurePlaybook?: unknown;
}

type CopilotInsights = {
  summary: string;
  intent: string;
  sentiment: "positive" | "neutral" | "negative" | "frustrated";
  suggestedActions: string[];
  conversionOutlook: string;
  alerts: string[];
};

interface ContactTimelineEvent {
  id: string;
  occurredAt: string;
  eventType: string;
  channel: string | null;
  payload: unknown;
  actorUser?: { id: string; name: string; email?: string } | null;
}

interface MessageTemplateRow {
  id: string;
  name: string;
  body: string;
  bodyVariableCount: number;
  providerTemplateId?: string | null;
  metaCategory?: string | null;
  templateLanguage?: string;
}

interface CannedResponseRow {
  id: string;
  shortcut: string;
  content: string;
}

interface OrgTagRow {
  id: string;
  name: string;
  color: string;
}

interface ClosureRecordRow {
  id: string;
  sessionIndex: number;
  resolvedAt: string;
  reopenedAt: string | null;
  isNewAttendance: boolean;
  closureReason: string | null;
  closureValue: number | null;
  csatScore: number | null;
  csatComment: string | null;
  csatRecordedAt: string | null;
  resolvedBy: { id: string; name: string; email?: string } | null;
  reopenedBy: { id: string; name: string; email?: string } | null;
  assignedTo: { id: string; name: string; email?: string } | null;
  team: { id: string; name: string } | null;
  leadType: LeadTypeRow | null;
}

interface ConversationDetail {
  id: string;
  status: string;
  priority?: ConversationPriority | null;
  createdAt: string;
  closureReason: string | null;
  closureValue?: number | null;
  csatScore?: number | null;
  csatComment?: string | null;
  csatRecordedAt?: string | null;
  csatSurveyPending?: boolean;
  leadType: LeadTypeRow | null;
  closureRecords?: ClosureRecordRow[];
  reopenClosureDefaults?: {
    leadTypeId: string | null;
    closureValue: number | null;
    afterWonSale: boolean;
  } | null;
  assignedTo?: { id: string; name: string } | null;
  /** Presente na API — caixa e flag do bot por canal. */
  inbox?: { id: string; name: string; isDefault?: boolean; channelType?: string } | null;
  agentBotTriageActive?: boolean;
  agentBotName?: string | null;
  awaitingHumanHandoff?: boolean;
  activeVoiceCall?: ActiveVoiceCall | null;
  contact: {
    id: string;
    name: string;
    phone: string;
    mobilePhone?: string | null;
    email?: string | null;
    notes?: string | null;
    lifecycleStage?: string | null;
    profilePictureUrl?: string | null;
    hasAvatar?: boolean;
    thumbnail?: string | null;
    assignedTo?: { id: string; name: string } | null;
    createdBy?: { id: string; name: string } | null;
    tags?: { tag: { id: string; name: string; color: string } }[];
    isBlocked?: boolean;
    pipelineStage?: {
      id: string;
      name: string;
      color: string;
      pipeline?: { id: string; name: string };
    } | null;
  };
  team: { id: string; name: string } | null;
  messages?: Message[];
  messagesHasMore?: boolean;
  messagesOlderCursor?: string | null;
  messagesNewerCursor?: string | null;
  messagesPaginationEnabled?: boolean;
  contactTimeline?: ContactTimelineEvent[];
  leadOwnerConflict?: LeadOwnerConflict | null;
}

type LeadOwnerConflict = {
  originalAgent: { id: string; name: string };
  savedAt: string;
  leadType: { id: string; name: string; color: string };
  closureRecordId: string | null;
  closureReason: string | null;
  closureValue: number | null;
};

const MSG_GROUP_MINUTES = 5;
const PRESENCE_RECENT_MINUTES = 15;

function outboundMessageActorKey(message: Message): string | null {
  return message.actorUser?.id ?? null;
}

function outboundMessageActorLabel(message: Message, botName?: string | null): string {
  const fromActor =
    message.actorUser?.displayName?.trim() || message.actorUser?.name?.trim() || "";
  if (fromActor) return fromActor;
  // Outbound sem actorUser = bot/automação — nunca usar o atendente logado na tela.
  return botName?.trim() || "A";
}

function messageGroupedWithPrevious(messages: Message[], index: number): boolean {
  if (index <= 0) return false;
  const prev = messages[index - 1];
  const cur = messages[index];
  if (prev.direction !== cur.direction || !!prev.isPrivate !== !!cur.isPrivate) return false;
  if (
    prev.direction === "OUTBOUND" &&
    outboundMessageActorKey(prev) !== outboundMessageActorKey(cur)
  ) {
    return false;
  }
  return differenceInMinutes(new Date(cur.createdAt), new Date(prev.createdAt)) <= MSG_GROUP_MINUTES;
}

export function ConversationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const emailLayoutMatch = useMatch("/inboxes/:inboxId/email/c/:id");
  const emailInboxId = emailLayoutMatch?.params.inboxId;
  const isEmailLayout = Boolean(emailLayoutMatch);
  const emailOutlet = useOutletContext<import("@/pages/EmailInboxLayout").EmailInboxOutletContext | undefined>();
  const conversationsOutlet =
    useOutletContext<import("@/pages/ConversationsLayout").ConversationsOutletContext | undefined>();
  const isSplitLayout = Boolean(conversationsOutlet?.refreshList);
  const isEmbeddedLayout = isEmailLayout || isSplitLayout;
  const navigate = useNavigate();
  const location = useLocation();
  const { t, dateLocale } = useI18n();
  const { user } = useAuth();
  const tenantAdmin = isTenantAdmin(user?.role, user?.actingOrganizationId);
  const funnelEnabled = user?.organizationFeatures?.crm_kanban ?? true;
  const crmDealsEnabled = user?.organizationFeatures?.crm_deals ?? false;
  const agentBotTyping = useConversationAgentTyping(id);
  const workspaceWsConnected = useWorkspaceWebSocketConnected();
  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [messageSearchQuery, setMessageSearchQuery] = useState("");
  const [floatingToolbarExpanded, setFloatingToolbarExpanded] = useState(true);
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const [leadTypes, setLeadTypes] = useState<LeadTypeRow[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailRecipients, setEmailRecipients] = useState<EmailRecipientFieldsValue>({
    to: [],
    cc: [],
    bcc: [],
  });
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [closureReason, setClosureReason] = useState("");
  const [closureAmount, setClosureAmount] = useState("");
  const [dealCategoryContext, setDealCategoryContext] = useState<DealCategoryContext | null>(null);
  const [dealCategoryData, setDealCategoryData] = useState<Record<string, unknown>>({});
  const [leadTypeId, setLeadTypeId] = useState("");
  const [resolveError, setResolveError] = useState("");
  const [resolveRequireClosureReason, setResolveRequireClosureReason] = useState(true);
  const [resolveRequireLeadType, setResolveRequireLeadType] = useState(true);
  const [resolveOfferReminder, setResolveOfferReminder] = useState(true);
  const [replyToMessageEnabled, setReplyToMessageEnabled] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{
    messageId: string;
    preview: ConversationMessageReply;
  } | null>(null);
  const [createReminderOnResolve, setCreateReminderOnResolve] = useState(false);
  const [reminderNote, setReminderNote] = useState("");
  const [reminderDueDate, setReminderDueDate] = useState("");
  const [reminderDueTime, setReminderDueTime] = useState("09:00");
  const showRemindersFeature = user?.organizationFeatures?.reminders !== false;
  const [flowError, setFlowError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [teamOptions, setTeamOptions] = useState<{ id: string; name: string }[]>([]);
  const [teamPickerId, setTeamPickerId] = useState("");
  const [evolutionRichChat, setEvolutionRichChat] = useState(false);
  const [whatsappProvider, setWhatsappProvider] = useState<string | null>(null);
  const [templateModalTemplate, setTemplateModalTemplate] = useState<MessageTemplateRow | null>(null);
  const [templateModalMode, setTemplateModalMode] = useState<TemplateSendModalMode>("send");
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);
  const [fileDropActive, setFileDropActive] = useState(false);
  const [attachKind, setAttachKind] = useState<"IMAGE" | "DOCUMENT" | null>(null);
  const [imageSentNotice, setImageSentNotice] = useState(false);
  const [privateNote, setPrivateNote] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTeamId, setTransferTeamId] = useState("");
  const [transferAssigneeId, setTransferAssigneeId] = useState("");
  const [leadOwnerDecisionBusy, setLeadOwnerDecisionBusy] = useState(false);
  const [transferMembers, setTransferMembers] = useState<AssigneePickerRow[]>([]);
  const [orgAgentOptions, setOrgAgentOptions] = useState<AssigneePickerRow[]>([]);
  const [crmMobileOpen, setCrmMobileOpen] = useState(false);
  const [crmDesktopOpen, setCrmDesktopOpen] = useState(false);
  const [copilotMobileOpen, setCopilotMobileOpen] = useState(false);
  const [copilotDesktopOpen, setCopilotDesktopOpen] = useState(false);
  const [pilotFlags, setPilotFlags] = useState<{
    assistantAiEnabled: boolean;
    aiPilotAccessEnabled: boolean;
    openAiConfigured?: boolean;
  } | null>(null);
  const [copilotBusy, setCopilotBusy] = useState(false);
  const [copilotError, setCopilotError] = useState("");
  const [copilotInsights, setCopilotInsights] = useState<CopilotInsights | null>(null);
  const [cannedMenuOpen, setCannedMenuOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [webchatModalOpen, setWebchatModalOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [mobileComposerMoreOpen, setMobileComposerMoreOpen] = useState(false);
  const [mobileMessageTypeOpen, setMobileMessageTypeOpen] = useState(false);
  const [isMobileLayout, setIsMobileLayout] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches,
  );
  const [messageTemplates, setMessageTemplates] = useState<MessageTemplateRow[]>([]);
  const [cannedResponses, setCannedResponses] = useState<CannedResponseRow[]>([]);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [suggestReplyBusy, setSuggestReplyBusy] = useState(false);
  const [voicePreview, setVoicePreview] = useState<{ blob: Blob; ext: string } | null>(null);
  const voicePreviewUrl = useMemo(
    () => (voicePreview ? URL.createObjectURL(voicePreview.blob) : null),
    [voicePreview],
  );
  const [orgTags, setOrgTags] = useState<OrgTagRow[]>([]);
  const [intelligentTagging, setIntelligentTagging] = useState<{
    enabled: boolean;
    trigger: "manual" | "on_resolve" | "during_conversation";
    openAiConfigured: boolean;
  }>({ enabled: false, trigger: "manual", openAiConfigured: false });
  const [intelligentTagBusy, setIntelligentTagBusy] = useState(false);
  const [intelligentTagFeedback, setIntelligentTagFeedback] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [tagAddSelectId, setTagAddSelectId] = useState("");
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [tagModalPhase, setTagModalPhase] = useState<"list" | "form">("list");
  const [tagModalFormEditingId, setTagModalFormEditingId] = useState<string | null>(null);
  const [tagModalFormFromList, setTagModalFormFromList] = useState(false);
  const [tagFormName, setTagFormName] = useState("");
  const [tagFormColor, setTagFormColor] = useState("#6366f1");
  const [tagFormError, setTagFormError] = useState("");
  const [newContactNoteDraft, setNewContactNoteDraft] = useState("");
  const [contactNotesBusy, setContactNotesBusy] = useState(false);
  const [contactNotesError, setContactNotesError] = useState("");
  const [editingContactNoteIndex, setEditingContactNoteIndex] = useState<number | null>(null);
  const [editingContactNoteDraft, setEditingContactNoteDraft] = useState("");
  const [priorityBusy, setPriorityBusy] = useState(false);
  const [contactBlockBusy, setContactBlockBusy] = useState(false);
  const [priorityError, setPriorityError] = useState("");
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileDropDepthRef = useRef(0);
  const resolveNextIdRef = useRef<string | null>(null);
  /** Evita repor lead/valor a cada poll da conversa enquanto o modal está aberto. */
  const resolveFormInitializedRef = useRef(false);
  /** Só fecha o modal se mousedown e click forem no backdrop (não ao seleccionar texto). */
  const resolveBackdropMouseDownRef = useRef(false);

  const openResolveModal = useCallback((nextId: string | null) => {
    resolveNextIdRef.current = nextId;
    setResolveError("");
    setCreateReminderOnResolve(false);
    setReminderNote("");
    setReminderDueDate(tomorrowLocalYmd());
    setReminderDueTime("09:00");
    resolveFormInitializedRef.current = false;
    setResolveOpen(true);
  }, []);

  useEffect(() => {
    if (isEmailLayout) {
      setCrmDesktopOpen(false);
      setCrmMobileOpen(false);
    }
  }, [isEmailLayout]);

  useEffect(() => {
    if (!imageSentNotice) return;
    const timer = window.setTimeout(() => setImageSentNotice(false), 4000);
    return () => window.clearTimeout(timer);
  }, [imageSentNotice]);

  const preserveScrollAndToggleCrm = useCallback((toggle: () => void) => {
    const main = document.querySelector("main");
    const mainScroll = main instanceof HTMLElement ? main.scrollTop : 0;
    const pageScrollY = window.scrollY;
    toggle();
    requestAnimationFrame(() => {
      if (main instanceof HTMLElement) main.scrollTop = mainScroll;
      window.scrollTo(0, pageScrollY);
      document.documentElement.scrollTop = pageScrollY;
      document.body.scrollTop = pageScrollY;
      if (crmAsideScrollRef.current) crmAsideScrollRef.current.scrollTop = 0;
    });
  }, []);

  const toggleEmailCrmPanel = useCallback(() => {
    preserveScrollAndToggleCrm(() => {
      if (typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches) {
        setCrmDesktopOpen((open) => !open);
      } else {
        setCrmMobileOpen((open) => !open);
      }
    });
  }, [preserveScrollAndToggleCrm]);

  const toggleCrmDesktopPanel = useCallback(() => {
    preserveScrollAndToggleCrm(() => setCrmDesktopOpen((open) => !open));
  }, [preserveScrollAndToggleCrm]);

  useEffect(() => {
    if (!crmDesktopOpen) return;
    const id = requestAnimationFrame(() => {
      if (crmAsideScrollRef.current) crmAsideScrollRef.current.scrollTop = 0;
    });
    return () => cancelAnimationFrame(id);
  }, [crmDesktopOpen]);

  useEffect(() => {
    if (!resolveOpen || !crmDealsEnabled) {
      if (!resolveOpen) setDealCategoryContext(null);
      return;
    }
    let cancelled = false;
    void api
      .get<{ data: DealCategoryContext }>("/crm/deal-category-context")
      .then((res) => {
        if (!cancelled) setDealCategoryContext(res.data);
      })
      .catch(() => {
        if (!cancelled) setDealCategoryContext(null);
      });
    return () => {
      cancelled = true;
    };
  }, [resolveOpen, crmDealsEnabled]);

  useEffect(() => {
    if (!resolveOpen) {
      resolveFormInitializedRef.current = false;
      setDealCategoryData({});
      return;
    }
    if (!conversation || resolveFormInitializedRef.current) return;
    resolveFormInitializedRef.current = true;

    const d = conversation.reopenClosureDefaults;
    if (d?.afterWonSale) {
      setClosureAmount("");
      setLeadTypeId("");
      setClosureReason("");
      return;
    }
    setLeadTypeId(d?.leadTypeId ?? "");
    if (d?.closureValue != null && d.closureValue > 0) {
      setClosureAmount(String(d.closureValue));
    } else {
      setClosureAmount("");
    }
    if (!d) {
      setClosureReason("");
    }
  }, [resolveOpen, conversation]);

  const selectedLeadType = useMemo(
    () => leadTypes.find((lt) => lt.id === leadTypeId) ?? null,
    [leadTypes, leadTypeId],
  );

  const activePlaybook = useMemo(() => {
    if (!selectedLeadType) return null;
    const rollup = (selectedLeadType.valueRollup ?? "PIPELINE") as LeadValueRollupKind;
    return resolveLeadTypeClosurePlaybook(selectedLeadType.closurePlaybook, rollup);
  }, [selectedLeadType]);

  const willCreateDealOnResolve = useMemo(() => {
    if (!activePlaybook || !selectedLeadType) return false;
    const rawAmount = closureAmount.trim();
    let closureValue: number | null = null;
    if (rawAmount !== "") {
      const n = parseFloat(rawAmount.replace(",", "."));
      if (Number.isFinite(n) && n >= 0) closureValue = n;
    }
    return shouldCreateDealOnConversationClosure({
      closureValue,
      valueRollup: (selectedLeadType.valueRollup ?? "PIPELINE") as LeadValueRollupKind,
      playbook: activePlaybook,
    });
  }, [activePlaybook, selectedLeadType, closureAmount]);

  useEffect(() => {
    if (!resolveOpen || !leadTypeId || !activePlaybook) return;
    if (showRemindersFeature && resolveOfferReminder) {
      setCreateReminderOnResolve(activePlaybook.suggestReminder !== false);
    }
    const dueIso = suggestReminderDueDateIso(activePlaybook.reminderDueDays);
    const parts = isoToLocalDateParts(dueIso);
    setReminderDueDate(parts.date);
    setReminderDueTime(parts.time);
    setReminderNote((prev) => {
      if (prev.trim()) return prev;
      return formatClosurePlaybookReminderNote(
        activePlaybook.reminderNoteTemplate,
        closureReason,
      );
    });
  }, [leadTypeId, resolveOpen, activePlaybook, showRemindersFeature, resolveOfferReminder]);

  const emojiWrapRef = useRef<HTMLDivElement>(null);
  const emojiPickerPanelRef = useRef<HTMLDivElement>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const resizeComposerTextarea = useAutoResizeTextarea(
    composerTextareaRef,
    newMessage,
    composerExpanded,
    isMobileLayout,
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = () => setIsMobileLayout(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useMobileConversationViewport(isMobileLayout && !isEmbeddedLayout);
  const templateWrapRef = useRef<HTMLDivElement>(null);
  const cannedWrapRef = useRef<HTMLDivElement>(null);
  const cannedPanelRef = useRef<HTMLDivElement>(null);

  const messagesViewportRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatWallpaper = useSyncExternalStore(subscribeAppliedChatWallpaper, getAppliedChatWallpaper, () => ({
    enabled: false,
    opacity: 8,
    pattern: "standard" as const,
  }));
  const chatWallpaperDark = useDarkMode();
  const crmAsideScrollRef = useRef<HTMLDivElement>(null);
  /** Só faz auto-scroll ao fundo se o utilizador já estava junto ao fundo (evita saltar ao fazer poll / ler histórico). */
  const stickToBottomRef = useRef(true);
  const scrollStateRafRef = useRef<number | null>(null);
  const hasPrependedOlderRef = useRef(false);
  const loadingOlderRef = useRef(false);
  const messagesRef = useRef<Message[]>([]);
  const messagesOwnerConversationIdRef = useRef<string | null>(null);
  const messagesHasMoreRef = useRef(false);
  const messagesOlderCursorRef = useRef<string | null>(null);
  const messagesNewerCursorRef = useRef<string | null>(null);
  const seenMessageIds = useRef(new Set<string>());
  const activeConversationIdRef = useRef(id);
  const conversationLoadEpochRef = useRef(0);
  const workspaceWsConnectedRef = useRef(workspaceWsConnected);
  const pendingOutboundOptimisticRef = useRef<string | null>(null);
  /** Keeps React list key stable when optimistic outbound id is replaced by persisted id. */
  const outboundMessageRowKeyRef = useRef(new Map<string, string>());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    workspaceWsConnectedRef.current = workspaceWsConnected;
  }, [workspaceWsConnected]);

  useEffect(() => {
    activeConversationIdRef.current = id;
    conversationLoadEpochRef.current += 1;
    pendingOutboundOptimisticRef.current = null;
    outboundMessageRowKeyRef.current.clear();
    if (id) clearInflightConversation(id);
    messagesRef.current = [];
    messagesOwnerConversationIdRef.current = null;
    messagesHasMoreRef.current = false;
    messagesOlderCursorRef.current = null;
    messagesNewerCursorRef.current = null;
    hasPrependedOlderRef.current = false;
    loadingOlderRef.current = false;
    setLoadingOlderMessages(false);
    setMessageSearchOpen(false);
    setHighlightedMessageId(null);
    setMessageSearchQuery("");
    setFloatingToolbarExpanded(true);
    setShowScrollToLatest(false);
    setFlowError("");
  }, [id]);

  useEffect(() => {
    if (messageSearchOpen) {
      setFloatingToolbarExpanded(false);
    } else {
      setFloatingToolbarExpanded(true);
    }
  }, [messageSearchOpen]);

  useEffect(() => {
    messagesRef.current = conversation?.messages ?? [];
    messagesOwnerConversationIdRef.current = conversation?.id ?? null;
    messagesHasMoreRef.current = Boolean(conversation?.messagesHasMore);
    messagesOlderCursorRef.current = conversation?.messagesOlderCursor ?? null;
    messagesNewerCursorRef.current = conversation?.messagesNewerCursor ?? null;
  }, [
    conversation?.id,
    conversation?.messages,
    conversation?.messagesHasMore,
    conversation?.messagesOlderCursor,
    conversation?.messagesNewerCursor,
  ]);

  useEffect(() => {
    // No workspace de e-mail o utilizador lê de cima para baixo — não forçar o fundo.
    stickToBottomRef.current = !isEmailLayout;
    if (isEmailLayout) {
      const el = messagesViewportRef.current;
      if (el) el.scrollTop = 0;
    }
    setEmailSubject("");
    setEmailRecipients({ to: [], cc: [], bcc: [] });
  }, [id, isEmailLayout]);

  useEffect(() => {
    const email = conversation?.contact.email?.trim().toLowerCase();
    if (!email) return;
    setEmailRecipients((prev) => {
      if (prev.to.length > 0) return prev;
      return { ...prev, to: [email] };
    });
  }, [conversation?.id, conversation?.contact.email]);

  useEffect(() => {
    let cancelled = false;
    if (!user) return;
    void api
      .get<{ assistantAiEnabled: boolean; aiPilotAccessEnabled: boolean; openAiConfigured?: boolean }>(
        "/settings/pilot",
      )
      .then((res) => {
        if (!cancelled) setPilotFlags(res);
      })
      .catch(() => {
        if (!cancelled) setPilotFlags({ assistantAiEnabled: true, aiPilotAccessEnabled: false });
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    const on = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { assistantAiEnabled: boolean; aiPilotAccessEnabled: boolean; openAiConfigured?: boolean }
        | undefined;
      if (!detail) return;
      setPilotFlags(detail);
    };
    window.addEventListener("openconduit:pilot-flags-updated", on as EventListener);
    return () => window.removeEventListener("openconduit:pilot-flags-updated", on as EventListener);
  }, []);

  const assistantAiEnabled = pilotFlags?.assistantAiEnabled ?? true;
  const aiPilotAccessEnabled = pilotFlags?.aiPilotAccessEnabled ?? false;
  const copilotEnabled = assistantAiEnabled && aiPilotAccessEnabled;

  useEffect(() => {
    if (copilotEnabled) return;
    setCopilotDesktopOpen(false);
    setCopilotMobileOpen(false);
    setCopilotBusy(false);
    setCopilotError("");
    setCopilotInsights(null);
  }, [copilotEnabled]);

  const toggleCopilotPanel = () => {
    if (!copilotEnabled) return;
    if (window.matchMedia && window.matchMedia("(min-width: 1280px)").matches) {
      setCopilotDesktopOpen((o) => !o);
      return;
    }
    setCopilotMobileOpen(true);
  };

  const loadCopilotInsights = useCallback(
    async (mode: "summary" | "evaluate") => {
      if (!id || !copilotEnabled) return;
      setCopilotBusy(true);
      setCopilotError("");
      try {
        const res = await api.post<{ insights: CopilotInsights }>(`/conversations/${id}/insights`, {});
        setCopilotInsights(res.insights);
        if (mode === "summary") return;
      } catch (e) {
        if (e instanceof ApiError && (e as unknown as { code?: string }).code === "ai_disabled") {
          setPilotFlags((prev) => (prev ? { ...prev, assistantAiEnabled: false } : { assistantAiEnabled: false, aiPilotAccessEnabled: false }));
          setCopilotError(t("aiInsightsPage.aiDisabled"));
        } else {
          setCopilotError(e instanceof ApiError ? e.message : t("aiInsightsPage.analyzeError"));
        }
        setCopilotInsights(null);
      } finally {
        setCopilotBusy(false);
      }
    },
    [id, copilotEnabled, t],
  );

  useEffect(() => {
    if (!id) return;
    try {
      localStorage.setItem("openconduit_conversation_last_opened_id", id);
    } catch {
    }
  }, [id]);

  const nextConversationId = useCallback(
    (direction: "next" | "prev") => {
      if (!id) return null;
      try {
        const raw = localStorage.getItem("openconduit_conversation_list_ids");
        if (!raw) return null;
        const list = JSON.parse(raw) as unknown;
        if (!Array.isArray(list)) return null;
        const ids = list.filter((x): x is string => typeof x === "string");
        const idx = ids.indexOf(id);
        if (idx < 0) return null;
        const nextIdx = direction === "next" ? idx + 1 : idx - 1;
        return ids[nextIdx] ?? null;
      } catch {
        return null;
      }
    },
    [id],
  );

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!id) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select" || !!el?.isContentEditable;
      const inMessagesViewport = !!el && !!messagesViewportRef.current?.contains(el);
      const sel = window.getSelection();
      const selAnchorEl =
        sel?.anchorNode?.nodeType === Node.TEXT_NODE
          ? sel.anchorNode.parentElement
          : (sel?.anchorNode as Element | null);
      const selectionInMessages =
        !!selAnchorEl && !!messagesViewportRef.current?.contains(selAnchorEl);

      const k = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;

      if (e.altKey && k === "l") {
        e.preventDefault();
        setPrivateNote(false);
        return;
      }
      if (e.altKey && k === "p") {
        e.preventDefault();
        setPrivateNote(true);
        return;
      }

      if (e.altKey && k === "a") {
        if (typing || inMessagesViewport || selectionInMessages) return;
        e.preventDefault();
        fileInputRef.current?.click();
        return;
      }
      if (mod && k === "a") {
        if (typing || inMessagesViewport || selectionInMessages) return;
        e.preventDefault();
        fileInputRef.current?.click();
        return;
      }

      if (e.altKey && k === "e") {
        e.preventDefault();
        openResolveModal(null);
        return;
      }
      if (mod && k === "e") {
        e.preventDefault();
        openResolveModal(nextConversationId("next"));
        return;
      }

      if (mod && k === "f") {
        if (typing) return;
        e.preventDefault();
        setMessageSearchOpen((open) => !open);
        return;
      }

      if (e.altKey && k === "j") {
        const nextId = nextConversationId("next");
        if (!nextId) return;
        e.preventDefault();
        navigate(`/conversations/${nextId}${location.search}`);
        return;
      }
      if (e.altKey && k === "k") {
        const prevId = nextConversationId("prev");
        if (!prevId) return;
        e.preventDefault();
        navigate(`/conversations/${prevId}${location.search}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, navigate, nextConversationId, openResolveModal, location.search]);

  const syncMessagesScrollState = useCallback(() => {
    const el = messagesViewportRef.current;
    if (!el || isEmailLayout) return;
    const threshold = 96;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
    stickToBottomRef.current = atBottom;
    setShowScrollToLatest((prev) => {
      const next = !atBottom;
      return prev === next ? prev : next;
    });
  }, [isEmailLayout]);

  const loadOlderMessages = useCallback(async () => {
    if (!id || loadingOlderRef.current) return;
    const msgs = messagesRef.current;
    if (!msgs.length || !messagesHasMoreRef.current) return;

    const olderCursor = messagesOlderCursorRef.current;
    if (!olderCursor) return;

    loadingOlderRef.current = true;
    setLoadingOlderMessages(true);
    const viewport = messagesViewportRef.current;
    const prevScrollHeight = viewport?.scrollHeight ?? 0;

    try {
      const data = await api.get<{
        messages: Message[];
        messagesHasMore: boolean;
        nextCursor: string | null;
      }>(
        `/conversations/${id}/messages?cursor=${encodeURIComponent(olderCursor)}&direction=older`,
      );
      if (id !== activeConversationIdRef.current) return;
      hasPrependedOlderRef.current = true;
      for (const m of data.messages) seenMessageIds.current.add(m.id);
      setConversation((prev) => {
        if (!prev) return prev;
        const merged: ConversationDetail = {
          ...prev,
          messages: [...data.messages, ...(prev.messages ?? [])],
          messagesHasMore: data.messagesHasMore,
          messagesOlderCursor: data.nextCursor,
        };
        setCachedConversation(id, merged);
        return merged;
      });
      requestAnimationFrame(() => {
        if (viewport) viewport.scrollTop = viewport.scrollHeight - prevScrollHeight;
        syncMessagesScrollState();
      });
    } catch {
      /* ignore */
    } finally {
      loadingOlderRef.current = false;
      if (id === activeConversationIdRef.current) setLoadingOlderMessages(false);
    }
  }, [id, syncMessagesScrollState]);

  const onMessagesViewportScroll = useCallback(() => {
    if (scrollStateRafRef.current != null) return;
    scrollStateRafRef.current = window.requestAnimationFrame(() => {
      scrollStateRafRef.current = null;
      syncMessagesScrollState();
      const el = messagesViewportRef.current;
      if (
        el &&
        !isEmailLayout &&
        el.scrollTop < 80 &&
        messagesHasMoreRef.current &&
        !loadingOlderRef.current
      ) {
        void loadOlderMessages();
      }
    });
  }, [isEmailLayout, loadOlderMessages, syncMessagesScrollState]);

  const scrollToLatestMessages = useCallback(() => {
    stickToBottomRef.current = true;
    const viewport = messagesViewportRef.current;
    if (viewport) {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
      viewport.addEventListener("scrollend", () => syncMessagesScrollState(), { once: true });
      window.setTimeout(() => syncMessagesScrollState(), 450);
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    window.setTimeout(() => syncMessagesScrollState(), 450);
  }, [syncMessagesScrollState]);

  const scrollToMessage = useCallback((messageId: string, highlight = false) => {
    stickToBottomRef.current = false;
    setShowScrollToLatest(true);
    if (highlight) setHighlightedMessageId(messageId);
    const el = document.getElementById(`conversation-message-${messageId}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => syncMessagesScrollState(), 450);
    if (highlight) {
      window.setTimeout(() => setHighlightedMessageId(null), 1800);
    }
  }, [syncMessagesScrollState]);

  useEffect(() => {
    seenMessageIds.current.clear();
    setReplyingTo(null);
  }, [id]);

  useEffect(() => {
    return () => {
      if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    };
  }, [voicePreviewUrl]);

  useEffect(() => {
    if (!recording) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const loadConversation = useCallback(async (opts?: { silent?: boolean }) => {
    if (!id) return;
    const requestId = id;
    const epoch = ++conversationLoadEpochRef.current;
    try {
      const messagesBelongToRequest =
        messagesOwnerConversationIdRef.current === requestId && messagesRef.current.length > 0;
      const useIncrementalSilent =
        Boolean(opts?.silent) &&
        (hasPrependedOlderRef.current ||
          (workspaceWsConnectedRef.current && messagesBelongToRequest));

      if (useIncrementalSilent) {
        const prevMessages = messagesBelongToRequest ? messagesRef.current : [];
        const newerCursor = messagesBelongToRequest ? messagesNewerCursorRef.current : null;
        const [meta, tail] = await Promise.all([
          api.get<ConversationDetail>(`/conversations/${requestId}?messages=0`),
          newerCursor
            ? api
                .get<{ messages: Message[]; newestCursor: string | null }>(
                  `/conversations/${requestId}/messages?cursor=${encodeURIComponent(newerCursor)}&direction=newer`,
                )
                .catch(() => ({ messages: [] as Message[], newestCursor: newerCursor }))
            : Promise.resolve({ messages: [] as Message[], newestCursor: null as string | null }),
        ]);
        if (epoch !== conversationLoadEpochRef.current) return;
        if (requestId !== activeConversationIdRef.current) return;
        setConversation((prev) => {
          const merged = mergeIncrementalConversationSnapshot({
            meta,
            prev: prev && prev.id === meta.id ? prev : null,
            prevMessages,
            tailMessages: tail.messages,
            newestCursor: tail.newestCursor,
          }) as ConversationDetail;
          for (const m of merged.messages ?? []) {
            seenMessageIds.current.add(m.id);
          }
          setCachedConversationMerged(requestId, merged, prev && prev.id === meta.id ? prev : null);
          messagesRef.current = merged.messages ?? [];
          messagesOwnerConversationIdRef.current = requestId;
          return merged;
        });
        setTeamPickerId(meta.team?.id ?? "");
        return;
      }

      if (!opts?.silent) hasPrependedOlderRef.current = false;

      let pending = getInflightConversation<ConversationDetail>(requestId);
      if (!pending) {
        pending = api.get<ConversationDetail>(`/conversations/${requestId}`);
        setInflightConversation(requestId, pending);
      }
      const data = await pending;
      if (epoch !== conversationLoadEpochRef.current) return;
      if (requestId !== activeConversationIdRef.current) return;
      setConversation((prev) => {
        const merged = mergeConversationWithRemote(prev && prev.id === data.id ? prev : null, data);
        for (const m of merged.messages ?? []) {
          seenMessageIds.current.add(m.id);
        }
        setCachedConversationMerged(requestId, merged, prev && prev.id === data.id ? prev : null);
        return merged;
      });
      setTeamPickerId(data.team?.id ?? "");
    } catch {
      if (!opts?.silent && requestId === activeConversationIdRef.current) setConversation(null);
    } finally {
      if (!opts?.silent && requestId === activeConversationIdRef.current) setLoading(false);
    }
  }, [id]);

  const jumpToConversationMessage = useCallback(
    async (messageId: string, aroundToken: string, highlight = false) => {
      if (!id) return;

      if (highlight) setHighlightedMessageId(messageId);

      const existing = messagesRef.current.some((m) => m.id === messageId);
      if (existing) {
        scrollToMessage(messageId, highlight);
        return;
      }

      const useAround = Boolean(conversation?.messagesPaginationEnabled);
      if (useAround) {
        try {
          const data = await api.get<{
            messages: Message[];
            messagesHasMore: boolean;
            messagesOlderCursor: string | null;
            messagesNewerCursor: string | null;
            focusMessageId: string;
          }>(`/conversations/${id}/messages?around=${encodeURIComponent(aroundToken)}`);
          if (id !== activeConversationIdRef.current) return;
          hasPrependedOlderRef.current = true;
          for (const m of data.messages) seenMessageIds.current.add(m.id);
          setConversation((prev) => {
            if (!prev) return prev;
            const merged: ConversationDetail = {
              ...prev,
              messages: data.messages,
              messagesHasMore: data.messagesHasMore,
              messagesOlderCursor: data.messagesOlderCursor,
              messagesNewerCursor: data.messagesNewerCursor,
            };
            setCachedConversation(id, merged);
            return merged;
          });
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => scrollToMessage(messageId, highlight));
          });
          return;
        } catch {
          /* fall through to full reload */
        }
      }

      await loadConversation();
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => scrollToMessage(messageId, highlight));
      });
    },
    [conversation?.messagesPaginationEnabled, id, loadConversation, scrollToMessage],
  );

  const jumpToSearchResult = useCallback(
    async (result: ConversationMessageSearchResult, _index: number, _total: number, query: string) => {
      setMessageSearchQuery(query);
      await jumpToConversationMessage(result.message.id, result.cursor);
    },
    [jumpToConversationMessage],
  );

  const loadConversationMeta = useCallback(async () => {
    if (!id) return;
    const requestId = id;
    try {
      const meta = await api.get<ConversationDetail>(`/conversations/${requestId}?messages=0`);
      if (requestId !== activeConversationIdRef.current) return;
      setConversation((prev) => {
        const cached =
          prev?.id === requestId ? prev : getCachedConversation<ConversationDetail>(requestId);
        const preservedMessages = prev?.messages ?? cached?.messages;
        if (!prev) {
          if (!preservedMessages?.length) return meta;
          const merged: ConversationDetail = {
            ...meta,
            messages: preservedMessages,
            messagesHasMore: cached?.messagesHasMore ?? meta.messagesHasMore,
            messagesOlderCursor: cached?.messagesOlderCursor ?? meta.messagesOlderCursor,
            messagesNewerCursor: cached?.messagesNewerCursor ?? meta.messagesNewerCursor,
            messagesPaginationEnabled:
              cached?.messagesPaginationEnabled ?? meta.messagesPaginationEnabled,
          };
          setCachedConversation(requestId, merged);
          return merged;
        }
        const merged: ConversationDetail = {
          ...meta,
          messages: prev.messages,
          messagesHasMore: prev.messagesHasMore,
          messagesOlderCursor: prev.messagesOlderCursor,
          messagesNewerCursor: prev.messagesNewerCursor,
          messagesPaginationEnabled: prev.messagesPaginationEnabled ?? meta.messagesPaginationEnabled,
        };
        setCachedConversationMerged(requestId, merged, prev);
        return merged;
      });
      setTeamPickerId(meta.team?.id ?? "");
    } catch {
      /* ignore */
    }
  }, [id]);

  const refreshConversationAfterSuccessfulSend = useCallback(async (opts?: { skipMessageReload?: boolean }) => {
    try {
      if (opts?.skipMessageReload && workspaceWsConnected) {
        void conversationsOutlet?.refreshList?.();
        void emailOutlet?.refreshThreads?.();
        return;
      }
      if (opts?.skipMessageReload || workspaceWsConnected) {
        await loadConversationMeta();
      } else {
        await loadConversation({ silent: true });
      }
      void emailOutlet?.refreshThreads?.();
      void conversationsOutlet?.refreshList?.();
    } catch {
      /* realtime/WS costuma actualizar; evita falso erro após envio bem-sucedido */
    }
  }, [
    workspaceWsConnected,
    loadConversation,
    loadConversationMeta,
    emailOutlet,
    conversationsOutlet,
  ]);

  const appendOptimisticOutboundMessage = useCallback((message: Message, conversationId: string) => {
    if (!conversationId) return;
    pendingOutboundOptimisticRef.current = message.id;

    const apply = (base: ConversationDetail): ConversationDetail => ({
      ...base,
      messages: [...(base.messages ?? []), message],
    });

    setConversation((prev) => {
      if (!prev || prev.id !== conversationId) {
        const cached = getCachedConversation<ConversationDetail>(conversationId);
        if (cached?.id === conversationId) {
          const merged = apply(cached);
          setCachedConversationMerged(conversationId, merged, cached);
        }
        return prev;
      }
      const merged = apply(prev);
      setCachedConversationMerged(conversationId, merged, prev);
      messagesRef.current = merged.messages ?? [];
      messagesOwnerConversationIdRef.current = conversationId;
      return merged;
    });
    if (conversationId === activeConversationIdRef.current && !isEmailLayout) {
      stickToBottomRef.current = true;
    }
  }, [isEmailLayout]);

  const clearOptimisticOutboundMessage = useCallback((optimisticId: string, conversationId: string) => {
    if (!conversationId) return;
    if (pendingOutboundOptimisticRef.current === optimisticId) {
      pendingOutboundOptimisticRef.current = null;
    }

    const apply = (base: ConversationDetail): ConversationDetail | null => {
      const messages = (base.messages ?? []).filter((m) => m.id !== optimisticId);
      if (messages.length === (base.messages ?? []).length) return null;
      return { ...base, messages };
    };

    setConversation((prev) => {
      if (!prev || prev.id !== conversationId) {
        const cached = getCachedConversation<ConversationDetail>(conversationId);
        if (cached?.id === conversationId) {
          const merged = apply(cached);
          if (merged) setCachedConversation(conversationId, merged);
        }
        return prev;
      }
      const merged = apply(prev);
      if (!merged) return prev;
      setCachedConversation(conversationId, merged);
      return merged;
    });
  }, []);

  const reconcileOptimisticOutboundMessage = useCallback(
    (optimisticId: string, persisted: Message, conversationId: string) => {
      if (!conversationId) return;
      if (pendingOutboundOptimisticRef.current === optimisticId) {
        pendingOutboundOptimisticRef.current = null;
      }
      seenMessageIds.current.add(persisted.id);
      outboundMessageRowKeyRef.current.set(persisted.id, optimisticId);

      const apply = (base: ConversationDetail): ConversationDetail => {
        const messages = base.messages ?? [];
        if (messages.some((m) => m.id === persisted.id)) {
          return {
            ...base,
            messages: finalizeConversationMessages(messages.filter((m) => m.id !== optimisticId)),
          };
        }
        const optimisticIndex = messages.findIndex((m) => m.id === optimisticId);
        if (optimisticIndex >= 0) {
          const next = [...messages];
          next[optimisticIndex] = persisted;
          return { ...base, messages: finalizeConversationMessages(next) };
        }
        return {
          ...base,
          messages: finalizeConversationMessages([...messages, persisted]),
        };
      };

      setConversation((prev) => {
        if (!prev || prev.id !== conversationId) {
          const cached = getCachedConversation<ConversationDetail>(conversationId);
          if (cached?.id === conversationId) {
            const merged = apply(cached);
            setCachedConversationMerged(conversationId, merged, cached);
          }
          return prev;
        }
        const merged = apply(prev);
        setCachedConversationMerged(conversationId, merged, prev);
        messagesRef.current = merged.messages ?? [];
        messagesOwnerConversationIdRef.current = conversationId;
        return merged;
      });
    },
    [],
  );

  const appendPushedMessage = useCallback((message: Message, newerCursor?: string | null) => {
    if (!id) return;
    let applied = false;
    setConversation((prev) => {
      const base =
        prev?.id === id ? prev : getCachedConversation<ConversationDetail>(id);
      if (!base || base.id !== id) return prev;
      let existing = base.messages ?? [];
      if (seenMessageIds.current.has(message.id) && existing.some((m) => m.id === message.id)) {
        applied = true;
        return prev?.id === id ? prev : base;
      }
      if (message.direction === "OUTBOUND") {
        const matchedOptimistic = existing.find(
          (row) =>
            isOptimisticOutboundMessageId(row.id) &&
            persistedOutboundReplacesOptimistic(row, message),
        );
        if (matchedOptimistic) {
          outboundMessageRowKeyRef.current.set(message.id, matchedOptimistic.id);
          if (pendingOutboundOptimisticRef.current === matchedOptimistic.id) {
            pendingOutboundOptimisticRef.current = null;
          }
        }
        existing = applyPersistedOutboundConfirmations(existing, [message]);
      }
      if (existing.some((m) => m.id === message.id)) {
        applied = true;
        seenMessageIds.current.add(message.id);
        const merged = { ...base, messages: existing };
        if (prev?.id === id) {
          messagesRef.current = merged.messages ?? [];
          messagesOwnerConversationIdRef.current = id;
          return merged;
        }
        setCachedConversationMerged(id, merged, base);
        return merged;
      }
      applied = true;
      seenMessageIds.current.add(message.id);
      const merged: ConversationDetail = {
        ...base,
        messages: finalizeConversationMessages([...existing, message]),
        ...(newerCursor ? { messagesNewerCursor: newerCursor } : {}),
      };
      setCachedConversationMerged(id, merged, base);
      messagesRef.current = merged.messages ?? [];
      messagesOwnerConversationIdRef.current = id;
      return merged;
    });
    if (!applied) {
      void loadConversation({ silent: true });
      return;
    }
    window.requestAnimationFrame(() => syncMessagesScrollState());
  }, [id, loadConversation, syncMessagesScrollState]);

  const patchPushedMessageDelivery = useCallback(
    (
      messageId: string,
      patch: {
        status: string;
        providerError?: string | null;
        body?: string;
        mediaUrl?: string;
        mediaType?: string;
      },
    ) => {
      if (!id) return;
      setConversation((prev) => {
        if (!prev || prev.id !== id || !prev.messages?.length) return prev;
        let changed = false;
        const messages = prev.messages!.map((m) => {
          if (m.id !== messageId) return m;
          const nextProviderError =
            patch.providerError !== undefined ? patch.providerError : m.providerError;
          const nextBody = patch.body !== undefined ? patch.body : m.body;
          const nextMediaUrl = patch.mediaUrl !== undefined ? patch.mediaUrl : m.mediaUrl;
          const nextMediaType = patch.mediaType !== undefined ? patch.mediaType : m.mediaType;
          if (
            m.status === patch.status &&
            (m.providerError ?? null) === (nextProviderError ?? null) &&
            (m.body ?? null) === (nextBody ?? null) &&
            (m.mediaUrl ?? null) === (nextMediaUrl ?? null) &&
            (m.mediaType ?? null) === (nextMediaType ?? null)
          ) {
            return m;
          }
          changed = true;
          return {
            ...m,
            status: patch.status,
            providerError: nextProviderError,
            body: nextBody,
            mediaUrl: nextMediaUrl,
            mediaType: nextMediaType,
          };
        });
        if (!changed) return prev;
        const merged: ConversationDetail = { ...prev, messages };
        setCachedConversation(id, merged);
        return merged;
      });
    },
    [id],
  );

  const patchPushedMessageReactions = useCallback(
    (messageId: string, reactions: ConversationMessageReaction[]) => {
      if (!id) return;
      setConversation((prev) => {
        if (!prev || prev.id !== id || !prev.messages?.length) return prev;
        let changed = false;
        const messages = prev.messages!.map((m) => {
          if (m.id !== messageId) return m;
          changed = true;
          return { ...m, reactions };
        });
        if (!changed) return prev;
        const merged: ConversationDetail = { ...prev, messages };
        setCachedConversation(id, merged);
        return merged;
      });
    },
    [id],
  );

  const jumpToReplyMessage = useCallback(
    async (messageId: string) => {
      await jumpToConversationMessage(messageId, messageId, true);
    },
    [jumpToConversationMessage],
  );

  const toggleMessageReaction = useCallback(
    async (messageId: string, emoji: string) => {
      if (!id) return;
      try {
        const res = await api.post<{ reactions: ConversationMessageReaction[] }>(
          `/conversations/${id}/messages/${messageId}/reactions`,
          { emoji },
        );
        patchPushedMessageReactions(messageId, res.reactions);
      } catch {
        window.alert(t("conversationDetail.reactionFailed"));
      }
    },
    [id, patchPushedMessageReactions, t],
  );

  const startReplyToMessage = useCallback(
    (msg: Message) => {
      const inboxType = conversation?.inbox?.channelType;
      const canReply =
        replyToMessageEnabled &&
        inboxType === "WHATSAPP" &&
        (whatsappProvider === "meta" || whatsappProvider === "360dialog");
      if (!canReply || msg.isPrivate) return;
      setReplyingTo({
        messageId: msg.id,
        preview: buildComposerReplyFromMessage(
          msg,
          conversation?.contact.name?.trim() || "Cliente",
        ),
      });
      window.requestAnimationFrame(() => composerTextareaRef.current?.focus());
    },
    [conversation?.contact.name, conversation?.inbox?.channelType, replyToMessageEnabled, whatsappProvider],
  );

  useEffect(() => {
    setNewContactNoteDraft("");
    setContactNotesError("");
    setContactNotesBusy(false);
  }, [conversation?.contact.id]);

  useEffect(() => {
    async function loadChannel() {
      try {
        const inboxId = conversation?.inbox?.id;
        const path = inboxId
          ? `/settings/channel?inboxId=${encodeURIComponent(inboxId)}`
          : "/settings/channel";
        const ch = await api.get<{
          evolutionRichChat: boolean;
          whatsappProvider?: string | null;
        }>(path);
        setEvolutionRichChat(ch.evolutionRichChat);
        setWhatsappProvider(ch.whatsappProvider ?? null);
      } catch {
        setEvolutionRichChat(false);
        setWhatsappProvider(null);
      }
    }
    void loadChannel();
  }, [conversation?.inbox?.id]);

  useEffect(() => {
    void (async () => {
      try {
        const [rows, wf] = await Promise.all([
          api.get<LeadTypeRow[]>("/lead-types"),
          api.get<{
            resolveRequireClosureReason: boolean;
            resolveRequireLeadType: boolean;
            resolveOfferReminder: boolean;
            replyToMessageEnabled?: boolean;
          }>("/settings/conversation-workflow"),
        ]);
        setLeadTypes(rows);
        setResolveRequireClosureReason(wf.resolveRequireClosureReason ?? true);
        setResolveRequireLeadType(wf.resolveRequireLeadType ?? true);
        setResolveOfferReminder(wf.resolveOfferReminder ?? true);
        setReplyToMessageEnabled(wf.replyToMessageEnabled ?? false);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  useEffect(() => {
    async function loadTeams() {
      try {
        const res = await api.get<{ data: { id: string; name: string }[] }>("/teams?operationalOnly=1");
        setTeamOptions(Array.isArray(res.data) ? res.data.map((x) => ({ id: x.id, name: x.name })) : []);
      } catch {
        setTeamOptions([]);
      }
    }
    void loadTeams();
  }, []);

  const mapAssignableAgent = useCallback(
    (u: {
      id: string;
      name: string;
      avatarUrl?: string | null;
      availabilityStatus?: UserAvailability;
      effectiveAvailabilityStatus?: UserAvailability;
      presenceConnected?: boolean;
      openConversationCount?: number;
      availabilityUpdatedAt?: string | null;
    }): AssigneePickerRow => ({
      id: u.id,
      name: u.name,
      avatarUrl: u.avatarUrl ?? null,
      availabilityStatus: normalizeAvailabilityStatus(u.availabilityStatus),
      effectiveAvailabilityStatus: u.effectiveAvailabilityStatus
        ? normalizeAvailabilityStatus(u.effectiveAvailabilityStatus)
        : undefined,
      presenceConnected: u.presenceConnected,
      openConversationCount: u.openConversationCount ?? 0,
      availabilityUpdatedAt: u.availabilityUpdatedAt ?? null,
    }),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    void api
      .get<
        {
          id: string;
          name: string;
          avatarUrl?: string | null;
          availabilityStatus?: UserAvailability;
          openConversationCount?: number;
          availabilityUpdatedAt?: string | null;
        }[]
      >("/users/assignable")
      .then((rows) => {
        if (cancelled) return;
        setOrgAgentOptions((Array.isArray(rows) ? rows : []).map(mapAssignableAgent));
      })
      .catch(() => {
        if (!cancelled) setOrgAgentOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mapAssignableAgent, user?.organizationId, user?.actingOrganizationId]);

  const loadTransferAssignees = useCallback(async () => {
    const conversationHasTeam = Boolean(conversation?.team?.id);
    const excludeId = conversation?.assignedTo?.id ?? "";

    if (!conversationHasTeam) {
      const rows = await api.get<
        {
          id: string;
          name: string;
          avatarUrl?: string | null;
          availabilityStatus?: UserAvailability;
          openConversationCount?: number;
          availabilityUpdatedAt?: string | null;
        }[]
      >("/users/assignable");
      return (Array.isArray(rows) ? rows : [])
        .filter((u) => u.id !== excludeId)
        .map(mapAssignableAgent);
    }

    const teamId = transferTeamId || conversation?.team?.id;
    if (!teamId) return [];

    const team = await api.get<{
      members: {
        userId: string;
        user: {
          id: string;
          name: string;
          email: string;
          avatarUrl?: string | null;
          availabilityStatus?: UserAvailability;
          openConversationCount?: number;
          availabilityUpdatedAt?: string | null;
        };
      }[];
    }>(`/teams/${teamId}`);
    return team.members.map((m) => mapAssignableAgent(m.user));
  }, [conversation?.assignedTo?.id, conversation?.team?.id, transferTeamId, mapAssignableAgent]);

  useEffect(() => {
    void (async () => {
      try {
        const [rows, cfg] = await Promise.all([
          api.get<OrgTagRow[]>("/tags"),
          api.get<{
            enabled: boolean;
            trigger: "manual" | "on_resolve" | "during_conversation";
            openAiConfigured: boolean;
          }>("/intelligent-tagging/config"),
        ]);
        setOrgTags(rows);
        setIntelligentTagging({
          enabled: cfg.enabled,
          trigger: cfg.trigger,
          openAiConfigured: cfg.openAiConfigured,
        });
      } catch {
        setOrgTags([]);
        setIntelligentTagging({ enabled: false, trigger: "manual", openAiConfigured: false });
      }
    })();
  }, []);

  useEffect(() => {
    setTagAddSelectId("");
  }, [conversation?.contact.id]);

  useEffect(() => {
    let cancelled = false;
    const inboxId = conversation?.inbox?.id;
    void (async () => {
      try {
        const q = inboxId ? `?inboxId=${encodeURIComponent(inboxId)}` : "";
        const rows = await api.get<MessageTemplateRow[]>(`/templates${q}`);
        if (!cancelled) {
          let list = (Array.isArray(rows) ? rows : []).map((r) => ({
            ...r,
            bodyVariableCount: typeof r.bodyVariableCount === "number" ? r.bodyVariableCount : 0,
          }));
          if (whatsappProvider === "evolution" || whatsappProvider === "evolution_go") {
            list = list.filter((r) => !r.providerTemplateId?.trim());
          } else if (whatsappProvider === "meta" || whatsappProvider === "360dialog") {
            list = list.filter((r) => Boolean(r.metaCategory?.trim() || r.providerTemplateId?.trim()));
          }
          setMessageTemplates(list);
        }
      } catch {
        if (!cancelled) setMessageTemplates([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversation?.inbox?.id, whatsappProvider]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rows = await api.get<CannedResponseRow[]>("/canned-responses");
        if (!cancelled) setCannedResponses(Array.isArray(rows) ? rows : []);
      } catch {
        if (!cancelled) setCannedResponses([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const applyCannedResponse = useCallback(
    (row: CannedResponseRow) => {
      setNewMessage(resolveCannedResponseVariables(row.content, user));
      setCannedMenuOpen(false);
      setTemplatePickerOpen(false);
      setEmojiOpen(false);
    },
    [user],
  );

  const onComposerChange = useCallback(
    (value: string) => {
      const match = value.match(/\/([a-zA-Z0-9_-]+)\s$/);
      if (match) {
        const key = match[1].toLowerCase();
        const found = cannedResponses.find((c) => c.shortcut === key);
        if (found) {
          setNewMessage(value.replace(/\/[a-zA-Z0-9_-]+\s$/, resolveCannedResponseVariables(found.content, user)));
          return;
        }
      }
      setNewMessage(value);
    },
    [cannedResponses, user],
  );

  const cannedSlashFilter = useMemo(() => {
    const m = newMessage.match(/\/([a-zA-Z0-9_-]*)$/);
    if (!m) return null;
    const q = m[1].toLowerCase();
    return cannedResponses.filter((c) => c.shortcut.startsWith(q));
  }, [newMessage, cannedResponses]);

  const cannedPickerList = cannedSlashFilter ?? (cannedMenuOpen ? cannedResponses : null);
  const showCannedPicker = Boolean(cannedPickerList && cannedPickerList.length > 0);

  useEffect(() => {
    if (!emojiOpen && !cannedMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const node = e.target as Node;
      if (
        emojiOpen &&
        emojiWrapRef.current &&
        !emojiWrapRef.current.contains(node) &&
        !emojiPickerPanelRef.current?.contains(node)
      ) {
        setEmojiOpen(false);
      }
      if (
        cannedMenuOpen &&
        !(cannedWrapRef.current?.contains(node) || cannedPanelRef.current?.contains(node))
      ) {
        setCannedMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [emojiOpen, cannedMenuOpen]);

  useEffect(() => {
    if (!transferOpen) return;
    let cancelled = false;
    void loadTransferAssignees()
      .then((rows) => {
        if (!cancelled) setTransferMembers(rows);
      })
      .catch(() => {
        if (!cancelled) setTransferMembers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [transferOpen, loadTransferAssignees]);

  useOrgAvailabilityRealtime(setTransferMembers);
  useOrgAvailabilityRealtime(setOrgAgentOptions);

  useEffect(() => {
    if (!transferAssigneeId || transferMembers.length === 0) return;
    const selected = transferMembers.find((m) => m.id === transferAssigneeId);
    if (!selected || !isOnlineForTransfer(displayAvailabilityStatus(selected))) {
      setTransferAssigneeId("");
    }
  }, [transferMembers, transferAssigneeId]);

  useLayoutEffect(() => {
    if (!id) return;
    const cached = getCachedConversation<ConversationDetail>(id);
    if (cached) {
      setConversation(cached);
      setLoading(false);
    } else {
      setConversation(null);
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const cached = getCachedConversation<ConversationDetail>(id);
    if (cached) {
      void loadConversation({ silent: true });
      return;
    }
    if (!isEmbeddedLayout) setLoading(true);
    void loadConversation({ silent: isEmbeddedLayout });
  }, [id, isEmbeddedLayout, loadConversation]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void api
      .post(`/conversations/${id}/read`)
      .then(() => {
        if (cancelled) return;
        window.dispatchEvent(new CustomEvent("openconduit:team-transfer-badges-refresh"));
        window.dispatchEvent(
          new CustomEvent("openconduit:conversation-read", { detail: { conversationId: id } }),
        );
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!id || workspaceWsConnected) return;
    const interval = setInterval(() => void loadConversation({ silent: true }), 2500);
    return () => clearInterval(interval);
  }, [id, loadConversation, workspaceWsConnected]);

  const prevWorkspaceWsConnectedRef = useRef(false);
  useEffect(() => {
    if (!id) return;
    if (workspaceWsConnected && !prevWorkspaceWsConnectedRef.current) {
      void loadConversation({ silent: true });
    }
    prevWorkspaceWsConnectedRef.current = workspaceWsConnected;
  }, [id, workspaceWsConnected, loadConversation]);

  useDebouncedConversationUpdated((detail) => {
    if (!conversationUpdateHasStructuralChange(detail)) return;
    if (workspaceWsConnected) {
      void loadConversationMeta();
    } else {
      void loadConversation({ silent: true });
    }
  }, { conversationId: id });

  useEffect(() => {
    if (!id) return;
    subscribeWorkspaceConversations([id]);
    return () => {
      unsubscribeWorkspaceConversations([id]);
    };
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const onMessageCreated = (e: Event) => {
      const detail = (e as CustomEvent<ConversationMessageCreatedDetail>).detail;
      if (detail?.conversationId !== id || !detail.message) return;
      appendPushedMessage(detail.message as Message, detail.message.cursor);
    };
    const onMessageUpdated = (e: Event) => {
      const detail = (e as CustomEvent<ConversationMessageUpdatedDetail>).detail;
      if (detail?.conversationId !== id || !detail.message?.id) return;
      patchPushedMessageDelivery(detail.message.id, {
        status: detail.message.status,
        ...(detail.message.providerError !== undefined
          ? { providerError: detail.message.providerError }
          : {}),
        ...(typeof detail.message.body === "string" ? { body: detail.message.body } : {}),
        ...(typeof detail.message.mediaUrl === "string" ? { mediaUrl: detail.message.mediaUrl } : {}),
        ...(typeof detail.message.mediaType === "string" ? { mediaType: detail.message.mediaType } : {}),
      });
    };
    const onMessageReactionsUpdated = (e: Event) => {
      const detail = (e as CustomEvent<ConversationMessageReactionsUpdatedDetail>).detail;
      if (detail?.conversationId !== id || !detail.message?.id) return;
      patchPushedMessageReactions(detail.message.id, detail.message.reactions);
    };
    window.addEventListener(CONVERSATION_MESSAGE_CREATED_EVENT, onMessageCreated);
    window.addEventListener(CONVERSATION_MESSAGE_UPDATED_EVENT, onMessageUpdated);
    window.addEventListener(CONVERSATION_MESSAGE_REACTIONS_UPDATED_EVENT, onMessageReactionsUpdated);
    return () => {
      window.removeEventListener(CONVERSATION_MESSAGE_CREATED_EVENT, onMessageCreated);
      window.removeEventListener(CONVERSATION_MESSAGE_UPDATED_EVENT, onMessageUpdated);
      window.removeEventListener(CONVERSATION_MESSAGE_REACTIONS_UPDATED_EVENT, onMessageReactionsUpdated);
    };
  }, [id, appendPushedMessage, patchPushedMessageDelivery, patchPushedMessageReactions]);

  useEffect(() => {
    if (!id) return;
    const onTransferred = (e: Event) => {
      const detail = (e as CustomEvent<{ conversationId?: string }>).detail;
      if (detail?.conversationId !== id) return;
      invalidateCachedConversation(id);
      void loadConversation({ silent: true });
    };
    window.addEventListener("openconduit:conversation-transferred", onTransferred);
    return () => window.removeEventListener("openconduit:conversation-transferred", onTransferred);
  }, [id, loadConversation]);

  useEffect(() => {
    const onCallLogged = (e: Event) => {
      const detail = (e as CustomEvent<{ conversationId?: string }>).detail;
      if (detail?.conversationId === id) void loadConversation();
    };
    window.addEventListener("openconduit:wavoip-call-logged", onCallLogged);
    return () => window.removeEventListener("openconduit:wavoip-call-logged", onCallLogged);
  }, [id, loadConversation]);

  useEffect(() => {
    if (isEmailLayout) return;
    if (!stickToBottomRef.current) {
      window.requestAnimationFrame(() => syncMessagesScrollState());
      return;
    }
    const scrollToTail = () => {
      const viewport = messagesViewportRef.current;
      if (viewport) {
        viewport.scrollTop = viewport.scrollHeight;
      } else {
        messagesEndRef.current?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
      }
    };
    scrollToTail();
    // Layout de mídia/transcrição pode crescer após o primeiro paint no split view.
    window.requestAnimationFrame(() => {
      scrollToTail();
      syncMessagesScrollState();
    });
  }, [conversation?.messages, isEmailLayout, syncMessagesScrollState]);

  useEffect(() => {
    if (isEmailLayout) return;
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() => syncMessagesScrollState());
    observer.observe(viewport);
    for (const child of viewport.children) {
      if (child instanceof HTMLElement) observer.observe(child);
    }
    syncMessagesScrollState();
    return () => observer.disconnect();
  }, [id, isEmailLayout, syncMessagesScrollState, conversation?.messages?.length]);

  const lastInbound = conversation?.messages?.filter((m) => m.direction === "INBOUND").at(-1);

  const fmtMoney = (n: number) => formatCurrencyUnits(n);

  /** Corpo enviado ao cliente: variáveis de resposta pronta + assinatura do perfil em mensagens públicas. */
  const outboundBodyWithSignature = (text: string, isPrivate: boolean): string => {
    const resolved = resolveCannedResponseVariables(text, user);
    const trimmed = resolved.trim();
    if (isPrivate) return trimmed;
    const sig = user?.messageSignature?.trim();
    if (!sig) return trimmed;
    return trimmed ? `${trimmed}\n\n${sig}` : sig;
  };

  /** Meta / 360dialog / Twilio seguem janela de sessão de 24h; Evolution API não. */
  const applies24hSessionPolicy =
    whatsappProvider === "meta" ||
    whatsappProvider === "360dialog" ||
    whatsappProvider === "twilio" ||
    whatsappProvider == null;

  const isOutsideWindow =
    !isEmailLayout &&
    conversation?.inbox?.channelType !== "EMAIL" &&
    applies24hSessionPolicy &&
    (lastInbound ? differenceInHours(new Date(), new Date(lastInbound.createdAt)) > 24 : true);

  const contactIsBlocked = Boolean(conversation?.contact.isBlocked);

  const composerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return;
    const pref = readSendShortcutPref();
    const canSend =
      !!newMessage.trim() &&
      !!conversation &&
      !(isOutsideWindow && !privateNote) &&
      !(contactIsBlocked && !privateNote) &&
      !recording &&
      !voicePreview &&
      !sending &&
      !attachBusy;
    if (pref === "mod_enter") {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (canSend) e.currentTarget.form?.requestSubmit();
      }
      return;
    }
    if (!e.shiftKey) {
      e.preventDefault();
      if (canSend) e.currentTarget.form?.requestSubmit();
    }
  };

  const isWaba = whatsappProvider === "meta" || whatsappProvider === "360dialog";

  const handleComposerTemplateSelect = useCallback(
    (tp: MessageTemplateRow) => {
      setTemplatePickerOpen(false);
      setCannedMenuOpen(false);
      setEmojiOpen(false);
      const isEvolutionProvider = whatsappProvider === "evolution" || whatsappProvider === "evolution_go";
      const mustSendAsTemplate =
        (isWaba && (isOutsideWindow || contactIsBlocked) && !privateNote) ||
        (isEvolutionProvider && !privateNote);
      const templatePayload: MessageTemplateRow = {
        id: tp.id,
        name: tp.name,
        body: tp.body,
        bodyVariableCount: tp.bodyVariableCount ?? 0,
        metaCategory: tp.metaCategory,
      };

      setTemplateModalMode(mustSendAsTemplate ? "send" : "insert");
      setTemplateModalTemplate(templatePayload);
    },
    [contactIsBlocked, isOutsideWindow, isWaba, privateNote, whatsappProvider],
  );

  useEffect(() => {
    return () => {
      const mr = mediaRecorderRef.current;
      if (mr?.state === "recording") {
        mr.stop();
      }
      mr?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function pickRecorderMimeTypes(): string[] {
    const ua = navigator.userAgent.toLowerCase();
    const appleLike =
      /iphone|ipad|ipod/.test(ua) ||
      ua.includes("mac os") ||
      (navigator.platform?.toLowerCase().includes("mac") ?? false);
    const base = appleLike
      ? ["audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg"]
      : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const x of base) {
      if (!seen.has(x)) {
        seen.add(x);
        out.push(x);
      }
    }
    return out;
  }

  function createVoiceMediaRecorder(stream: MediaStream): MediaRecorder {
    if (typeof MediaRecorder === "undefined") {
      throw new Error("MediaRecorder unsupported");
    }
    for (const mime of pickRecorderMimeTypes()) {
      if (!MediaRecorder.isTypeSupported(mime)) continue;
      try {
        return new MediaRecorder(stream, { mimeType: mime });
      } catch {
        /* next */
      }
    }
    return new MediaRecorder(stream);
  }

  function canUseVoiceRecording(): boolean {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return false;
    const host = window.location.hostname.toLowerCase();
    if (!window.isSecureContext && host !== "localhost" && host !== "127.0.0.1") return false;
    return true;
  }

  async function sendVoiceFromPreview() {
    if (!conversation || !voicePreview) return;
    if (isOutsideWindow && !privateNote) return;
    if (contactIsBlocked && !privateNote) return;
    setVoiceBusy(true);
    setFlowError("");
    const { blob, ext } = voicePreview;
    try {
      const { mediaUrl, mimeType } = await api.uploadMessageAudio(blob, `voice.${ext}`);
      const voiceBody = outboundBodyWithSignature("", privateNote);
      await api.post("/messages", {
        contactId: conversation.contact.id,
        conversationId: conversation.id,
        type: "AUDIO",
        mediaUrl,
        mediaType: mimeType,
        ...(voiceBody ? { body: voiceBody } : {}),
        isPrivate: privateNote || undefined,
      });
      setVoicePreview(null);
      if (!isEmailLayout) stickToBottomRef.current = true;
      try {
        await refreshConversationAfterSuccessfulSend();
      } catch {
        /* ignore refresh errors after successful send */
      }
    } catch {
      setFlowError(t("conversationDetail.voiceSendFailed"));
    } finally {
      setVoiceBusy(false);
    }
  }

  async function handleVoiceToggle() {
    if (!conversation || voiceBusy) return;
    if (isOutsideWindow && !privateNote) return;
    if (contactIsBlocked && !privateNote) return;

    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }

    if (!canUseVoiceRecording()) {
      setFlowError(t("conversationDetail.voiceNeedsHttps"));
      return;
    }

    if (voicePreview) {
      setVoicePreview(null);
    }

    const contactId = conversation.contact.id;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = createVoiceMediaRecorder(stream);
      mediaChunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) mediaChunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        mediaRecorderRef.current = null;
        setRecording(false);
        const blobType = mr.mimeType || "audio/webm";
        const ext = blobType.includes("mp4") || blobType.includes("aac") ? "m4a" : "webm";
        const blob = new Blob(mediaChunksRef.current, { type: blobType });
        mediaChunksRef.current = [];
        if (blob.size < 1) return;
        setVoicePreview({ blob, ext });
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setFlowError(t("conversationDetail.voicePermissionDenied"));
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setFlowError(t("conversationDetail.voiceNoMic"));
      } else {
        setFlowError(t("conversationDetail.voiceNotSupported"));
      }
    }
  }

  const sendAttachment = async (file: File) => {
    if (!conversation) return;
    const kind: "IMAGE" | "DOCUMENT" = file.type.startsWith("image/") ? "IMAGE" : "DOCUMENT";
    setAttachKind(kind);
    setAttachBusy(true);
    setFlowError("");
    setImageSentNotice(false);
    const caption = outboundBodyWithSignature(newMessage, privateNote);
    const savedCaption = newMessage.trim() ? newMessage : "";
    if (savedCaption) setNewMessage("");
    try {
      const { mediaUrl, mimeType } = await api.uploadMessageMedia(file);
      const emailExtra =
        !privateNote && (conversation.inbox?.channelType === "EMAIL" || isEmailLayout)
          ? {
              ...(emailSubject.trim() ? { emailSubject: emailSubject.trim() } : {}),
              ...emailRecipientsPayload(emailRecipients),
            }
          : {};
      await api.post("/messages", {
        contactId: conversation.contact.id,
        conversationId: conversation.id,
        type: kind,
        mediaUrl,
        mediaType: mimeType,
        ...(caption ? { body: caption } : {}),
        isPrivate: privateNote || undefined,
        ...(replyingTo && !privateNote ? { replyToMessageId: replyingTo.messageId } : {}),
        ...emailExtra,
      });
      if (replyingTo) setReplyingTo(null);
      if (kind === "IMAGE") setImageSentNotice(true);
      if (!isEmailLayout) stickToBottomRef.current = true;
      try {
        await refreshConversationAfterSuccessfulSend();
      } catch {
        /* ignore refresh errors after successful send */
      }
    } catch {
      if (savedCaption) setNewMessage(savedCaption);
      setFlowError(
        conversation.inbox?.channelType === "EMAIL" || isEmailLayout
          ? t("conversationDetail.emailSendFailed")
          : t("conversationDetail.attachFailed"),
      );
    } finally {
      setAttachBusy(false);
      setAttachKind(null);
    }
  };

  const onImageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void sendAttachment(file);
  };

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void sendAttachment(file);
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || !conversation) return;
    if (contactIsBlocked && !privateNote) return;

    const conversationId = conversation.id;
    const bodyToSend = outboundBodyWithSignature(newMessage, privateNote);
    const savedMessage = newMessage;
    setNewMessage("");
    setSending(true);
    setFlowError("");
    const optimisticMessage = createOptimisticOutboundMessage({
      body: bodyToSend,
      type: "TEXT",
      isPrivate: privateNote || undefined,
      actorUser: user
        ? {
            id: user.id,
            name: user.name,
            displayName: user.displayName ?? null,
            showAgentNameInChat: user.showAgentNameInChat,
          }
        : null,
    });
    appendOptimisticOutboundMessage(optimisticMessage as Message, conversationId);
    try {
      const emailExtra =
        !privateNote && (conversation.inbox?.channelType === "EMAIL" || isEmailLayout)
          ? {
              ...(emailSubject.trim() ? { emailSubject: emailSubject.trim() } : {}),
              ...emailRecipientsPayload(emailRecipients),
            }
          : {};
      const created = await api.post<Message>("/messages", {
        contactId: conversation.contact.id,
        conversationId,
        type: "TEXT",
        body: bodyToSend,
        isPrivate: privateNote || undefined,
        ...(replyingTo && !privateNote ? { replyToMessageId: replyingTo.messageId } : {}),
        ...emailExtra,
      });
      if (replyingTo) setReplyingTo(null);
      reconcileOptimisticOutboundMessage(optimisticMessage.id, created, conversationId);
      setSending(false);
      if (conversationId === activeConversationIdRef.current && !isEmailLayout) {
        stickToBottomRef.current = true;
      }
      // Refresh após envio bem-sucedido: falha aqui não deve parecer falha de envio.
      if (conversationId === activeConversationIdRef.current) {
        await refreshConversationAfterSuccessfulSend({ skipMessageReload: true });
      }
    } catch (err) {
      clearOptimisticOutboundMessage(optimisticMessage.id, conversationId);
      setNewMessage(savedMessage);
      setFlowError(
        err instanceof ApiError
          ? err.message
          : conversation.inbox?.channelType === "EMAIL" || isEmailLayout
            ? t("conversationDetail.emailSendFailed")
            : t("conversationDetail.sendFailed"),
      );
    } finally {
      setSending(false);
    }
  };

  const handleAiSuggestReply = useCallback(async () => {
    if (!copilotEnabled) return;
    if (!id || privateNote || !conversation) return;
    setSuggestReplyBusy(true);
    setFlowError("");
    try {
      const draft = newMessage.trim();
      const { suggestion } = await api.post<{ suggestion: string }>(`/conversations/${id}/suggest-reply`, {
        currentDraft: draft || undefined,
      });
      const s = suggestion.trim();
      if (!s) {
        setFlowError(t("conversationDetail.generateReplyError"));
        return;
      }
      setNewMessage((prev) => (prev.trim() ? `${prev.trim()}\n\n` : "") + s);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("conversationDetail.generateReplyError");
      setFlowError(msg);
    } finally {
      setSuggestReplyBusy(false);
    }
  }, [copilotEnabled, id, privateNote, conversation, newMessage, t]);

  const applyStatus = async (
    status: "OPEN" | "PENDING" | "RESOLVED",
    extra?: {
      closureReason?: string | null;
      leadTypeId?: string | null;
      closureValue?: number | null;
      dealCategoryData?: Record<string, unknown>;
      assignedToId?: string | null;
      resolveReminder?: { note: string; dueAt: string };
    },
  ) => {
    if (!conversation || !id) return;
    setActionLoading(true);
    setResolveError("");
    setFlowError("");
    try {
      const body: Record<string, unknown> = { status };
      if (extra && "closureReason" in extra && extra.closureReason !== undefined) {
        body.closureReason = extra.closureReason;
      }
      if (extra && "leadTypeId" in extra && extra.leadTypeId !== undefined) {
        body.leadTypeId = extra.leadTypeId;
      }
      if (extra && "closureValue" in extra) {
        body.closureValue = extra.closureValue;
      }
      if (extra?.dealCategoryData && Object.keys(extra.dealCategoryData).length > 0) {
        body.dealCategoryData = extra.dealCategoryData;
      }
      if (extra && "assignedToId" in extra) {
        body.assignedToId = extra.assignedToId;
      }
      if (extra?.resolveReminder) {
        body.resolveReminder = extra.resolveReminder;
      }
      const data = await api.put<ConversationDetail>(`/conversations/${id}`, body);
      setConversation((prev) =>
        prev && prev.id === data.id ? mergeConversationWithRemote(prev, data) : data,
      );
      setResolveOpen(false);
      setClosureReason("");
      setClosureAmount("");
      setLeadTypeId("");
      setCreateReminderOnResolve(false);
      setReminderNote("");
      setReminderDueDate("");
      setReminderDueTime("09:00");
      if (extra?.resolveReminder) {
        dispatchRemindersUpdated();
      }
      if (status === "RESOLVED" && resolveNextIdRef.current) {
        const nextId = resolveNextIdRef.current;
        resolveNextIdRef.current = null;
        navigate(`/conversations/${nextId}${location.search}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (status === "RESOLVED") {
        setResolveError(msg || "Request failed");
      } else {
        setFlowError(msg || "Request failed");
      }
    } finally {
      setActionLoading(false);
    }
  };

  const saveConversationPriority = async (priority: ConversationPriority | null) => {
    if (!conversation || !id) return;
    setPriorityBusy(true);
    setPriorityError("");
    try {
      const data = await api.put<ConversationDetail>(`/conversations/${id}`, { priority });
      setConversation((prev) =>
        prev && prev.id === data.id ? mergeConversationWithRemote(prev, data) : data,
      );
      window.dispatchEvent(
        new CustomEvent("openconduit:conversation-updated", { detail: { conversationId: id } }),
      );
    } catch {
      setPriorityError(t("conversationDetail.prioritySaveFailed"));
    } finally {
      setPriorityBusy(false);
    }
  };

  const toggleContactBlocked = async () => {
    if (!conversation) return;
    const next = !conversation.contact.isBlocked;
    if (next && !window.confirm(t("conversationDetail.blockContactConfirm"))) return;
    setContactBlockBusy(true);
    setFlowError("");
    try {
      await api.put(`/contacts/${conversation.contact.id}`, { isBlocked: next });
      setConversation((c) =>
        c ? { ...c, contact: { ...c.contact, isBlocked: next } } : c,
      );
    } catch (err) {
      setFlowError(
        err instanceof ApiError ? err.message : t("conversationDetail.blockContactFailed"),
      );
    } finally {
      setContactBlockBusy(false);
    }
  };

  const saveConversationTeam = async () => {
    if (!conversation || !id) return;
    setActionLoading(true);
    setFlowError("");
    try {
      const data = await api.put<ConversationDetail>(`/conversations/${id}`, {
        teamId: teamPickerId || null,
      });
      setConversation((prev) =>
        prev && prev.id === data.id ? mergeConversationWithRemote(prev, data) : data,
      );
      setTeamPickerId(data.team?.id ?? "");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setFlowError(msg || "Request failed");
    } finally {
      setActionLoading(false);
    }
  };

  const refreshOrgTags = async () => {
    try {
      const rows = await api.get<OrgTagRow[]>("/tags");
      setOrgTags(rows);
    } catch {
      setOrgTags([]);
    }
  };

  const addContactTag = async (tagId: string) => {
    if (!conversation || !tagId) return;
    setTagBusy(true);
    try {
      const updated = await api.post<{ tags: NonNullable<ConversationDetail["contact"]["tags"]> }>(
        `/contacts/${conversation.contact.id}/tags`,
        { tagIds: [tagId] },
      );
      setConversation((c) => (c ? { ...c, contact: { ...c.contact, tags: updated.tags } } : c));
      setTagAddSelectId("");
      if (id) {
        window.dispatchEvent(
          new CustomEvent("openconduit:conversation-updated", { detail: { conversationId: id } }),
        );
        void conversationsOutlet?.refreshList?.();
      }
    } catch {
      /* ignore */
    } finally {
      setTagBusy(false);
    }
  };

  const removeContactTag = async (tagId: string) => {
    if (!conversation) return;
    setTagBusy(true);
    try {
      await api.delete(`/contacts/${conversation.contact.id}/tags/${tagId}`);
      setConversation((c) => {
        if (!c) return c;
        return {
          ...c,
          contact: {
            ...c.contact,
            tags: (c.contact.tags ?? []).filter((x) => x.tag.id !== tagId),
          },
        };
      });
      if (id) {
        window.dispatchEvent(
          new CustomEvent("openconduit:conversation-updated", { detail: { conversationId: id } }),
        );
        void conversationsOutlet?.refreshList?.();
      }
    } catch {
      /* ignore */
    } finally {
      setTagBusy(false);
    }
  };

  const runIntelligentTagClassify = async () => {
    if (!conversation || !id || intelligentTagBusy) return;
    setIntelligentTagBusy(true);
    setIntelligentTagFeedback("");
    try {
      await api.post<{ autoAppliedTagIds: string[]; pendingReviewCount: number }>(
        `/intelligent-tagging/conversations/${id}/classify`,
      );
      await loadConversation({ silent: true });
      window.dispatchEvent(
        new CustomEvent("openconduit:conversation-updated", { detail: { conversationId: id } }),
      );
      void conversationsOutlet?.refreshList?.();
      setIntelligentTagFeedback(t("conversationDetail.intelligentTagClassifyDone"));
    } catch (err) {
      setIntelligentTagFeedback(
        err instanceof ApiError ? err.message : t("conversationDetail.intelligentTagClassifyError"),
      );
    } finally {
      setIntelligentTagBusy(false);
    }
  };

  const showIntelligentTagButton =
    intelligentTagging.enabled &&
    intelligentTagging.openAiConfigured &&
    intelligentTagging.trigger === "manual";

  const openTagModalCreate = (fromList: boolean) => {
    setTagFormError("");
    setTagFormName("");
    setTagFormColor("#6366f1");
    setTagModalFormEditingId(null);
    setTagModalFormFromList(fromList);
    setTagModalPhase("form");
    setTagModalOpen(true);
  };

  const openTagModalManage = () => {
    setTagFormError("");
    setTagModalPhase("list");
    setTagModalOpen(true);
  };

  const openTagModalEdit = (tag: OrgTagRow) => {
    setTagFormError("");
    setTagFormName(tag.name);
    setTagFormColor(tag.color);
    setTagModalFormEditingId(tag.id);
    setTagModalFormFromList(true);
    setTagModalPhase("form");
    setTagModalOpen(true);
  };

  const closeTagModal = () => {
    setTagModalOpen(false);
    setTagFormError("");
    setTagModalPhase("list");
    setTagModalFormEditingId(null);
    setTagModalFormFromList(false);
  };

  const tagFormGoBack = () => {
    setTagFormError("");
    if (tagModalFormFromList) {
      setTagModalPhase("list");
      setTagModalFormEditingId(null);
    } else {
      closeTagModal();
    }
  };

  const submitTagForm = async (e: FormEvent) => {
    e.preventDefault();
    setTagFormError("");
    const name = tagFormName.trim();
    if (name.length < 1 || name.length > 50) {
      setTagFormError(t("conversationDetail.tagNameInvalid"));
      return;
    }
    const color = tagFormColor.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      setTagFormError(t("conversationDetail.tagColorInvalid"));
      return;
    }
    setTagBusy(true);
    try {
      if (tagModalFormEditingId) {
        const updated = await api.put<OrgTagRow>(`/tags/${tagModalFormEditingId}`, { name, color });
        setOrgTags((prev) =>
          [...prev.filter((x) => x.id !== updated.id), updated].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        );
        setConversation((c) => {
          if (!c) return c;
          return {
            ...c,
            contact: {
              ...c.contact,
              tags: (c.contact.tags ?? []).map((ct) =>
                ct.tag.id === updated.id ? { tag: updated } : ct,
              ),
            },
          };
        });
      } else {
        const created = await api.post<OrgTagRow>("/tags", { name, color });
        await refreshOrgTags();
        void created;
      }
      if (tagModalFormFromList) {
        setTagModalPhase("list");
        setTagModalFormEditingId(null);
      } else {
        closeTagModal();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setTagFormError(msg || t("conversationDetail.tagSaveFailed"));
    } finally {
      setTagBusy(false);
    }
  };

  const deleteOrgTag = async (tag: OrgTagRow) => {
    if (!window.confirm(t("conversationDetail.tagDeleteConfirm"))) return;
    setTagBusy(true);
    try {
      await api.delete(`/tags/${tag.id}`);
      await refreshOrgTags();
      setConversation((c) => {
        if (!c) return c;
        return {
          ...c,
          contact: {
            ...c.contact,
            tags: (c.contact.tags ?? []).filter((x) => x.tag.id !== tag.id),
          },
        };
      });
    } catch {
      /* ignore */
    } finally {
      setTagBusy(false);
    }
  };

  const submitLeadOwnerDecision = async (action: "transfer" | "proceed") => {
    if (!conversation || !id) return;
    setLeadOwnerDecisionBusy(true);
    setFlowError("");
    try {
      const data = await api.post<ConversationDetail>(`/conversations/${id}/lead-owner-decision`, {
        action,
      });
      setConversation((prev) =>
        prev && prev.id === data.id ? mergeConversationWithRemote(prev, data) : data,
      );
      if (action === "transfer") {
        setTeamPickerId(data.team?.id ?? "");
        window.dispatchEvent(
          new CustomEvent("openconduit:conversation-updated", { detail: { conversationId: id } }),
        );
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : err instanceof Error ? err.message : "";
      setFlowError(msg || t("conversationDetail.leadOwnerDecisionFailed"));
    } finally {
      setLeadOwnerDecisionBusy(false);
    }
  };

  const submitTransfer = async () => {
    if (!conversation || !id) return;
    if (transferUsesTeams && !transferTeamId) return;
    if (!transferUsesTeams && !transferAssigneeId) return;
    if (transferAssigneeId && !selectedTransferAssigneeOnline) return;
    setActionLoading(true);
    setFlowError("");
    try {
      const body: { teamId?: string; assignedToId: string | null } = {
        assignedToId: transferAssigneeId || null,
      };
      if (transferUsesTeams && transferTeamId) {
        body.teamId = transferTeamId;
      }
      const data = await api.put<ConversationDetail>(`/conversations/${id}`, body);
      invalidateCachedConversation(id);
      setConversation((prev) =>
        prev && prev.id === data.id ? mergeConversationWithRemote(prev, data) : data,
      );
      setTeamPickerId(data.team?.id ?? "");
      setTransferOpen(false);
      window.dispatchEvent(new CustomEvent("openconduit:team-transfer-badges-refresh"));
      window.dispatchEvent(
        new CustomEvent("openconduit:conversation-updated", { detail: { conversationId: id } }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setFlowError(msg || "Request failed");
    } finally {
      setActionLoading(false);
    }
  };

  const submitResolve = async (e: FormEvent) => {
    e.preventDefault();
    setResolveError("");
    const wantReminder =
      showRemindersFeature && resolveOfferReminder && createReminderOnResolve && conversation;
    if (wantReminder) {
      if (!reminderNote.trim() || !reminderDueDate) {
        setResolveError(t("conversationDetail.resolveReminderFieldsRequired"));
        return;
      }
    }
    if (resolveRequireClosureReason && closureReason.trim().length < 3) {
      setResolveError(t("conversationDetail.closureReasonHint"));
      return;
    }
    if (resolveRequireLeadType && !leadTypeId) {
      setResolveError(t("conversationDetail.selectLeadType"));
      return;
    }
    const rawAmount = closureAmount.trim();
    let closureValue: number | null;
    if (rawAmount === "") {
      closureValue = null;
    } else {
      const n = parseFloat(rawAmount.replace(",", "."));
      if (!Number.isFinite(n) || n < 0) {
        setResolveError(t("conversationDetail.closureValueInvalid"));
        return;
      }
      closureValue = n;
    }
    const extra: {
      closureReason?: string | null;
      leadTypeId?: string | null;
      closureValue?: number | null;
      dealCategoryData?: Record<string, unknown>;
    } = {
      closureValue,
      ...(Object.keys(dealCategoryData).length > 0 ? { dealCategoryData } : {}),
    };
    if (resolveRequireClosureReason) {
      extra.closureReason = closureReason.trim();
    } else {
      extra.closureReason = closureReason.trim().length > 0 ? closureReason.trim() : null;
    }
    if (resolveRequireLeadType) {
      extra.leadTypeId = leadTypeId;
    } else {
      extra.leadTypeId = leadTypeId || null;
    }

    let reminderPayload: { note: string; dueAt: string } | undefined;
    if (wantReminder && conversation) {
      if (!reminderNote.trim() || !reminderDueDate) {
        setResolveError(t("conversationDetail.resolveReminderFieldsRequired"));
        return;
      }
      reminderPayload = {
        note: reminderNote.trim(),
        dueAt: localDueToIso(reminderDueDate, reminderDueTime),
      };
    }

    await applyStatus("RESOLVED", {
      ...extra,
      ...(reminderPayload ? { resolveReminder: reminderPayload } : {}),
    });
  };

  const statusLabel = (s: string) => {
    if (s === "OPEN") return t("conversationDetail.statusOpen");
    if (s === "PENDING") return t("conversationDetail.statusPending");
    if (s === "RESOLVED") return t("conversationDetail.statusResolved");
    return s;
  };

  const contactTimelinePreview = useMemo((): ContactTimelineEvent[] => {
    const c = conversation;
    if (!c) return [];
    const channelType = c.inbox?.channelType;
    const channelLabel =
      channelType === "WHATSAPP"
        ? t("conversationDetail.channelLabelWhatsapp")
        : channelType
          ? String(channelType)
          : null;
    const synthetic: ContactTimelineEvent = {
      id: `local:conv-started:${c.id}`,
      occurredAt: c.createdAt || c.messages?.[0]?.createdAt || new Date().toISOString(),
      eventType: "conversation.started",
      channel: channelType === "WHATSAPP" ? "whatsapp" : null,
      payload: {
        inboxName: c.inbox?.name ?? null,
        channelLabel,
      },
      actorUser: null,
    };
    const merged = [...(c.contactTimeline ?? []), synthetic];
    merged.sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
    return merged.slice(-18);
  }, [conversation, t]);

  const conversationChatFeed = useMemo(() => {
    if (!conversation) return [];
    return buildConversationChatFeed({
      messages: conversation.messages ?? [],
      timeline: conversation.contactTimeline,
    });
  }, [conversation]);

  const threadEmailSubject = useMemo(
    () =>
      emailConversationSubject(
        conversation?.messages ?? [],
        t("inboxesPage.emailWorkspace.noSubject"),
      ),
    [conversation?.messages, t],
  );

  if (loading && !isEmbeddedLayout) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
      </div>
    );
  }

  if (!conversation || conversation.id !== id) {
    if (isEmbeddedLayout) {
      return (
        <div className="flex h-full min-w-0 flex-1 flex-col bg-ink-50 dark:bg-[#0F1420]">
          <div className="shrink-0 border-b border-ink-200 bg-white px-4 py-3 dark:border-soft-border dark:bg-[#151826]">
            <div className="flex animate-pulse items-start gap-3">
              <div className="h-9 w-9 shrink-0 rounded-lg bg-ink-200 dark:bg-ink-700" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-5 w-2/3 max-w-xs rounded bg-ink-200 dark:bg-ink-700" />
                <div className="h-3 w-1/2 max-w-[200px] rounded bg-ink-100 dark:bg-ink-800" />
              </div>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 p-5">
            <div className="flex justify-start">
              <div className="h-14 w-[min(70%,18rem)] animate-pulse rounded-2xl bg-ink-200/80 dark:bg-ink-800/80" />
            </div>
            <div className="flex justify-end">
              <div className="h-14 w-[min(65%,16rem)] animate-pulse rounded-2xl bg-brand-200/50 dark:bg-brand-900/40" />
            </div>
          </div>
        </div>
      );
    }
    if (loading) {
      return (
        <div className="flex h-full items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
        </div>
      );
    }
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-ink-500 dark:text-ink-400">{t("conversationDetail.notFound")}</p>
      </div>
    );
  }

  const assigneeId = conversation.assignedTo?.id;
  const hasHumanAssignee = typeof assigneeId === "string" && assigneeId.length > 0;
  const hasNoHumanAssignee = !hasHumanAssignee;
  const agentBotTriageActive = conversation.agentBotTriageActive ?? false;
  const conversationBotName =
    conversation.agentBotName?.trim() || agentBotTyping?.botName?.trim() || "";
  const isActiveConversation =
    conversation.status === "OPEN" || conversation.status === "PENDING";
  const canResolve = isActiveConversation && hasHumanAssignee;
  const transferTeamChoices = (() => {
    const map = new Map(teamOptions.map((team) => [team.id, team]));
    if (conversation.team?.id && !map.has(conversation.team.id)) {
      map.set(conversation.team.id, {
        id: conversation.team.id,
        name: conversation.team.name,
      });
    }
    return [...map.values()];
  })();
  const transferUsesTeams =
    transferTeamChoices.length > 0 && Boolean(conversation.team?.id);
  const reassignAgentOptions = orgAgentOptions.filter((a) => a.id !== assigneeId);
  /** Com equipa na conversa: transferir equipa/atendente. Sem equipa: reatribuir a outro agente da org. */
  const canShowTransfer =
    isActiveConversation &&
    hasHumanAssignee &&
    (transferUsesTeams || reassignAgentOptions.length > 0);

  const openTransferModal = () => {
    setFlowError("");
    if (conversation.team?.id) {
      setTransferTeamId(conversation.team.id);
    } else {
      setTransferTeamId("");
    }
    setTransferAssigneeId("");
    setTransferOpen(true);
  };

  const actionBtnSize = isSplitLayout
    ? "px-2.5 py-1.5 text-[11px] max-lg:px-2 max-lg:py-1 max-lg:text-[10px]"
    : "px-3.5 py-2 text-xs";
  const filledSoftBase =
    "inline-flex shrink-0 items-center gap-2 rounded-xl border-0 font-semibold shadow-none transition-colors disabled:opacity-50";
  const filledSoftSlate =
    "bg-slate-100 text-slate-700 hover:bg-slate-200/90 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700/80";
  const filledSoftViolet =
    "bg-violet-100 text-violet-700 hover:bg-violet-200/80 dark:bg-violet-500/20 dark:text-violet-300 dark:hover:bg-violet-500/30";
  const filledSoftEmerald =
    "bg-emerald-100 text-emerald-800 hover:bg-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25";
  const filledSoftAmber =
    "bg-amber-100 text-amber-800 hover:bg-amber-200/80 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25";

  const inBotQueueOnly =
    (conversation.status === "OPEN" || conversation.status === "PENDING") &&
    hasNoHumanAssignee &&
    agentBotTriageActive &&
    !conversation.awaitingHumanHandoff;
  const showTransferToBot =
    agentBotTriageActive &&
    (conversation.status === "OPEN" || conversation.status === "PENDING") &&
    hasHumanAssignee;
  const isWhatsappInbox = conversation.inbox?.channelType === "WHATSAPP";
  const whatsappReactionsEnabled =
    isWhatsappInbox && (whatsappProvider === "meta" || whatsappProvider === "360dialog");
  const whatsappReplyEnabled =
    replyToMessageEnabled &&
    isWhatsappInbox &&
    (whatsappProvider === "meta" || whatsappProvider === "360dialog");
  const contactDisplayName = conversation.contact.name?.trim() || "Cliente";
  const isWebsiteInbox = conversation.inbox?.channelType === "WEBSITE";
  const isEmailInbox = conversation.inbox?.channelType === "EMAIL" || isEmailLayout;
  const emailWorkspaceMode = isEmailInbox && isEmailLayout;
  const emailCrmPanelOpen = crmDesktopOpen || crmMobileOpen;
  const contactEmail = contactEmailDisplay(conversation.contact);
  const websiteSiteMeta = parseWebsiteSiteMeta(
    (conversation.inbox as { channelConfig?: unknown } | undefined)?.channelConfig,
  );
  const websiteSiteName =
    websiteSiteMeta.siteName || conversation.inbox?.name?.trim() || t("conversationDetail.channelLabelWebsite");
  const websiteSiteUrl = websiteSiteMeta.websiteUrl;
  const mobileChannelLabel = isWhatsappInbox
    ? t("conversationDetail.channelLabelWhatsapp")
    : isEmailInbox
      ? t("conversationDetail.email")
      : isWebsiteInbox
        ? t("conversationDetail.channelLabelWebsite")
        : conversation.inbox?.name?.trim() || "—";
  const contactPhoneDisplay = formatContactPhoneForDisplay(
    {
      phone: conversation.contact.phone,
      mobilePhone: conversation.contact.mobilePhone,
      notes: conversation.contact.notes,
    },
    {
      website: websiteSiteName,
      telegram: t("conversationDetail.channelLabelTelegram"),
    },
  );
  const contactDialPhone = resolveContactDialPhone({
    phone: conversation.contact.phone,
    mobilePhone: conversation.contact.mobilePhone,
    notes: conversation.contact.notes,
  });
  const inboxFromAddress = parseInboxEmailFromChannelConfig(
    (conversation.inbox as { channelConfig?: unknown } | undefined)?.channelConfig,
  ).emailFromAddress;
  const canStartAttendance =
    Boolean(user?.id) && hasNoHumanAssignee && (conversation.status === "OPEN" || conversation.status === "PENDING");
  const transferUnchanged = transferUsesTeams
    ? transferTeamId === (conversation.team?.id ?? "") &&
      (transferAssigneeId || null) === (conversation.assignedTo?.id ?? null)
    : (transferAssigneeId || null) === (conversation.assignedTo?.id ?? null);
  const selectedTransferAssignee = transferAssigneeId
    ? transferMembers.find((m) => m.id === transferAssigneeId)
    : null;
  const selectedTransferAssigneeOnline = transferAssigneeId
    ? isOnlineForTransfer(
        selectedTransferAssignee ? displayAvailabilityStatus(selectedTransferAssignee) : undefined,
      )
    : true;
  const transferBlockedByAvailability = Boolean(transferAssigneeId && !selectedTransferAssigneeOnline);

  const messages = conversation.messages ?? [];
  const lastMsg = messages.length ? messages[messages.length - 1] : null;
  const minutesSinceActivity = lastMsg ? differenceInMinutes(new Date(), new Date(lastMsg.createdAt)) : 999;
  const presenceRecent = minutesSinceActivity < PRESENCE_RECENT_MINUTES;
  const clientWaiting =
    (conversation.status === "OPEN" || conversation.status === "PENDING") &&
    lastMsg &&
    lastMsg.direction === "INBOUND" &&
    !lastMsg.isPrivate;
  const clientWaitLabel =
    clientWaiting && lastInbound
      ? formatDistanceToNow(new Date(lastInbound.createdAt), { locale: dateLocale, addSuffix: true })
      : null;

  const addContactNote = async () => {
    if (!conversation || !user?.id) return;
    const text = newContactNoteDraft.trim();
    if (!text) return;
    setContactNotesBusy(true);
    setContactNotesError("");
    try {
      const when = format(new Date(), "dd/MM/yyyy HH:mm", { locale: dateLocale });
      const who = user.displayName?.trim() || user.name || "—";
      const existing = parseContactNotes(conversation.contact.notes);
      const nextNotes = serializeContactNotes([
        ...existing,
        buildNewContactNoteEntry({ userId: user.id, when, who, text }),
      ]);
      await api.put(`/contacts/${conversation.contact.id}`, { notes: nextNotes });
      setConversation((c) => (c ? { ...c, contact: { ...c.contact, notes: nextNotes } } : c));
      setNewContactNoteDraft("");
    } catch {
      setContactNotesError(t("conversationDetail.contactNotesSaveFailed"));
    } finally {
      setContactNotesBusy(false);
    }
  };

  const saveContactNotesEntries = async (entries: ContactNoteEntry[]) => {
    if (!conversation) return;
    setContactNotesBusy(true);
    setContactNotesError("");
    try {
      const nextNotes = serializeContactNotes(entries);
      await api.put(`/contacts/${conversation.contact.id}`, { notes: nextNotes || null });
      setConversation((c) => (c ? { ...c, contact: { ...c.contact, notes: nextNotes } } : c));
      setEditingContactNoteIndex(null);
      setEditingContactNoteDraft("");
    } catch {
      setContactNotesError(t("conversationDetail.contactNotesSaveFailed"));
    } finally {
      setContactNotesBusy(false);
    }
  };

  const startEditContactNote = (index: number, body: string) => {
    setEditingContactNoteIndex(index);
    setEditingContactNoteDraft(body);
    setContactNotesError("");
  };

  const saveEditedContactNote = async () => {
    if (!conversation || editingContactNoteIndex == null || !user?.id) return;
    const text = editingContactNoteDraft.trim();
    if (!text) return;
    const entries = parseContactNotes(conversation.contact.notes);
    const entry = entries[editingContactNoteIndex];
    if (!entry || entry.createdById !== user.id) return;
    entries[editingContactNoteIndex] = { ...entry, body: text };
    await saveContactNotesEntries(entries);
  };

  const deleteContactNote = async (index: number) => {
    if (!conversation || !user?.id) return;
    const entries = parseContactNotes(conversation.contact.notes);
    const entry = entries[index];
    if (!entry || entry.createdById !== user.id) return;
    if (!window.confirm(t("conversationDetail.contactNotesDeleteConfirm"))) return;
    await saveContactNotesEntries(entries.filter((_, i) => i !== index));
  };

  const renderCrmPanel = (opts?: { showMobileClose?: boolean }) => {
    const parsedContactNotes = parseContactNotes(conversation.contact.notes);
    return (
    <div className="flex min-h-0 flex-col gap-0">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {copilotEnabled ? (
            <button
              type="button"
              onClick={toggleCopilotPanel}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-200/90 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700/80"
              title={t("conversationDetail.crmAiInsights")}
            >
              <Brain className="h-3.5 w-3.5" />
              {t("conversationDetail.crmAiInsights")}
            </button>
          ) : (
            <p className="crm-section-title">{t("conversationDetail.crmPanelTitle")}</p>
          )}
          <Link
            to={`/contacts/${conversation.contact.id}`}
            onClick={() => opts?.showMobileClose && setCrmMobileOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-ink-200/80 bg-white text-ink-600 transition hover:bg-ink-50 dark:border-soft-border dark:bg-white/5 dark:text-ink-300 dark:hover:bg-white/10"
            aria-label={t("conversationDetail.openContactCrm")}
            title={t("conversationDetail.openContactCrm")}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Link>
        </div>
        {opts?.showMobileClose ? (
          <button
            type="button"
            className="shrink-0 rounded-lg border border-ink-200/80 bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 dark:border-soft-border dark:bg-white/5 dark:text-ink-200 dark:hover:bg-white/10"
            onClick={() => setCrmMobileOpen(false)}
          >
            {t("common.close")}
          </button>
        ) : null}
      </div>

      <div className="crm-card">
        <div className="flex items-start gap-3">
          <div className="relative shrink-0">
            <ContactAvatar
              contactId={conversation.contact.id}
              name={conversation.contact.name}
              hasAvatar={conversation.contact.hasAvatar}
              variant="detail"
              className="h-12 w-12"
            />
            {isWhatsappInbox ? (
              <span className="absolute -left-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-ink-100 dark:bg-ink-900 dark:ring-ink-700">
                <WhatsAppBrandIcon className="h-3 w-3" />
              </span>
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink-900 dark:text-ink-50">{conversation.contact.name}</p>
            {isWebsiteInbox ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-600 dark:text-ink-300">
                <span>{t("conversationDetail.channelLabelWebsite")}</span>
                <span className="text-ink-400 dark:text-ink-500">|</span>
                <span className="inline-flex min-w-0 items-center gap-1">
                  <span className="truncate">{websiteSiteName}</span>
                  {websiteSiteUrl ? (
                    <a
                      href={websiteSiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center justify-center rounded-md p-0.5 text-ink-500 transition hover:bg-ink-100 hover:text-brand-600 dark:text-ink-400 dark:hover:bg-white/10 dark:hover:text-brand-400"
                      title={websiteSiteUrl}
                      aria-label={websiteSiteUrl}
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </span>
              </div>
            ) : (
              (() => {
                const phone = contactPhoneDisplay ?? "";
                const phoneDigits = phone.replace(/\D/g, "");
                const hasPhone = phoneDigits.length > 0;
                return (
                  <div className="mt-1 flex items-center gap-2 text-xs text-ink-600 dark:text-ink-300">
                    {isWhatsappInbox && hasPhone ? <WhatsAppBrandIcon className="h-3.5 w-3.5 shrink-0" /> : null}
                    <span className="truncate">{phone || "—"}</span>
                    {hasPhone ? (
                      <TelephonyCallButton
                        phone={phone}
                        inboxId={conversation.inbox?.id}
                        conversationId={conversation.id}
                        contactId={conversation.contact.id}
                        activeVoiceCall={conversation.activeVoiceCall}
                        iconOnly
                        compact
                      />
                    ) : null}
                  </div>
                );
              })()
            )}
            {(() => {
              const hasEmail = Boolean(conversation.contact.email?.trim());
              const btnClass =
                "flex h-8 w-8 items-center justify-center rounded-lg border border-ink-200/80 bg-white text-ink-700 transition hover:bg-ink-50 dark:border-soft-border dark:bg-white/5 dark:text-ink-100 dark:hover:bg-white/10";
              const disabledClass = "pointer-events-none opacity-40";
              return (
                <div className="mt-2.5 flex items-center gap-1.5">
                  <a
                    href={hasEmail ? `mailto:${conversation.contact.email}` : undefined}
                    className={clsx(btnClass, !hasEmail && disabledClass)}
                    aria-label={t("conversationDetail.email")}
                    title={t("conversationDetail.email")}
                  >
                    <Mail className="h-3.5 w-3.5" />
                  </a>
                  <Link
                    to={`/contacts/${conversation.contact.id}`}
                    onClick={() => opts?.showMobileClose && setCrmMobileOpen(false)}
                    className={btnClass}
                    aria-label={t("conversationDetail.openContactCrm")}
                    title={t("conversationDetail.openContactCrm")}
                  >
                    <UserRound className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

        <div className="crm-panel-section mt-3">
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="crm-section-title">{t("conversationDetail.crmInfoSection")}</p>
            <Link
              to={`/contacts/${conversation.contact.id}`}
              onClick={() => opts?.showMobileClose && setCrmMobileOpen(false)}
              className="crm-card-action"
            >
              {t("common.edit")}
            </Link>
          </div>
          <dl className="divide-y divide-ink-100 dark:divide-white/5">
            <div className="crm-field-row">
              <dt className="crm-field-label">{t("contacts.fieldName")}</dt>
              <dd className="crm-field-value break-words">{conversation.contact.name}</dd>
            </div>
            {!isWebsiteContactPhone(conversation.contact.phone) ? (
              <div className="crm-field-row">
                <dt className="crm-field-label">{t("contacts.fieldPhone")}</dt>
                <dd className="crm-field-value break-all">
                  <span className="inline-flex items-center justify-end gap-1.5">
                    {contactPhoneDisplay || "—"}
                    {isWhatsappInbox && contactPhoneDisplay ? (
                      <WhatsAppBrandIcon className="h-3.5 w-3.5 shrink-0" />
                    ) : null}
                  </span>
                </dd>
              </div>
            ) : null}
            <div className="crm-field-row">
              <dt className="crm-field-label">{t("conversationDetail.email")}</dt>
              <dd className="crm-field-value break-all">
                {conversation.contact.email?.trim() || t("conversationDetail.noDealValue")}
              </dd>
            </div>
            <div className="crm-field-row">
              <dt className="crm-field-label">{t("conversationDetail.leadSource")}</dt>
              <dd className="crm-field-value">
                {conversation.contact.createdBy?.name ?? t("audit.sourceInbound")}
              </dd>
            </div>
            <div className="crm-field-row">
              <dt className="crm-field-label">{t("audit.contactOwner")}</dt>
              <dd className="crm-field-value">
                {conversation.contact.assignedTo?.name ?? t("conversationDetail.handoffUnassigned")}
              </dd>
            </div>
            {teamOptions.length > 0 ? (
              <div className="crm-field-row">
                <dt className="crm-field-label">{t("conversationDetail.team")}</dt>
                <dd className="crm-field-value">
                  {conversation.team?.name ?? t("conversationDetail.noTeam")}
                </dd>
              </div>
            ) : null}
            <div className="crm-field-row">
              <dt className="crm-field-label">{t("conversationDetail.tagsSection")}</dt>
              <dd className="crm-field-value">
                {(conversation.contact.tags ?? []).length === 0 ? (
                  <span className="font-normal text-ink-400">{t("conversationDetail.tagsEmpty")}</span>
                ) : (
                  <span className="flex flex-wrap justify-end gap-1">
                    {(conversation.contact.tags ?? []).map((ct) => (
                      <span
                        key={ct.tag.id}
                        className="badge-tag"
                        style={{ backgroundColor: ct.tag.color }}
                      >
                        {ct.tag.name}
                      </span>
                    ))}
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </div>

        <div className="crm-panel-section">
          <p className="crm-section-title">{t("conversationDetail.blockContact")}</p>
          <p className="mt-1 text-[10px] leading-snug text-ink-500 dark:text-ink-500">
            {t("conversationDetail.contactBlockedHint")}
          </p>
          <button
            type="button"
            disabled={contactBlockBusy}
            onClick={() => void toggleContactBlocked()}
            className={clsx(
              "mt-2 inline-flex w-full items-center justify-center gap-2 rounded border px-3 py-2 text-xs font-semibold transition disabled:opacity-50",
              conversation.contact.isBlocked
                ? "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800/45 dark:bg-emerald-950/35 dark:text-emerald-100 dark:hover:bg-emerald-900/40"
                : "border-red-200 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-900/45 dark:bg-red-950/35 dark:text-red-200 dark:hover:bg-red-900/40",
            )}
          >
            {contactBlockBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldBan className="h-3.5 w-3.5" />
            )}
            {conversation.contact.isBlocked
              ? t("conversationDetail.unblockContact")
              : t("conversationDetail.blockContact")}
          </button>
        </div>
        <div className="crm-panel-section">
          <p className="crm-section-title">{t("conversationDetail.prioritySection")}</p>
          <p className="mt-1 text-[10px] leading-snug text-ink-500 dark:text-ink-500">
            {t("conversationDetail.priorityHint")}
          </p>
          <div className="mt-2">
            <ConversationPriorityPicker
              value={conversation.priority}
              disabled={priorityBusy}
              layout={isSplitLayout ? "stack" : "wrap"}
              onChange={(p) => void saveConversationPriority(p)}
            />
          </div>
          {priorityError ? (
            <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{priorityError}</p>
          ) : null}
        </div>
        {(() => {
          const assigned = conversation.contact.tags ?? [];
          const assignedIds = new Set(assigned.map((x) => x.tag.id));
          const availableToAdd = orgTags.filter((x) => !assignedIds.has(x.id));
          return (
            <div className="crm-panel-section">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="crm-section-title">{t("conversationDetail.tagsSection")}</p>
                <div className="flex flex-wrap gap-1">
                  {showIntelligentTagButton ? (
                    <button
                      type="button"
                      disabled={intelligentTagBusy || tagBusy}
                      onClick={() => void runIntelligentTagClassify()}
                      className="inline-flex items-center gap-1 rounded border inbox-hairline bg-white px-2 py-1 text-[10px] font-medium text-ink-700 hover:bg-ink-50 disabled:opacity-50 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
                    >
                      {intelligentTagBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      {intelligentTagBusy
                        ? t("conversationDetail.intelligentTagClassifyBusy")
                        : t("conversationDetail.intelligentTagClassify")}
                    </button>
                  ) : null}
                  {tenantAdmin ? (
                    <>
                      <button
                        type="button"
                        disabled={tagBusy}
                        onClick={() => {
                          void refreshOrgTags();
                          openTagModalCreate(false);
                        }}
                        className="inline-flex items-center gap-1 rounded border inbox-hairline bg-white px-2 py-1 text-[10px] font-medium text-ink-700 hover:bg-ink-50 disabled:opacity-50 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
                      >
                        <Plus className="h-3 w-3" />
                        {t("conversationDetail.tagNew")}
                      </button>
                      <button
                        type="button"
                        disabled={tagBusy}
                        onClick={() => {
                          void refreshOrgTags();
                          openTagModalManage();
                        }}
                        className="inline-flex items-center gap-1 rounded border inbox-hairline bg-white px-2 py-1 text-[10px] font-medium text-ink-700 hover:bg-ink-50 disabled:opacity-50 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
                      >
                        <Pencil className="h-3 w-3" />
                        {t("conversationDetail.tagManage")}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
              {intelligentTagFeedback ? (
                <p className="mt-1 text-[11px] text-ink-500 dark:text-ink-400">{intelligentTagFeedback}</p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1">
                {assigned.length === 0 ? (
                  <p className="text-[11px] text-ink-500 dark:text-ink-400">{t("conversationDetail.tagsEmpty")}</p>
                ) : (
                  assigned.map((ct) => (
                    <span
                      key={ct.tag.id}
                      className="badge-tag group gap-0.5"
                      style={{ backgroundColor: ct.tag.color }}
                    >
                      <Tag className="h-2.5 w-2.5 shrink-0 opacity-90" />
                      {ct.tag.name}
                      <button
                        type="button"
                        disabled={tagBusy}
                        title={t("conversationDetail.tagRemove")}
                        className="rounded p-0.5 opacity-80 hover:bg-white/20 hover:opacity-100 disabled:opacity-40"
                        onClick={() => void removeContactTag(ct.tag.id)}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))
                )}
              </div>
              <div className="mt-2 flex min-w-0 flex-wrap items-stretch gap-2">
                <select
                  value={tagAddSelectId}
                  onChange={(e) => setTagAddSelectId(e.target.value)}
                  disabled={tagBusy || availableToAdd.length === 0}
                  className="min-w-0 flex-1 rounded border inbox-hairline bg-white px-2 py-1.5 text-xs text-ink-800 dark:bg-ink-900 dark:text-ink-100"
                  aria-label={t("conversationDetail.tagSelectPlaceholder")}
                >
                  <option value="">{t("conversationDetail.tagSelectPlaceholder")}</option>
                  {availableToAdd.map((tag) => (
                    <option key={tag.id} value={tag.id}>
                      {tag.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={tagBusy || !tagAddSelectId}
                  onClick={() => void addContactTag(tagAddSelectId)}
                  className="shrink-0 rounded bg-brand-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50 dark:bg-brand-600 dark:hover:bg-brand-500"
                >
                  {t("conversationDetail.tagAdd")}
                </button>
              </div>
              {orgTags.length > 0 && availableToAdd.length === 0 && assigned.length > 0 ? (
                <p className="mt-1 text-[10px] text-ink-500 dark:text-ink-400">
                  {t("conversationDetail.tagNoneAvailable")}
                </p>
              ) : null}
            </div>
          );
        })()}
        <div className="crm-panel-section">
          <div className="flex items-center justify-between gap-2">
            <p className="crm-section-title">{t("conversationDetail.contactNotes")}</p>
            <button
              type="button"
              onClick={() => {
                const el = document.getElementById("crm-contact-note-compose");
                const scrollParent = el?.closest(".crm-aside-scroll");
                if (el && scrollParent instanceof HTMLElement) {
                  const top = Math.max(0, el.offsetTop - 12);
                  scrollParent.scrollTo({ top, behavior: "smooth" });
                  el.focus({ preventScroll: true });
                } else {
                  el?.focus({ preventScroll: true });
                }
              }}
              className="crm-card-action"
            >
              {t("conversationDetail.contactNotesAdd")}
            </button>
          </div>
          <p className="mt-0.5 text-[10px] text-ink-400">{t("conversationDetail.contactNotesAddHint")}</p>
          <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border border-ink-200/80 bg-ink-50/70 px-2.5 py-2 dark:border-soft-border-muted dark:bg-white/[0.04]">
            {parsedContactNotes.length > 0 ? (
              <ul className="space-y-2">
                {parsedContactNotes.map((note, index) => {
                  const canManage = Boolean(user?.id && note.createdById === user.id);
                  const isEditing = editingContactNoteIndex === index;
                  return (
                    <li
                      key={`${note.headerLine}-${index}`}
                      className="rounded-lg border border-ink-200/60 bg-white/80 px-2.5 py-2 dark:border-soft-border-muted dark:bg-soft-surface-2/50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1" />
                        {canManage && !isEditing ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEditContactNote(index, note.body)}
                              disabled={contactNotesBusy}
                              className="rounded p-1 text-ink-500 hover:bg-ink-100 hover:text-ink-800 disabled:opacity-50 dark:hover:bg-white/10 dark:hover:text-ink-100"
                              title={t("conversationDetail.contactNotesEdit")}
                              aria-label={t("conversationDetail.contactNotesEdit")}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteContactNote(index)}
                              disabled={contactNotesBusy}
                              className="rounded p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
                              title={t("conversationDetail.contactNotesDelete")}
                              aria-label={t("conversationDetail.contactNotesDelete")}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : null}
                      </div>
                      {isEditing ? (
                        <div className="mt-2 space-y-2">
                          <textarea
                            value={editingContactNoteDraft}
                            onChange={(e) => setEditingContactNoteDraft(e.target.value)}
                            rows={3}
                            className="w-full resize-y rounded border inbox-hairline bg-white px-2 py-1.5 text-xs text-ink-900 dark:bg-ink-900 dark:text-ink-50"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingContactNoteIndex(null);
                                setEditingContactNoteDraft("");
                              }}
                              disabled={contactNotesBusy}
                              className="rounded border inbox-hairline px-2 py-1 text-[11px] font-semibold text-ink-700 dark:text-ink-200"
                            >
                              {t("common.cancel")}
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveEditedContactNote()}
                              disabled={contactNotesBusy || !editingContactNoteDraft.trim()}
                              className="rounded bg-brand-500 px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                            >
                              {contactNotesBusy ? t("common.saving") : t("common.save")}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink-800 dark:text-ink-100">
                            {note.body}
                          </p>
                          <p className="mt-1.5 text-[10px] font-medium text-ink-500 dark:text-ink-400">
                            {note.headerLine}
                          </p>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-ink-500 dark:text-ink-400">{t("conversationDetail.contactNotesEmpty")}</p>
            )}
          </div>
          <textarea
            id="crm-contact-note-compose"
            value={newContactNoteDraft}
            onChange={(e) => setNewContactNoteDraft(e.target.value)}
            rows={2}
            placeholder={t("conversationDetail.contactNotesComposePlaceholder")}
            className="mt-2 w-full resize-y rounded-lg border border-ink-200/80 bg-white px-2.5 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-400/40 focus:outline-none focus:ring-1 focus:ring-brand-500/20 dark:border-soft-border dark:bg-white/5 dark:text-ink-50 dark:placeholder:text-ink-500"
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => void addContactNote()}
              disabled={contactNotesBusy || !newContactNoteDraft.trim()}
              className="crm-card-action inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {contactNotesBusy ? t("common.saving") : t("conversationDetail.contactNotesAdd")}
            </button>
          </div>
          {contactNotesError ? (
            <p className="mt-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/35 dark:text-rose-100">
              {contactNotesError}
            </p>
          ) : null}
        </div>

      <div className="mt-1 space-y-0">
        <div className="crm-panel-section">
        <p className="crm-section-title">
          {t("conversationDetail.dealValue")} / {t("conversationDetail.pipelineStage")}
        </p>
        {funnelEnabled ? (
          <>
            {conversation.contact.pipelineStage ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span
                  className="badge-tag"
                  style={{ backgroundColor: conversation.contact.pipelineStage.color }}
                >
                  {conversation.contact.pipelineStage.name}
                </span>
                {conversation.contact.pipelineStage.pipeline?.name ? (
                  <span className="text-xs text-ink-500 dark:text-ink-400">
                    {t("conversationDetail.pipelineLabel")}: {conversation.contact.pipelineStage.pipeline.name}
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-xs text-ink-500 dark:text-ink-500">{t("conversationDetail.noPipelineStage")}</p>
            )}
            <p className="mt-2 text-sm font-medium text-ink-800 dark:text-ink-200">
              {conversation.status === "RESOLVED" && conversation.closureValue != null && conversation.closureValue > 0
                ? fmtMoney(conversation.closureValue)
                : t("conversationDetail.noDealValue")}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-500 dark:text-ink-400">
              {t("conversationDetail.dragDropKanbanHint")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                to={`/contacts/${conversation.contact.id}`}
                onClick={() => opts?.showMobileClose && setCrmMobileOpen(false)}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
              >
                {t("conversationDetail.openContactCrm")}
              </Link>
              <Link
                to="/crm"
                onClick={() => opts?.showMobileClose && setCrmMobileOpen(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-800 shadow-sm hover:bg-ink-50 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100 dark:hover:bg-ink-700"
              >
                <Kanban className="h-3.5 w-3.5" />
                {t("conversationDetail.openKanban")}
              </Link>
            </div>
            <p className="mt-2 text-[11px] text-ink-500 dark:text-ink-500">{t("conversationDetail.actionMoveFunnelHint")}</p>
          </>
        ) : (
          <>
            <p className="mt-2 text-xs text-ink-600 dark:text-ink-400">
              {t("conversationDetail.funnelDisabledHint")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                to={`/contacts/${conversation.contact.id}`}
                onClick={() => opts?.showMobileClose && setCrmMobileOpen(false)}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
              >
                {t("conversationDetail.openContactCrm")}
              </Link>
            </div>
          </>
        )}
      </div>

      {tenantAdmin && teamOptions.length > 0 ? (
        <div className="crm-panel-section">
          <p className="crm-section-title">{t("conversationDetail.team")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label htmlFor="conv-team-aside" className="sr-only">
              {t("conversationDetail.assignTeam")}
            </label>
            <select
              id="conv-team-aside"
              value={teamPickerId}
              onChange={(e) => setTeamPickerId(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-ink-200 bg-white px-2 py-1.5 text-xs text-ink-800 dark:border-ink-600 dark:bg-ink-900 dark:text-ink-100"
            >
              <option value="">{t("conversationDetail.noTeam")}</option>
              {teamOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={actionLoading || teamPickerId === (conversation.team?.id ?? "")}
              onClick={() => void saveConversationTeam()}
              className="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50 disabled:opacity-50 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
            >
              {t("conversationDetail.saveTeam")}
            </button>
          </div>
        </div>
      ) : null}

      {conversation.closureRecords && conversation.closureRecords.length > 0 ? (
        <details className="crm-panel-section !border-t !pt-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-400 [&::-webkit-details-marker]:hidden">
            <span>{t("conversationDetail.attendanceHistoryTitle")}</span>
            <span className="badge-count bg-ink-100 text-ink-600 dark:bg-white/10 dark:text-ink-300">
              {conversation.closureRecords.length}
            </span>
          </summary>
          <div className="mt-1 divide-y divide-ink-100 border-t inbox-hairline-soft dark:divide-white/5">
            {conversation.closureRecords.map((rec) => {
              const historyRollupRows = conversation.closureRecords!.map((r) => ({
                conversationId: conversation.id,
                sessionIndex: r.sessionIndex,
                closureValue: r.closureValue,
                leadType: r.leadType,
              }));
              const rowRollup = {
                conversationId: conversation.id,
                sessionIndex: rec.sessionIndex,
                closureValue: rec.closureValue,
                leadType: rec.leadType,
              };
              const showValue = shouldDisplayClosureValueBadge(rowRollup, historyRollupRows);
              const pipelineSuperseded =
                rec.leadType?.valueRollup === "PIPELINE" &&
                (rec.closureValue ?? 0) > 0 &&
                !isPipelineClosureActiveForRollup(rowRollup, historyRollupRows);
              return (
              <details
                key={rec.id}
                open={rec.sessionIndex === 1}
                className="group/att px-3 py-1.5"
              >
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5 py-1 text-[10px] text-ink-700 dark:text-ink-300 [&::-webkit-details-marker]:hidden">
                  <span className="font-semibold text-ink-800 dark:text-ink-200">
                    #{rec.sessionIndex}
                  </span>
                  <span className="text-ink-500 dark:text-ink-400">
                    {format(new Date(rec.resolvedAt), "P · HH:mm", { locale: dateLocale })}
                  </span>
                  {rec.sessionIndex === 1 ? (
                    <span className="rounded bg-brand-100/90 px-1 py-px text-[9px] font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200">
                      {t("conversationDetail.attendanceFirst")}
                    </span>
                  ) : null}
                  {rec.isNewAttendance ? (
                    <span className="rounded bg-violet-100/90 px-1 py-px text-[9px] font-medium text-violet-800 dark:bg-violet-900/40 dark:text-violet-200">
                      {t("conversationDetail.attendanceNew")}
                    </span>
                  ) : null}
                  {rec.leadType ? (
                    <span
                      className="max-w-[8rem] truncate rounded px-1 py-px text-[9px] font-medium text-white"
                      style={{ backgroundColor: rec.leadType.color }}
                      title={rec.leadType.name}
                    >
                      {rec.leadType.name}
                    </span>
                  ) : null}
                  {rec.reopenedAt ? (
                    <span className="text-[9px] font-medium text-amber-700 dark:text-amber-300">
                      {t("audit.statusReopened")}
                    </span>
                  ) : null}
                </summary>
                <dl className="mb-2 space-y-1 border-l border-ink-200/80 pl-2 text-[10px] leading-snug text-ink-600 dark:border-soft-border dark:text-ink-400">
                  {rec.resolvedBy ? (
                    <dd>
                      {t("conversationDetail.attendanceResolvedBy").replace("{name}", rec.resolvedBy.name)}
                    </dd>
                  ) : null}
                  {rec.leadType ? (
                    <div>
                      <dt className="font-medium text-ink-700 dark:text-ink-300">{t("conversationDetail.leadLabel")}</dt>
                      <dd style={{ color: rec.leadType.color }}>{rec.leadType.name}</dd>
                    </div>
                  ) : null}
                  {rec.closureReason ? (
                    <div>
                      <dt className="font-medium text-ink-700 dark:text-ink-300">
                        {t("conversationDetail.closureReason")}
                      </dt>
                      <dd className="whitespace-pre-wrap text-ink-600 dark:text-ink-400">{rec.closureReason}</dd>
                    </div>
                  ) : null}
                  {showValue ? (
                    <div>
                      <dt className="font-medium text-ink-700 dark:text-ink-300">
                        {t("conversationDetail.closureValueLabel")}
                      </dt>
                      <dd>{fmtMoney(rec.closureValue!)}</dd>
                    </div>
                  ) : pipelineSuperseded ? (
                    <div>
                      <dt className="font-medium text-ink-500 dark:text-ink-500">
                        {t("conversationDetail.closureValueLabel")}
                      </dt>
                      <dd className="text-ink-400 line-through dark:text-ink-500">
                        {fmtMoney(rec.closureValue!)}
                      </dd>
                      <dd className="mt-0.5 text-[9px] text-ink-400 dark:text-ink-500">
                        {t("attendance.pipelineSupersededHint")}
                      </dd>
                    </div>
                  ) : null}
                  {rec.csatScore != null ? (
                    <div className="flex flex-wrap items-center gap-1">
                      <dt className="font-medium text-ink-700 dark:text-ink-300">
                        {t("conversationDetail.csatRecordedPrefix")}
                      </dt>
                      <dd className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((i) => (
                          <Star
                            key={i}
                            className={clsx(
                              "h-3 w-3",
                              i <= rec.csatScore! ? "fill-amber-400 text-amber-400" : "text-ink-300 dark:text-ink-600",
                            )}
                          />
                        ))}
                        <span className="font-semibold tabular-nums">{rec.csatScore}/5</span>
                      </dd>
                    </div>
                  ) : null}
                  {rec.csatComment ? (
                    <div>
                      <dt className="font-medium text-ink-700 dark:text-ink-300">CSAT</dt>
                      <dd className="whitespace-pre-wrap">{rec.csatComment}</dd>
                    </div>
                  ) : null}
                  {rec.reopenedAt ? (
                    <div>
                      <dt className="font-medium text-amber-800 dark:text-amber-300">{t("audit.statusReopened")}</dt>
                      <dd>
                        {t("conversationDetail.attendanceReopened")
                          .replace("{date}", format(new Date(rec.reopenedAt), "PPp", { locale: dateLocale }))
                          .replace("{name}", rec.reopenedBy?.name ?? "—")}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </details>
              );
            })}
          </div>
        </details>
      ) : null}

      {conversation.status === "RESOLVED" &&
      !(conversation.closureRecords && conversation.closureRecords.length > 0) &&
      (conversation.closureReason ||
        conversation.leadType ||
        conversation.csatScore != null ||
        conversation.csatSurveyPending ||
        (conversation.closureValue != null && conversation.closureValue > 0)) ? (
        <div className="crm-panel-section rounded border border-brand-200/60 bg-brand-50/40 p-3 dark:border-brand-900/40 dark:bg-brand-950/20">
          <p className="crm-section-title text-brand-800 dark:text-brand-300">
            {t("conversationDetail.resolvedSummary")}
          </p>
          {conversation.leadType ? (
            <p className="mt-1 text-sm text-ink-800 dark:text-ink-200">
              <span className="font-medium">{t("conversationDetail.leadLabel")}:</span>{" "}
              <span style={{ color: conversation.leadType.color }} className="font-semibold">
                {conversation.leadType.name}
              </span>
            </p>
          ) : null}
          {conversation.closureReason ? (
            <p className="mt-1 whitespace-pre-wrap text-xs text-ink-700 dark:text-ink-300">{conversation.closureReason}</p>
          ) : null}
          {conversation.closureValue != null && conversation.closureValue > 0 ? (
            <p className="mt-2 text-xs text-ink-800 dark:text-ink-200">
              <span className="font-medium">{t("conversationDetail.closureValueLabel")}:</span> {fmtMoney(conversation.closureValue)}
            </p>
          ) : null}
          {conversation.csatScore != null ? (
            <div className="mt-3 border-t border-brand-200/50 pt-3 dark:border-brand-900/35">
              <p className="text-[11px] font-semibold text-brand-800 dark:text-brand-300">
                {t("conversationDetail.csatRecordedPrefix")}{" "}
                {conversation.csatRecordedAt
                  ? format(new Date(conversation.csatRecordedAt), "PPp", { locale: dateLocale })
                  : ""}
              </p>
              <div className="mt-1 flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star
                    key={i}
                    className={clsx(
                      "h-4 w-4",
                      i <= conversation.csatScore!
                        ? "fill-amber-400 text-amber-400"
                        : "text-ink-300 dark:text-ink-600",
                    )}
                  />
                ))}
                <span className="ml-2 text-sm font-semibold tabular-nums text-ink-800 dark:text-ink-200">
                  {conversation.csatScore}/5
                </span>
              </div>
              {conversation.csatComment ? (
                <p className="mt-1.5 whitespace-pre-wrap text-xs text-ink-700 dark:text-ink-300">{conversation.csatComment}</p>
              ) : null}
            </div>
          ) : conversation.csatSurveyPending ? (
            <p className="mt-3 border-t border-brand-200/50 pt-3 text-xs text-ink-600 dark:border-brand-900/35 dark:text-ink-400">
              {t("conversationDetail.csatPendingCustomer")}
            </p>
          ) : null}
        </div>
      ) : null}

      {conversation.status === "RESOLVED" &&
      conversation.csatSurveyPending &&
      conversation.closureRecords &&
      conversation.closureRecords.length > 0 ? (
        <p className="rounded-lg border border-brand-200/50 bg-brand-50/30 px-3 py-2 text-[10px] leading-snug text-brand-900/90 dark:border-brand-900/35 dark:bg-brand-950/20 dark:text-brand-100/90">
          {t("conversationDetail.csatPendingCustomer")}
        </p>
      ) : null}

      <div className="crm-panel-section">
        <div className="flex items-start justify-between gap-2">
          <p className="crm-section-title">
            {t("conversationDetail.recentHistoryTitle")}
          </p>
          <Link
            to={`/contacts/${conversation.contact.id}`}
            onClick={() => opts?.showMobileClose && setCrmMobileOpen(false)}
            className="crm-card-action shrink-0"
          >
            {t("conversationDetail.recentHistorySeeAll")}
          </Link>
        </div>
        <p className="mt-1 text-[10px] text-ink-500 dark:text-ink-500">{t("conversationDetail.recentHistoryHint")}</p>
        {contactTimelinePreview.length === 0 ? (
          <p className="mt-2 text-xs text-ink-500">{t("conversationDetail.handoffNoEntries")}</p>
        ) : (
          <div className="relative mt-3 max-h-72 overflow-y-auto pr-1">
            {contactTimelinePreview.map((ev, index) => {
              const title = timelineEventTitle(ev.eventType, t);
              const channel = timelineChannelLabel(ev.channel, t);
              const summary = timelineEventSummary(ev.eventType, ev.payload as TimelinePayload, t);
              const at = new Date(ev.occurredAt);
              const timeStr = format(at, "HH:mm", { locale: dateLocale });
              const iconWrap =
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border inbox-hairline bg-white dark:bg-ink-900";
              let icon: ReactNode = <Circle className="h-3.5 w-3.5 text-emerald-500" strokeWidth={2.5} />;
              if (ev.eventType === "conversation.handoff") {
                icon = <ArrowRightLeft className="h-3.5 w-3.5 text-violet-500" />;
              } else if (ev.eventType.startsWith("deal.")) {
                icon = <Briefcase className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />;
              } else if (ev.eventType === "message.inbound" || ev.eventType === "message.outbound") {
                const wa = (ev.channel ?? "").toLowerCase() === "whatsapp";
                icon = wa ? (
                  <WhatsAppBrandIcon className="h-3.5 w-3.5" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5 text-ink-500 dark:text-ink-400" />
                );
              } else if (ev.eventType === "conversation.started") {
                const waStart = (ev.channel ?? "").toLowerCase() === "whatsapp";
                icon = waStart ? (
                  <WhatsAppBrandIcon className="h-3.5 w-3.5" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5 text-ink-500 dark:text-ink-400" />
                );
              } else if (
                ev.eventType === "wavoip_call" ||
                ev.eventType === "threecx_call" ||
                ev.eventType === "nvoip_call"
              ) {
                icon = <PhoneCall className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />;
              }
              const showLine = index < contactTimelinePreview.length - 1;
              return (
                <div key={ev.id} className="relative flex gap-2.5 pb-3 last:pb-0">
                  {showLine ? (
                    <div
                      className="absolute top-7 bottom-0 left-[13px] w-px bg-ink-200 dark:bg-ink-600"
                      aria-hidden
                    />
                  ) : null}
                  <div className={iconWrap}>{icon}</div>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <time dateTime={ev.occurredAt} className="text-[11px] font-semibold tabular-nums text-ink-500 dark:text-ink-400">
                        {timeStr}
                      </time>
                      <span className="text-[11px] font-semibold text-ink-900 dark:text-ink-100">{title}</span>
                      {channel ? (
                        <span className="badge-meta">{channel}</span>
                      ) : null}
                    </div>
                    {summary ? (
                      <p className="mt-1 whitespace-pre-wrap text-[11px] leading-snug text-ink-600 dark:text-ink-400">
                        {summary}
                      </p>
                    ) : null}
                    {ev.actorUser ? (
                      <p className="mt-1 text-[10px] text-ink-500 dark:text-ink-500">
                        <span className="font-medium text-ink-600 dark:text-ink-400">
                          {t("contactDetail.timelineActor")}
                        </span>
                        : {ev.actorUser.name}
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>
    </div>
    );
  };

  const mobileViewportStyle =
    isMobileLayout && !emailWorkspaceMode
      ? {
          height: "var(--crm-mobile-vvh, 100dvh)",
          maxHeight: "var(--crm-mobile-vvh, 100dvh)",
          transform: "translateY(var(--crm-mobile-vvo, 0px))",
        }
      : undefined;

  const canDropConversationFiles =
    (evolutionRichChat || isEmailInbox) &&
    !attachBusy &&
    !recording &&
    !voicePreview &&
    !(!privateNote && (isOutsideWindow || contactIsBlocked) && !isEmailInbox);

  const droppedFileAllowed = (file: File) => {
    const name = file.name.toLowerCase();
    const type = (file.type || "").toLowerCase();
    if (type.startsWith("image/")) return true;
    if (type === "application/pdf" || name.endsWith(".pdf")) return true;
    if (
      type === "application/msword" ||
      type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      name.endsWith(".doc") ||
      name.endsWith(".docx")
    ) {
      return true;
    }
    return isEmailInbox && (type === "video/mp4" || type === "video/webm");
  };

  const conversationDragHasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  const onConversationDragEnter = (e: React.DragEvent) => {
    if (!conversationDragHasFiles(e) || !canDropConversationFiles) return;
    e.preventDefault();
    fileDropDepthRef.current += 1;
    setFileDropActive(true);
  };

  const onConversationDragOver = (e: React.DragEvent) => {
    if (!conversationDragHasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = canDropConversationFiles ? "copy" : "none";
  };

  const onConversationDragLeave = (e: React.DragEvent) => {
    if (!conversationDragHasFiles(e)) return;
    fileDropDepthRef.current = Math.max(0, fileDropDepthRef.current - 1);
    if (fileDropDepthRef.current === 0) setFileDropActive(false);
  };

  const onConversationDrop = (e: React.DragEvent) => {
    if (!conversationDragHasFiles(e)) return;
    e.preventDefault();
    fileDropDepthRef.current = 0;
    setFileDropActive(false);
    if (!canDropConversationFiles) return;
    const files = Array.from(e.dataTransfer.files).filter(droppedFileAllowed);
    if (files.length === 0) return;
    void (async () => {
      for (const file of files) {
        await sendAttachment(file);
      }
    })();
  };

  return (
    <div
      className={clsx(
        "relative flex h-full min-h-0 min-w-0 overflow-hidden",
        emailWorkspaceMode
          ? "min-w-0 flex-1 flex-col bg-ink-50 dark:bg-[#0F1420] xl:flex-row"
          : "flex-col bg-ink-50 dark:bg-[#0F1420] lg:flex-row",
      )}
      style={mobileViewportStyle}
    >
      {!emailWorkspaceMode ? (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(103,52,255,0.08)_0%,_transparent_60%)] dark:bg-[radial-gradient(ellipse_90%_45%_at_50%_0%,rgba(99,102,241,0.16),transparent_60%)]" />
      ) : null}
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        onDragEnter={onConversationDragEnter}
        onDragOver={onConversationDragOver}
        onDragLeave={onConversationDragLeave}
        onDrop={onConversationDrop}
      >
        {fileDropActive ? (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#0F1420]/55 p-6">
            <p className="rounded-2xl border-2 border-dashed border-brand-300 bg-white/95 px-6 py-4 text-sm font-medium text-ink-800 shadow-lg dark:border-brand-400 dark:bg-[#151826]/95 dark:text-ink-50">
              {t("conversationDetail.dropFileToSend")}
            </p>
          </div>
        ) : null}
        {emailWorkspaceMode ? (
          <div className="shrink-0 border-b border-ink-200 bg-white px-4 py-3 dark:border-soft-border dark:bg-[#151826]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <Link
                  to={emailInboxId ? `/inboxes/${emailInboxId}/email` : "/inboxes"}
                  className="mt-0.5 shrink-0 rounded-lg p-2 text-ink-500 transition hover:bg-ink-100 hover:text-ink-800 dark:hover:bg-ink-800 dark:hover:text-ink-100"
                  title={t("inboxesPage.emailWorkspace.backToInbox")}
                  onClick={() => {
                    void emailOutlet?.refreshThreads?.();
      void conversationsOutlet?.refreshList?.();
                  }}
                >
                  <ArrowLeft className="h-5 w-5" />
                </Link>
                <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg font-semibold text-ink-900 dark:text-ink-50">
                  {emailSubject.trim() || threadEmailSubject}
                </h2>
                <p className="mt-0.5 truncate text-xs text-ink-500 dark:text-ink-500">
                  {conversation.contact.name}
                  {contactEmail ? ` · ${contactEmail}` : ""}
                </p>
                <div className="mt-2 space-y-1 text-xs text-ink-600 dark:text-ink-300">
                  {inboxFromAddress ? (
                    <p>
                      <span className="font-semibold text-ink-700 dark:text-ink-200">
                        {t("inboxesPage.emailWorkspace.fromLabel")}:
                      </span>{" "}
                      {inboxFromAddress}
                    </p>
                  ) : null}
                  <p>
                    <span className="font-semibold text-ink-700 dark:text-ink-200">
                      {t("inboxesPage.emailWorkspace.toLabel")}:
                    </span>{" "}
                    {contactEmail ?? conversation.contact.name}
                  </p>
                </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50 dark:border-soft-border dark:bg-ink-900 dark:text-ink-200"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={toggleEmailCrmPanel}
                >
                  <User className="h-3.5 w-3.5" />
                  {emailCrmPanelOpen
                    ? t("inboxesPage.emailWorkspace.hideContactPanel")
                    : t("inboxesPage.emailWorkspace.showContactPanel")}
                </button>
                {canResolve ? (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => openResolveModal(null)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
                  >
                    <CheckCircle className="h-3.5 w-3.5" />
                    {t("conversationDetail.finalize")}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        {!emailWorkspaceMode ? (
        <div
          className="shrink-0 border-b border-ink-200/70 bg-white/95 shadow-sm backdrop-blur-md dark:border-soft-border dark:bg-[#151826]/90 lg:hidden"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <div className="flex h-14 items-center gap-1.5 px-2">
            <Link
              to={
                emailInboxId
                  ? `/inboxes/${emailInboxId}/email`
                  : `/conversations${location.search}`
              }
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 dark:hover:bg-white/10 dark:hover:text-ink-100"
              onClick={() => {
                void emailOutlet?.refreshThreads?.();
                void conversationsOutlet?.refreshList?.();
              }}
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <ConversationListAvatar
              contactId={conversation.contact.id}
              contactName={conversation.contact.name}
              profilePictureUrl={conversation.contact.profilePictureUrl}
              hasAvatar={conversation.contact.hasAvatar}
              thumbnail={conversation.contact.thumbnail}
              channelType={isWhatsappInbox ? "WHATSAPP" : isEmailInbox ? "EMAIL" : undefined}
              priority={conversation.priority}
              size="listCompact"
              presenceOnline={presenceRecent}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-tight text-ink-900 dark:text-ink-50">
                {conversation.contact.name}
              </p>
              <p className="mt-0.5 flex min-w-0 items-center gap-1 truncate text-xs text-ink-500 dark:text-ink-400">
                {isWhatsappInbox ? (
                  <WhatsAppBrandIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                ) : null}
                <span className="truncate">
                  {mobileChannelLabel} · {statusLabel(conversation.status)}
                </span>
              </p>
            </div>
            <button
              type="button"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-600 transition-colors hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-white/10"
              onClick={() => setMobileActionsOpen(true)}
              aria-label={t("conversationDetail.mobileActionsTitle")}
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
          </div>
          {(isEmailInbox && !emailWorkspaceMode) || isOutsideWindow || contactIsBlocked ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-ink-100/80 px-2 pb-2 pt-1.5 dark:border-soft-border">
              {isEmailInbox && !emailWorkspaceMode ? (
                <div className="flex w-full items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-950 dark:text-amber-100">
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  {t("conversationDetail.emailComposerBanner")}
                </div>
              ) : null}
              {isOutsideWindow ? (
                <div className="flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  <AlertTriangle className="h-3 w-3" />
                  {t("conversationDetail.outsideWindow")}
                </div>
              ) : null}
              {contactIsBlocked ? (
                <div
                  className="flex items-center gap-1 rounded-lg bg-red-100 px-2 py-1 text-[10px] font-medium text-red-900 dark:bg-red-950/50 dark:text-red-200"
                  title={t("conversationDetail.contactBlockedHint")}
                >
                  <ShieldBan className="h-3 w-3" />
                  {t("conversationDetail.contactBlocked")}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        ) : null}
        {!emailWorkspaceMode ? (
        <motion.div
          className="hidden shrink-0 border-b border-ink-200/70 bg-white/85 shadow-sm backdrop-blur-md dark:border-soft-border dark:bg-[#151826]/55 lg:block"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
        >
          <div
            className={clsx(
              isSplitLayout
                ? "max-h-[min(40vh,22rem)] max-lg:max-h-[min(28vh,8.75rem)] overflow-y-auto overscroll-contain px-2.5 py-2.5 max-lg:px-2 max-lg:py-1.5 lg:px-3"
                : "px-3 py-3 lg:px-5",
            )}
          >
          <div className={clsx("flex items-start gap-3", isSplitLayout && "max-lg:gap-2")}>
            <Link
              to={
                emailInboxId
                  ? `/inboxes/${emailInboxId}/email`
                  : `/conversations${location.search}`
              }
              className={clsx(
                "mt-1 rounded-xl p-2 text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200",
                isSplitLayout && "lg:hidden",
              )}
              onClick={() => {
                void emailOutlet?.refreshThreads?.();
                void conversationsOutlet?.refreshList?.();
              }}
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <ConversationListAvatar
              contactId={conversation.contact.id}
              contactName={conversation.contact.name}
              profilePictureUrl={conversation.contact.profilePictureUrl}
              hasAvatar={conversation.contact.hasAvatar}
              thumbnail={conversation.contact.thumbnail}
              channelType={isWhatsappInbox ? "WHATSAPP" : isEmailInbox ? "EMAIL" : undefined}
              priority={conversation.priority}
              size={isSplitLayout ? "listCompact" : "detail"}
              presenceOnline={presenceRecent}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-col gap-2">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/contacts/${conversation.contact.id}`}
                        title={t("conversationDetail.viewContactDetails")}
                        className={clsx(
                          "break-words text-base font-semibold leading-snug tracking-tight text-ink-900 transition-colors hover:text-brand-600 dark:text-ink-50 dark:hover:text-brand-400",
                          isSplitLayout && "max-lg:text-sm",
                        )}
                      >
                        {conversation.contact.name}
                      </Link>
                      <span
                        className={clsx(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                          conversation.status === "OPEN" &&
                            "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200",
                          conversation.status === "PENDING" &&
                            "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200",
                          conversation.status === "RESOLVED" &&
                            "bg-ink-200 text-ink-700 dark:bg-white/10 dark:text-ink-200",
                        )}
                      >
                        {statusLabel(conversation.status)}
                      </span>
                      <ConversationPriorityBadge priority={conversation.priority} />
                      <WavoipConversationOnCallBadge conversationId={conversation.id} />
                      {conversation.activeVoiceCall?.provider === "wavoip" ? (
                        <WavoipForceEndCallButton
                          conversationId={conversation.id}
                          activeVoiceCall={conversation.activeVoiceCall}
                        />
                      ) : null}
                      {conversation.activeVoiceCall?.provider === "nvoip" ? (
                        <NvoipForceEndCallButton
                          conversationId={conversation.id}
                          activeVoiceCall={conversation.activeVoiceCall}
                        />
                      ) : null}
                      {conversation.activeVoiceCall?.agent?.id !== user?.id ? (
                        <ConversationVoiceCallListBadge activeVoiceCall={conversation.activeVoiceCall} />
                      ) : null}
                      {hasHumanAssignee &&
                      (conversation.status === "OPEN" || conversation.status === "PENDING") ? (
                        <span
                          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100"
                          title={`${conversation.assignedTo?.name ?? ""} · ${t("conversations.inAttendance")}`}
                        >
                          <Headset className="h-3 w-3 shrink-0" aria-hidden />
                          {isSplitLayout ? (
                            <span className="break-words font-semibold normal-case tracking-normal">
                              {conversation.assignedTo?.name}
                            </span>
                          ) : (
                            t("conversations.inAttendance")
                          )}
                        </span>
                      ) : conversation.awaitingHumanHandoff ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm ring-1 ring-red-700/30 dark:bg-red-600 dark:ring-red-500/40"
                          title={t("conversationDetail.awaitingHumanBanner")}
                        >
                          <Headset className="h-3 w-3 shrink-0" aria-hidden />
                          {t("conversationDetail.awaitingHumanBadge")}
                        </span>
                      ) : null}
                      {!emailWorkspaceMode ? (
                        <button
                          type="button"
                          className={clsx(
                            "inline-flex shrink-0 items-center justify-center rounded-lg p-1.5 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-white/10 dark:hover:text-ink-100",
                            messageSearchOpen && "bg-brand-50 text-brand-600 ring-2 ring-brand-400/60 dark:bg-brand-500/10 dark:text-brand-300",
                          )}
                          onClick={() => setMessageSearchOpen((open) => !open)}
                          title={t("conversationDetail.messageSearch.open")}
                          aria-label={t("conversationDetail.messageSearch.open")}
                        >
                          <Search className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>

                    <div
                      className={clsx(
                        "mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500 dark:text-ink-300",
                        isSplitLayout && "max-lg:mt-0.5 max-lg:gap-x-2 max-lg:gap-y-0.5 max-lg:text-[11px]",
                      )}
                    >
                      {isWebsiteInbox ? (
                        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>{t("conversationDetail.channelLabelWebsite")}</span>
                          <span className="text-ink-400 dark:text-ink-500">|</span>
                          <span className="inline-flex min-w-0 items-center gap-1">
                            <span className="truncate">{websiteSiteName}</span>
                            {websiteSiteUrl ? (
                              <a
                                href={websiteSiteUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex shrink-0 items-center justify-center rounded-md p-0.5 text-ink-500 transition hover:bg-ink-100 hover:text-brand-600 dark:text-ink-400 dark:hover:bg-white/10 dark:hover:text-brand-400"
                                title={websiteSiteUrl}
                                aria-label={websiteSiteUrl}
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : null}
                          </span>
                          <span className="text-ink-400 dark:text-ink-500">|</span>
                          <span className="truncate">{conversation.contact.name}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          <span className="truncate">{contactPhoneDisplay || "—"}</span>
                          {isWhatsappInbox ? (
                            <span
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/10 bg-white/5"
                              title="WhatsApp"
                              aria-hidden
                            >
                              <WhatsAppBrandIcon className="h-3.5 w-3.5" />
                            </span>
                          ) : null}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-2">
                        <span
                          className={clsx(
                            "h-1.5 w-1.5 rounded-full",
                            presenceRecent ? "bg-emerald-500" : "bg-ink-400 dark:bg-ink-600",
                          )}
                          aria-hidden
                        />
                        <span>{presenceRecent ? t("conversationDetail.presenceActive") : t("conversationDetail.presenceAway")}</span>
                      </span>
                      {conversation.team?.name ? (
                        <span className={clsx("inline-flex items-center gap-1", isSplitLayout && "max-lg:hidden")}>
                          <span className="text-ink-400 dark:text-ink-500">•</span>
                          <span>
                            {t("conversationDetail.team")}: {conversation.team.name}
                          </span>
                        </span>
                      ) : null}
                      {clientWaitLabel ? (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-200/90">
                          <span className="text-ink-400 dark:text-ink-500">•</span>
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {t("conversationDetail.waitingSince")} {clientWaitLabel}
                          </span>
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div
                    className={clsx(
                      "min-w-0 flex-[0_1_auto] self-start max-lg:hidden",
                      isSplitLayout
                        ? "max-w-[min(100%,54%)] overflow-x-auto overscroll-x-contain pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                        : "max-w-[min(100%,42rem)]",
                    )}
                  >
                    <div
                      className={clsx(
                        "flex w-max min-w-full gap-2",
                        isSplitLayout ? "flex-nowrap justify-end" : "flex-wrap justify-end",
                      )}
                    >
                    {!isWebsiteInbox && contactDialPhone ? (
                      <TelephonyCallButton
                        phone={contactDialPhone}
                        inboxId={conversation.inbox?.id}
                        conversationId={conversation.id}
                        contactId={conversation.contact.id}
                        activeVoiceCall={conversation.activeVoiceCall}
                        compact
                      />
                    ) : null}
                    {copilotEnabled ? (
                      <Link
                        to={`/ai-insights?conversation=${encodeURIComponent(conversation.id)}`}
                        title={t("conversationDetail.linkAiInsights")}
                        className={clsx(filledSoftBase, filledSoftSlate, actionBtnSize)}
                      >
                        <Brain className="h-4 w-4 shrink-0" />
                        {t("conversationDetail.linkAiInsights")}
                      </Link>
                    ) : null}
                    {agentBotTriageActive && hasNoHumanAssignee && !conversation.awaitingHumanHandoff ? (
                      <span
                        className={clsx(filledSoftBase, filledSoftViolet, actionBtnSize)}
                        title={t("conversationDetail.botTriageBanner")}
                      >
                        <Bot className="h-3.5 w-3.5" />
                        {t("conversationDetail.botInAttendance")}
                      </span>
                    ) : null}
                    {canStartAttendance ? (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => {
                          if (user?.id) void applyStatus("OPEN", { assignedToId: user.id });
                        }}
                        title={t("conversationDetail.startAttendanceHint")}
                        className={clsx(filledSoftBase, filledSoftEmerald, actionBtnSize)}
                      >
                        <Headset className="h-3.5 w-3.5" />
                        {t("conversationDetail.startAttendance")}
                      </button>
                    ) : null}
                    {canShowTransfer ? (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={openTransferModal}
                        className={clsx(filledSoftBase, filledSoftSlate, actionBtnSize)}
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        {t("conversationDetail.transferOpen")}
                      </button>
                    ) : null}
                    {funnelEnabled ? (
                      <Link
                        to="/crm"
                        className={clsx(filledSoftBase, filledSoftSlate, actionBtnSize)}
                      >
                        <Kanban className="h-3.5 w-3.5" />
                        {t("conversationDetail.actionMoveFunnel")}
                      </Link>
                    ) : null}
                    {showTransferToBot ? (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => void applyStatus("PENDING", { assignedToId: null })}
                        className={clsx(filledSoftBase, filledSoftViolet, actionBtnSize)}
                      >
                        <Bot className="h-3.5 w-3.5" />
                        {t("conversationDetail.transferToBot")}
                      </button>
                    ) : null}
                    {conversation.status === "OPEN" && !agentBotTriageActive ? (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => void applyStatus("PENDING")}
                        className={clsx(filledSoftBase, filledSoftAmber, actionBtnSize)}
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        {t("conversationDetail.setPending")}
                      </button>
                    ) : null}
                    {canResolve ? (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => openResolveModal(null)}
                        className={clsx(
                          filledSoftBase,
                          "bg-brand-500 text-white hover:bg-brand-600 dark:bg-brand-600 dark:hover:bg-brand-500",
                          actionBtnSize,
                        )}
                      >
                        <CheckCircle className="h-3.5 w-3.5" />
                        {t("conversationDetail.finalize")}
                      </button>
                    ) : null}
                    {conversation.status === "RESOLVED" ? (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => void applyStatus("OPEN")}
                        className={clsx(filledSoftBase, filledSoftSlate, actionBtnSize)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t("conversationDetail.reopen")}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={clsx(filledSoftBase, filledSoftSlate, "p-2 xl:hidden")}
                      onClick={() => setCrmMobileOpen(true)}
                      aria-label={t("conversationDetail.crmDrawerToggle")}
                    >
                      <LayoutGrid className="h-5 w-5" />
                    </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div>

          {(isEmailInbox && !emailWorkspaceMode) ||
          isOutsideWindow ||
          contactIsBlocked ? (
          <div
            className={clsx(
              "flex flex-wrap items-center gap-1.5 border-t border-ink-100/80 dark:border-soft-border",
              isSplitLayout
                ? "px-2.5 pb-2.5 pt-2 lg:px-3"
                : "mt-3 gap-2 px-3 pb-3 pt-3 lg:mt-4 lg:border-t-0 lg:pt-0 lg:px-5",
            )}
          >
            {isEmailInbox && !emailWorkspaceMode ? (
              <div className="flex w-full items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-100">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                {t("conversationDetail.emailComposerBanner")}
              </div>
            ) : null}
            {isOutsideWindow ? (
              <div className="flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" />
                {t("conversationDetail.outsideWindow")}
              </div>
            ) : null}
            {contactIsBlocked ? (
              <div
                className="flex items-center gap-1 rounded-lg bg-red-100 px-2.5 py-1.5 text-[11px] font-medium text-red-900 dark:bg-red-950/50 dark:text-red-200"
                title={t("conversationDetail.contactBlockedHint")}
              >
                <ShieldBan className="h-3.5 w-3.5" />
                {t("conversationDetail.contactBlocked")}
              </div>
            ) : null}
          </div>
          ) : null}
        </motion.div>
        ) : null}

        {conversation && !emailWorkspaceMode ? (
          <ConversationMessageSearchPanel
            conversationId={conversation.id}
            open={messageSearchOpen}
            onClose={() => {
              setMessageSearchOpen(false);
              setHighlightedMessageId(null);
              setMessageSearchQuery("");
            }}
            onJumpToResult={jumpToSearchResult}
            dateLocale={dateLocale}
          />
        ) : null}

        {flowError && (
          <div className="border-b border-red-200/80 bg-red-50/95 px-5 py-2.5 text-center text-sm text-red-700 backdrop-blur-sm dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300">
            {flowError}
          </div>
        )}

        {conversation.awaitingHumanHandoff && !hasHumanAssignee ? (
          <ConversationDismissibleBanner
            scope="conversation"
            conversationId={conversation.id}
            bannerKey="awaiting_human"
            variant="danger"
            strip
            icon={<Headset className="h-4 w-4 text-red-600 dark:text-red-300" />}
          >
            {t("conversationDetail.awaitingHumanBanner")}
          </ConversationDismissibleBanner>
        ) : null}
        {inBotQueueOnly ? (
          <ConversationDismissibleBanner
            scope="conversation"
            conversationId={conversation.id}
            bannerKey="bot_triage"
            variant="violet"
            strip
            icon={<Bot className="h-4 w-4 text-violet-600 dark:text-violet-300" />}
          >
            {t("conversationDetail.botTriageBanner")}
          </ConversationDismissibleBanner>
        ) : null}

        {conversation.leadOwnerConflict ? (
          <div
            className="shrink-0 border-b border-amber-200/80 bg-amber-50/95 px-4 py-3 backdrop-blur-sm dark:border-amber-900/50 dark:bg-amber-950/40 sm:px-5"
            role="region"
            aria-label={t("conversationDetail.leadOwnerBannerTitle")}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                    <User className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                      {t("conversationDetail.leadOwnerBannerTitle")}
                    </p>
                    <p className="mt-1 text-sm text-amber-900/90 dark:text-amber-200/90">
                      {t("conversationDetail.leadOwnerBannerBody")
                        .replace("{agent}", conversation.leadOwnerConflict.originalAgent.name)
                        .replace(
                          "{date}",
                          format(new Date(conversation.leadOwnerConflict.savedAt), "PPp", {
                            locale: dateLocale,
                          }),
                        )
                        .replace("{leadType}", conversation.leadOwnerConflict.leadType.name)}
                    </p>
                    {conversation.leadOwnerConflict.closureReason ? (
                      <p className="mt-1 text-xs text-amber-800/85 dark:text-amber-300/85">
                        {t("conversationDetail.leadOwnerBannerReason").replace(
                          "{reason}",
                          conversation.leadOwnerConflict.closureReason,
                        )}
                      </p>
                    ) : null}
                    {conversation.leadOwnerConflict.closureValue != null &&
                    conversation.leadOwnerConflict.closureValue > 0 ? (
                      <p className="mt-0.5 text-xs text-amber-800/85 dark:text-amber-300/85">
                        {t("conversationDetail.leadOwnerBannerValue").replace(
                          "{value}",
                          fmtMoney(conversation.leadOwnerConflict.closureValue),
                        )}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                <button
                  type="button"
                  disabled={leadOwnerDecisionBusy}
                  onClick={() => void submitLeadOwnerDecision("transfer")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50 dark:bg-amber-600 dark:hover:bg-amber-500"
                >
                  {leadOwnerDecisionBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                  )}
                  {t("conversationDetail.leadOwnerTransfer")}
                </button>
                <button
                  type="button"
                  disabled={leadOwnerDecisionBusy}
                  onClick={() => void submitLeadOwnerDecision("proceed")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100 dark:hover:bg-amber-900/40"
                >
                  {t("conversationDetail.leadOwnerProceed")}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <div
          className={clsx(
            "relative min-h-0 flex-1",
            chatWallpaper.enabled && "isolate bg-ink-50 dark:bg-[#0F1420]",
          )}
        >
          {chatWallpaper.enabled ? (
            <ChatWallpaperLayer
              opacity={chatWallpaper.opacity}
              pattern={chatWallpaper.pattern}
              mode={chatWallpaperDark ? "dark" : "light"}
            />
          ) : null}
        <div
          ref={messagesViewportRef}
          onScroll={onMessagesViewportScroll}
          className={clsx(
            "relative z-[1] h-full min-h-0 overflow-auto overflow-x-hidden",
            emailWorkspaceMode
              ? clsx("px-3 py-4 sm:px-5", !chatWallpaper.enabled && "bg-ink-50 dark:bg-[#0F1420]")
              : "px-3 py-4 sm:px-5 xl:pr-14",
          )}
        >
          {!emailWorkspaceMode ? (
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(148,163,184,0.12)_0%,_transparent_55%)] dark:bg-[radial-gradient(ellipse_110%_55%_at_50%_0%,rgba(255,255,255,0.04),transparent_60%)]" />
          ) : (
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(148,163,184,0.12)_0%,_transparent_55%)] dark:bg-[radial-gradient(ellipse_110%_55%_at_50%_0%,rgba(255,255,255,0.04),transparent_60%)]" />
          )}
          <div className={clsx("relative flex w-full min-w-0 flex-col gap-3")}>
            {loadingOlderMessages ? (
              <div
                className="flex justify-center py-3"
                role="status"
                aria-label={t("conversationDetail.loadingOlderMessages")}
              >
                <div
                  className="h-6 w-6 animate-spin rounded-full border-[3px] border-brand-500/20 border-t-brand-500 dark:border-brand-400/25 dark:border-t-brand-400"
                  aria-hidden
                />
              </div>
            ) : null}
            {conversationChatFeed.map((feedItem, feedIndex) => {
              if (feedItem.kind === "handoff") {
                return (
                  <ConversationTransferSystemEvent
                    key={`handoff-${feedItem.eventId}`}
                    occurredAt={new Date(feedItem.at).toISOString()}
                    payload={feedItem.payload}
                    contactName={conversation.contact.name}
                    actorName={feedItem.actorName}
                    showDateSeparator={shouldShowChatDaySeparator(conversationChatFeed, feedIndex, (at) =>
                      format(new Date(at), "yyyy-MM-dd"),
                    )}
                  />
                );
              }

              const i = feedItem.messageIndex;
              const list = conversation.messages ?? [];
              const msg = list[i];
              if (!msg) return null;
              const groupedPrev = messageGroupedWithPrevious(list, i);
              const isNew =
                !isOptimisticOutboundMessageId(msg.id) && !seenMessageIds.current.has(msg.id);
              if (isNew) seenMessageIds.current.add(msg.id);
              if (isOptimisticOutboundMessageId(msg.id)) {
                seenMessageIds.current.add(msg.id);
              }
              const showAvatar = !groupedPrev;
              const inbound = msg.direction === "INBOUND";
              const blockSpacing = !groupedPrev && i > 0 ? "mt-3" : "";
              const isHighlighted = highlightedMessageId === msg.id;
              const audioTranscriptionText =
                msg.type === "AUDIO" ? parseAudioTranscriptionBody(msg.body) : null;
              const displayBody =
                isEmailInbox && msg.type === "TEXT"
                  ? emailMessageContent(msg.body)
                  : audioTranscriptionText
                    ? ""
                    : msg.body?.trim() || "";
              const messageEmailSubject =
                isEmailInbox && msg.type === "TEXT" ? emailSubjectFromBody(msg.body) : null;
              const hasRenderableBody =
                Boolean(displayBody && msg.type !== "DOCUMENT" && msg.type !== "IMAGE") ||
                Boolean(messageEmailSubject) ||
                msg.type === "IMAGE" ||
                msg.type === "DOCUMENT" ||
                msg.type === "VIDEO" ||
                msg.type === "AUDIO";
              if (isEmailInbox && msg.type === "TEXT" && !hasRenderableBody) return null;

              const outboundActorLabel = outboundMessageActorLabel(msg, conversationBotName);
              const messageReactions = normalizeConversationMessageReactions(msg.reactions, user?.id);
              const canReactToMessage = whatsappReactionsEnabled && !msg.isPrivate;
              const canReplyToMessage = whatsappReplyEnabled && !msg.isPrivate;
              const showMessageReactions = messageReactions.length > 0 || canReactToMessage;
              const messageReply = normalizeConversationMessageReply(msg, contactDisplayName);
              const showMessageActions = canReplyToMessage || showMessageReactions;

              const avatarCol = (
                <div className="flex w-8 shrink-0 flex-col justify-end pb-1">
                  {showAvatar ? (
                    inbound ? (
                      <ContactAvatar
                        contactId={conversation.contact.id}
                        name={conversation.contact.name}
                        profilePictureUrl={conversation.contact.profilePictureUrl}
                        hasAvatar={conversation.contact.hasAvatar}
                        thumbnail={conversation.contact.thumbnail}
                        variant="message"
                        useBrandGradient={isEmailInbox}
                      />
                    ) : (
                      <div
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500 text-[10px] font-bold text-white shadow-sm"
                        title={outboundActorLabel}
                      >
                        {outboundActorLabel.charAt(0).toUpperCase()}
                      </div>
                    )
                  ) : (
                    <span className="block h-8 w-8" aria-hidden />
                  )}
                </div>
              );

              const bubble = (
                <div
                  className={clsx(
                    "crm-bubble relative min-w-0",
                    msg.type === "IMAGE" && msg.mediaUrl ? "crm-bubble--media p-1" : "p-4",
                    emailWorkspaceMode && isEmailInbox && msg.type === "TEXT" && "email-workspace-msg",
                    emailWorkspaceMode && isEmailInbox && msg.type === "TEXT" && inbound && "email-workspace-msg-in",
                    emailWorkspaceMode && isEmailInbox && msg.type === "TEXT" && !inbound && "email-workspace-msg-out",
                    emailWorkspaceMode
                      ? isEmailInbox && msg.type === "TEXT"
                        ? "w-full min-w-0 flex-1 max-w-none"
                        : "max-w-[min(calc(100%-2.5rem),48rem)]"
                      : "max-w-[min(calc(100%-2.5rem),28rem)] max-lg:max-w-[min(85%,28rem)]",
                    isNew && "crm-bubble-unread",
                    isHighlighted && "ring-2 ring-amber-400/80 ring-offset-2 ring-offset-white dark:ring-offset-[#151826]",
                    msg.isPrivate
                      ? "crm-bubble-private border border-amber-300/45 dark:border-amber-500/35"
                      : inbound
                        ? "crm-bubble-in border border-ink-200/60 dark:border-soft-border"
                        : "crm-bubble-out border border-brand-500/25 dark:border-brand-400/30",
                  )}
                >
                  {msg.direction === "OUTBOUND" && msg.actorUser?.showAgentNameInChat ? (
                    <p
                      className={clsx(
                        msg.isPrivate
                          ? "mb-1.5 text-xs font-semibold text-amber-900/90 dark:text-amber-100/95"
                          : "crm-bubble-agent-name",
                      )}
                    >
                      {msg.actorUser.displayName?.trim() || msg.actorUser.name}
                    </p>
                  ) : null}
                  {msg.isPrivate ? (
                    <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                      <Lock className="h-3 w-3" />
                      {t("conversationDetail.internalNoteLabel")}
                    </p>
                  ) : null}
                  {isEmailInbox && !msg.isPrivate ? (
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span
                        className={clsx(
                          "inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                          inbound
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                            : "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200",
                        )}
                      >
                        {inbound
                          ? t("inboxesPage.emailWorkspace.directionReceived")
                          : t("inboxesPage.emailWorkspace.directionSent")}
                      </span>
                      {messageEmailSubject ? (
                        <span className="min-w-0 truncate text-[11px] font-medium text-ink-500 dark:text-ink-500">
                          {messageEmailSubject}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {messageReply ? (
                    <ConversationMessageReplyQuote
                      reply={messageReply}
                      inbound={inbound}
                      onJumpToOriginal={
                        messageReply.available && messageReply.id ? jumpToReplyMessage : undefined
                      }
                    />
                  ) : null}
                  {msg.type === "IMAGE" && msg.mediaUrl ? (
                    <>
                      <ChatImageThumbnail
                        src={msg.mediaUrl}
                        alt=""
                        outbound={msg.direction === "OUTBOUND" && !msg.isPrivate}
                        onOpen={() => setLightboxSrc(msg.mediaUrl!)}
                      />
                      {msg.body?.trim() && parseImageTranscriptionBody(msg.body) ? (
                        <ImageTranscriptionBlock
                          body={msg.body}
                          outbound={msg.direction === "OUTBOUND" && !msg.isPrivate}
                        />
                      ) : msg.body?.trim() ? (
                        <p className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{msg.body}</p>
                      ) : null}
                    </>
                  ) : null}
                  {msg.type === "DOCUMENT" && msg.mediaUrl ? (
                    <DocumentAttachmentCard
                      href={msg.mediaUrl}
                      body={msg.body}
                      downloadLabel={t("conversationDetail.downloadAttachment")}
                      inbound={inbound}
                    />
                  ) : null}
                  {displayBody && msg.type !== "DOCUMENT" && msg.type !== "IMAGE" && msg.type !== "AUDIO" ? (
                    isEmailInbox && msg.type === "TEXT" ? (
                      <EmailMessageBody body={msg.body} />
                    ) : isHighlighted && messageSearchQuery ? (
                      <MessageTextWithHighlight
                        text={displayBody}
                        query={messageSearchQuery}
                        className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                      />
                    ) : (
                      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{displayBody}</p>
                    )
                  ) : null}
                  {msg.type === "DOCUMENT" && msg.mediaUrl && msg.body?.trim() && isLikelyDocumentCaption(msg.body) ? (
                    <p className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {msg.body}
                    </p>
                  ) : null}
                  {msg.type === "VIDEO" && msg.mediaUrl && (
                    <video
                      src={msg.mediaUrl}
                      controls
                      className="mt-1 max-h-64 w-full max-w-md rounded-lg"
                      preload="metadata"
                    />
                  )}
                  {msg.type === "AUDIO" && msg.mediaUrl && (
                    <>
                      <ChatAudioPlayer
                        key={`${msg.id}-${msg.mediaUrl}`}
                        src={msg.mediaUrl}
                        outbound={msg.direction === "OUTBOUND" && !msg.isPrivate}
                      />
                      {audioTranscriptionText ? (
                        <AudioTranscriptionBlock
                          text={audioTranscriptionText}
                          outbound={msg.direction === "OUTBOUND" && !msg.isPrivate}
                        />
                      ) : msg.body?.trim() ? (
                        <p className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                          {msg.body}
                        </p>
                      ) : null}
                    </>
                  )}
                  <div className="crm-bubble-meta mt-1.5 flex items-center justify-end gap-1 tabular-nums">
                    {msg.channel === "WEBCHAT" ? (
                      <span
                        className="mr-0.5 inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wide opacity-70"
                        title={t("conversationDetail.webchatBadgeTitle")}
                      >
                        <Globe className="h-3 w-3" aria-hidden />
                        {t("conversationDetail.webchatBadge")}
                      </span>
                    ) : null}
                    <span>{format(new Date(msg.sentAt), "HH:mm")}</span>
                    {msg.direction === "OUTBOUND" && !msg.isPrivate && (
                      <span className="inline-flex items-center" title={msg.status === "FAILED" ? undefined : msg.status}>
                        {msg.status === "FAILED" ? (
                          <MessageFailedDeliveryHint providerError={msg.providerError} />
                        ) : msg.status === "READ" ? (
                          <CheckCheck className="crm-bubble-read-status is-read h-[18px] w-[18px]" aria-hidden />
                        ) : msg.status === "DELIVERED" ? (
                          <CheckCheck className="crm-bubble-read-status is-delivered h-[18px] w-[18px]" aria-hidden />
                        ) : (
                          <Check className="crm-bubble-read-status is-sent h-[18px] w-[18px]" aria-hidden />
                        )}
                      </span>
                    )}
                  </div>
                </div>
              );

              const messageRowKey = isOptimisticOutboundMessageId(msg.id)
                ? msg.id
                : (outboundMessageRowKeyRef.current.get(msg.id) ?? msg.id);

              return (
                <div
                  key={messageRowKey}
                  id={`conversation-message-${msg.id}`}
                  className={clsx("group", blockSpacing)}
                >
                  <motion.div
                    className={clsx(
                      "flex w-full min-w-0 gap-3",
                      emailWorkspaceMode && msg.type === "TEXT" ? "items-stretch" : "",
                      inbound ? "justify-start" : "justify-end",
                    )}
                    initial={isNew ? { opacity: 0, y: 6 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: isNew ? Math.min(i * 0.02, 0.25) : 0,
                      ease: "easeOut",
                    }}
                  >
                    {inbound ? (
                      <>
                        {!emailWorkspaceMode ? avatarCol : null}
                        {bubble}
                      </>
                    ) : (
                      <>
                        {bubble}
                        {!emailWorkspaceMode ? avatarCol : null}
                      </>
                    )}
                  </motion.div>
                  {showMessageActions ? (
                    <div
                      className={clsx(
                        "flex items-center gap-1",
                        !emailWorkspaceMode && (inbound ? "ml-11 justify-start" : "mr-11 justify-end"),
                        emailWorkspaceMode && (inbound ? "justify-start" : "justify-end"),
                      )}
                    >
                      {canReplyToMessage ? (
                        <button
                          type="button"
                          title={t("conversationDetail.replyToMessage")}
                          onClick={() => startReplyToMessage(msg)}
                          className={clsx(
                            "inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-medium text-ink-500 transition hover:bg-ink-100 dark:hover:bg-ink-800",
                            "opacity-0 group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100",
                          )}
                        >
                          <Reply className="h-3.5 w-3.5" />
                          {t("conversationDetail.replyAction")}
                        </button>
                      ) : null}
                      {showMessageReactions ? (
                        <ConversationMessageReactions
                          messageId={msg.id}
                          reactions={messageReactions}
                          inbound={inbound}
                          canReact={canReactToMessage}
                          onToggleReaction={toggleMessageReaction}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {agentBotTyping ? (
              <motion.div
                className="mb-2 mt-2 flex w-full justify-end gap-3"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <BotTypingIndicator botName={agentBotTyping.botName} />
                {!emailWorkspaceMode ? <span className="block h-8 w-8 shrink-0" aria-hidden /> : null}
              </motion.div>
            ) : null}
            {attachBusy ? (
              <motion.div
                className="mb-2 mt-2 flex w-full justify-end gap-2"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
              >
                <div className="crm-bubble crm-bubble-out rounded-[16px] border border-brand-500/25 p-4 dark:border-brand-400/30">
                  <div className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500 [animation-delay:-0.2s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500 [animation-delay:-0.1s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500" />
                    <span className="ml-2 text-xs font-medium text-brand-800 dark:text-brand-200">
                      {attachBusy
                        ? t("conversationDetail.sendingImage")
                        : t("conversationDetail.sendingMessage")}
                    </span>
                  </div>
                </div>
              </motion.div>
            ) : null}
            <div ref={messagesEndRef} />
          </div>
        </div>
          {!isEmailLayout ? (
            <ConversationScrollToLatestButton
              visible={showScrollToLatest}
              label={t("conversationDetail.scrollToLatest")}
              onClick={scrollToLatestMessages}
            />
          ) : null}
        </div>

        <motion.div
          className={clsx(
            "w-full min-w-0 shrink-0 border-t border-ink-200/80 dark:border-soft-border-muted",
            emailWorkspaceMode
              ? "bg-[#f8fafc] px-4 py-3 dark:bg-[#1B2230]"
              : "bg-ink-50/80 px-3 py-2.5 dark:bg-[#151826]/80 max-lg:px-2 max-lg:py-2 max-lg:pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4",
          )}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08, ease: "easeOut" }}
        >
          <form onSubmit={handleSend} className="w-full min-w-0 max-lg:[&_.composer-tab]:px-2 max-lg:[&_.composer-tab]:py-2 max-lg:[&_.composer-toolbar]:px-1.5 max-lg:[&_.composer-toolbar]:py-1.5">
            {imageSentNotice ? (
              <p className="mb-2 text-center text-xs text-ink-500 dark:text-ink-400">
                {t("conversationDetail.imageSentToContact")}
              </p>
            ) : null}
            {replyingTo && !privateNote ? (
              <ConversationComposerReplyPreview
                reply={replyingTo.preview}
                onCancel={() => setReplyingTo(null)}
              />
            ) : null}
            {showCannedPicker ? (
              <div
                ref={cannedPanelRef}
                className="mb-2 max-h-52 w-full max-w-md overflow-y-auto rounded-xl border border-ink-200 bg-white py-1 shadow-lg dark:border-ink-600 dark:bg-ink-800"
                role="listbox"
                aria-label={t("conversationDetail.cannedResponses")}
              >
                {cannedPickerList!.map((cr) => (
                  <button
                    key={cr.id}
                    type="button"
                    role="option"
                    className="w-full px-3 py-2 text-left text-xs text-ink-800 hover:bg-ink-50 dark:text-ink-100 dark:hover:bg-ink-700"
                    onClick={() => applyCannedResponse(cr)}
                  >
                    <span className="font-mono font-semibold text-brand-700 dark:text-brand-300">/{cr.shortcut}</span>
                    <span className="mt-0.5 line-clamp-2 block text-[11px] font-normal text-ink-500 dark:text-ink-400">
                      {cr.content}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
            <div
              className={clsx(
                "composer-shell composer-shell-mobile",
                emailWorkspaceMode && "dark:border-soft-border",
              )}
            >
              <div className="border-b border-ink-100/80 px-3 py-2 dark:border-soft-border-muted lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileMessageTypeOpen(true)}
                  disabled={recording || !!voicePreview}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-ink-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700 dark:border-soft-border dark:bg-white/5 dark:text-ink-200"
                >
                  {privateNote
                    ? t("conversationDetail.composerPrivateTab")
                    : isEmailInbox
                      ? t("conversationDetail.composerEmailTab")
                      : t("conversationDetail.composerReplyTab")}
                  <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                </button>
              </div>
              <div className="composer-header hidden lg:flex">
                <div className="flex min-w-0 flex-1 items-center gap-0">
                  <button
                    type="button"
                    onClick={() => setPrivateNote(false)}
                    className={clsx(
                      "composer-tab",
                      !privateNote && "composer-tab-active",
                    )}
                  >
                    {isEmailInbox ? t("conversationDetail.composerEmailTab") : t("conversationDetail.composerReplyTab")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrivateNote(true)}
                    className={clsx(
                      "composer-tab inline-flex items-center gap-1",
                      privateNote && "composer-tab-active",
                    )}
                  >
                    <Lock className="h-3 w-3 opacity-70" />
                    {t("conversationDetail.composerPrivateTab")}
                  </button>
                </div>
                <div className="composer-header-actions pl-1">
                  {copilotEnabled ? (
                    <motion.button
                      type="button"
                      disabled={
                        (isOutsideWindow && !privateNote) ||
                        (contactIsBlocked && !privateNote) ||
                        recording ||
                        sending ||
                        !!voicePreview ||
                        suggestReplyBusy ||
                        privateNote
                      }
                      onClick={() => void handleAiSuggestReply()}
                      title={suggestReplyBusy ? t("conversationDetail.generateReplyBusy") : t("conversationDetail.generateReply")}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 disabled:opacity-40 dark:border-violet-800/50 dark:bg-violet-950/60 dark:text-violet-200 dark:hover:bg-violet-900/50"
                      whileTap={{ scale: 0.94 }}
                    >
                      {suggestReplyBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                    </motion.button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setComposerExpanded((e) => !e)}
                    disabled={!!voicePreview || recording}
                    className="hidden h-8 w-8 items-center justify-center rounded-md border border-ink-200 bg-white text-ink-500 hover:bg-ink-50 disabled:opacity-40 dark:border-soft-border dark:bg-white/5 dark:text-ink-400 dark:hover:bg-white/10 lg:flex"
                    title={composerExpanded ? t("conversationDetail.composerCollapse") : t("conversationDetail.composerExpand")}
                  >
                    {composerExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <div className="min-w-0 px-3 pb-1 pt-2">
                {privateNote ? (
                  <p className="mb-2 hidden text-xs text-ink-500 dark:text-ink-400 lg:block">{t("conversationDetail.privateNoteHint")}</p>
                ) : copilotEnabled && pilotFlags?.openAiConfigured === false ? (
                  <p className="mb-2 hidden text-[11px] text-ink-500 dark:text-ink-400 lg:block">{t("conversationDetail.composerAiHint")}</p>
                ) : null}
                {!privateNote && !(user?.messageSignature?.trim()) ? (
                  <div className="mb-2 hidden lg:block">
                    <ConversationDismissibleBanner
                      scope="user"
                      bannerKey="composer_signature"
                      variant="info"
                    >
                      {t("conversationDetail.composerSignatureBanner")}{" "}
                      <Link to="/profile" className="font-semibold text-brand-600 underline hover:text-brand-500 dark:text-brand-400">
                        {t("conversationDetail.composerSignatureLink")}
                      </Link>
                    </ConversationDismissibleBanner>
                  </div>
                ) : null}

                {recording ? (
                  <VoiceRecordingPanel seconds={recordingSeconds} onStop={() => void handleVoiceToggle()} />
                ) : voicePreview && voicePreviewUrl ? (
                  <VoicePreviewPanel
                    previewUrl={voicePreviewUrl}
                    busy={voiceBusy}
                    sendDisabled={(isOutsideWindow && !privateNote) || (contactIsBlocked && !privateNote)}
                    onDiscard={() => setVoicePreview(null)}
                    onSend={() => void sendVoiceFromPreview()}
                  />
                ) : (
                  <>
                    {isOutsideWindow && isWaba && !privateNote ? (
                      <p className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-100">
                        {t("conversationDetail.outsideWindowTemplateHint")}
                      </p>
                    ) : null}
                    {contactIsBlocked && !privateNote ? (
                      <p className="mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-950 dark:text-red-100">
                        {t("conversationDetail.contactBlockedBanner")}
                      </p>
                    ) : null}
                    {isEmailInbox && !privateNote ? (
                      <div className="mb-2 space-y-2">
                        <EmailRecipientFields
                          value={emailRecipients}
                          onChange={setEmailRecipients}
                          density="compact"
                          toRequired={false}
                          disabled={sending || attachBusy}
                        />
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-ink-500">
                            {t("conversationDetail.emailSubjectLabel")}
                          </span>
                          <input
                            value={emailSubject}
                            onChange={(e) => setEmailSubject(e.target.value)}
                            className="input-field text-sm"
                            placeholder={t("conversationDetail.emailSubjectPlaceholder")}
                          />
                        </label>
                      </div>
                    ) : null}
                    <div className="flex items-end gap-2">
                      <textarea
                        ref={composerTextareaRef}
                        value={newMessage}
                        onChange={(e) => onComposerChange(e.target.value)}
                        onPaste={() => {
                          requestAnimationFrame(() => resizeComposerTextarea());
                        }}
                        onKeyDown={composerKeyDown}
                        rows={1}
                        placeholder={
                          privateNote
                            ? t("conversationDetail.privateNotePlaceholder")
                            : isEmailInbox
                              ? t("conversationDetail.emailBodyPlaceholder")
                              : isOutsideWindow
                                ? t("conversationDetail.placeholderTemplate")
                                : t("conversationDetail.placeholderNormal")
                        }
                        disabled={((isOutsideWindow || contactIsBlocked) && !privateNote) || recording}
                        className="touch-target-compact min-w-0 flex-1 resize-none overflow-hidden rounded-lg border border-transparent bg-transparent px-1 py-1 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-400/40 focus:outline-none focus:ring-1 focus:ring-brand-500/20 disabled:text-ink-400 dark:text-ink-50 dark:placeholder:text-ink-500 dark:focus:ring-brand-400/25 dark:disabled:text-ink-500 max-lg:min-h-[2.5rem] max-lg:py-1.5 max-lg:text-base"
                        style={{ minHeight: isMobileLayout ? "2.5rem" : "4.75rem" }}
                      />
                      <motion.button
                        type="submit"
                        disabled={
                          sending ||
                          !newMessage.trim() ||
                          ((isOutsideWindow || contactIsBlocked) && !privateNote) ||
                          attachBusy ||
                          !!voicePreview ||
                          recording
                        }
                        className="composer-mobile-send lg:hidden"
                        whileTap={{ scale: 0.94 }}
                        aria-label={t("conversationDetail.composerSend")}
                      >
                        <Send className="h-5 w-5" />
                      </motion.button>
                    </div>
                    <p className="mt-1 hidden text-[11px] leading-relaxed text-ink-400 dark:text-ink-500 lg:block">
                      {readSendShortcutPref() === "mod_enter"
                        ? t("conversationDetail.composerShortcutModEnter")
                        : t("conversationDetail.composerShortcutEnter")}
                    </p>
                  </>
                )}
              </div>

              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={onImageInputChange}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept={
                  isEmailInbox
                    ? "image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,video/mp4,video/webm"
                    : ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                }
                className="hidden"
                onChange={onFileInputChange}
              />

              <div className="composer-toolbar justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-0.5">
                  {cannedResponses.length > 0 ? (
                    <div className="relative hidden lg:block" ref={cannedWrapRef}>
                      <motion.button
                        type="button"
                        disabled={recording || !!voicePreview || ((isOutsideWindow || contactIsBlocked) && !privateNote)}
                        onClick={() => {
                          setCannedMenuOpen((o) => !o);
                          setTemplatePickerOpen(false);
                          setEmojiOpen(false);
                        }}
                        title={t("conversationDetail.cannedResponses")}
                        className="composer-tool-btn"
                        whileTap={{ scale: 0.94 }}
                        aria-expanded={showCannedPicker}
                      >
                        <MessageSquare className="h-4 w-4" />
                      </motion.button>
                    </div>
                  ) : null}
                  {messageTemplates.length > 0 ? (
                    <div className="relative hidden lg:block" ref={templateWrapRef}>
                      <motion.button
                        type="button"
                        disabled={recording || !!voicePreview || (!isWaba && (isOutsideWindow || contactIsBlocked) && !privateNote)}
                        onClick={() => {
                          setTemplatePickerOpen(true);
                          setCannedMenuOpen(false);
                          setEmojiOpen(false);
                        }}
                        title={t("conversationDetail.templates")}
                        className="composer-tool-btn"
                        whileTap={{ scale: 0.94 }}
                      >
                        <FileText className="h-4 w-4" />
                      </motion.button>
                    </div>
                  ) : null}
                  <div className="relative" ref={emojiWrapRef}>
                    <motion.button
                      type="button"
                      disabled={recording || !!voicePreview || ((isOutsideWindow || contactIsBlocked) && !privateNote)}
                      onClick={() => {
                        setEmojiOpen((o) => !o);
                        setTemplatePickerOpen(false);
                      }}
                      title={t("conversationDetail.emoji")}
                      className="composer-tool-btn"
                      whileTap={{ scale: 0.94 }}
                    >
                      <Smile className="h-4 w-4" />
                    </motion.button>
                    <EmojiPickerPopover
                      open={emojiOpen}
                      anchorRef={emojiWrapRef}
                      panelRef={emojiPickerPanelRef}
                      onSelect={(em) => {
                        insertTextAtSelection(composerTextareaRef.current, newMessage, em, setNewMessage);
                        setEmojiOpen(false);
                      }}
                      categoryLabel={(id: EmojiCategoryId) => t(`common.emojiCategory.${id}`)}
                    />
                  </div>
                  {(evolutionRichChat || isEmailInbox) ? (
                    <>
                      <motion.button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        disabled={
                          attachBusy ||
                          (!privateNote && (isOutsideWindow || contactIsBlocked) && !isEmailInbox) ||
                          recording ||
                          !!voicePreview
                        }
                        title={t("conversationDetail.attachImage")}
                        className="composer-tool-btn"
                        whileTap={{ scale: 0.92 }}
                      >
                        <ImagePlus className="h-4 w-4" />
                      </motion.button>
                      <motion.button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={
                          attachBusy ||
                          (!privateNote && (isOutsideWindow || contactIsBlocked) && !isEmailInbox) ||
                          recording ||
                          !!voicePreview
                        }
                        title={t("conversationDetail.attachFile")}
                        className="composer-tool-btn"
                        whileTap={{ scale: 0.92 }}
                      >
                        <Paperclip className="h-4 w-4" />
                      </motion.button>
                    </>
                  ) : null}
                  {!emailWorkspaceMode ? (
                  <motion.button
                    type="button"
                    onClick={() => void handleVoiceToggle()}
                    disabled={((isOutsideWindow || contactIsBlocked) && !privateNote) || voiceBusy || sending || attachBusy}
                    title={recording ? t("conversationDetail.stopRecording") : t("conversationDetail.recordVoice")}
                    className={clsx(
                      "flex h-9 w-9 items-center justify-center rounded-lg transition-colors disabled:opacity-40 max-lg:h-10 max-lg:w-10",
                      recording
                        ? "bg-red-500 text-white shadow-md shadow-red-500/30 ring-2 ring-red-300/60 hover:bg-red-600 dark:ring-red-800/50"
                        : "text-ink-600 hover:bg-ink-200/80 dark:text-ink-300 dark:hover:bg-ink-800",
                    )}
                    whileTap={{ scale: 0.92 }}
                    aria-pressed={recording}
                  >
                    {recording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4 w-4" />}
                  </motion.button>
                  ) : null}
                  {copilotEnabled ? (
                    <motion.button
                      type="button"
                      disabled={
                        (isOutsideWindow && !privateNote) ||
                        (contactIsBlocked && !privateNote) ||
                        recording ||
                        sending ||
                        !!voicePreview ||
                        suggestReplyBusy ||
                        privateNote
                      }
                      onClick={() => void handleAiSuggestReply()}
                      title={suggestReplyBusy ? t("conversationDetail.generateReplyBusy") : t("conversationDetail.generateReply")}
                      className="composer-tool-btn lg:hidden"
                      whileTap={{ scale: 0.94 }}
                      aria-label={t("conversationDetail.generateReply")}
                    >
                      {suggestReplyBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                    </motion.button>
                  ) : null}
                  <Link
                    to="/profile"
                    className="composer-tool-btn hidden lg:flex"
                    title={t("conversationDetail.composerSignatureLink")}
                  >
                    <PenLine className="h-4 w-4" />
                  </Link>
                  {!emailWorkspaceMode ? (
                    <motion.button
                      type="button"
                      onClick={() => setWebchatModalOpen(true)}
                      title={t("webchatLink.title")}
                      className="composer-tool-btn hidden lg:flex"
                      whileTap={{ scale: 0.92 }}
                    >
                      <Globe className="h-4 w-4" />
                    </motion.button>
                  ) : null}
                  <motion.button
                    type="button"
                    onClick={() => setMobileComposerMoreOpen(true)}
                    title={t("conversationDetail.mobileMoreOptionsTitle")}
                    className="composer-tool-btn lg:hidden"
                    whileTap={{ scale: 0.94 }}
                    aria-label={t("conversationDetail.mobileMoreOptionsTitle")}
                  >
                    <Plus className="h-5 w-5" />
                  </motion.button>
                </div>
                <motion.button
                  type="submit"
                  disabled={
                    sending ||
                    !newMessage.trim() ||
                    ((isOutsideWindow || contactIsBlocked) && !privateNote) ||
                    attachBusy ||
                    !!voicePreview ||
                    recording
                  }
                  className={clsx(
                    "hidden shrink-0 items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-600 disabled:opacity-50 dark:bg-brand-600 dark:hover:bg-brand-500 lg:inline-flex",
                  )}
                  whileTap={{ scale: 0.98 }}
                >
                  <Send className="h-4 w-4" />
                  {t("conversationDetail.composerSend")}
                </motion.button>
              </div>

              {(recording || voiceBusy || attachBusy) ? (
                <p className="border-t border-ink-100 px-3 py-2 text-center text-xs text-ink-500 dark:border-soft-border dark:text-ink-400">
                  {attachBusy
                    ? t("conversationDetail.sendingAttachment")
                    : voiceBusy
                      ? t("conversationDetail.voiceSending")
                      : t("conversationDetail.recording")}
                </p>
              ) : null}
            </div>
          </form>
        </motion.div>

        <div
          className={clsx(
            "pointer-events-auto absolute right-3 z-30 hidden xl:block",
            emailWorkspaceMode && "!hidden",
            messageSearchOpen ? "top-52" : "top-28",
          )}
        >
          {messageSearchOpen && !floatingToolbarExpanded ? (
            <button
              type="button"
              onClick={() => setFloatingToolbarExpanded(true)}
              title={t("conversationDetail.floatingToolbarExpand")}
              aria-label={t("conversationDetail.floatingToolbarExpand")}
              className="flex h-9 w-9 items-center justify-center rounded-2xl border border-ink-200 bg-white/90 text-ink-600 shadow-lg backdrop-blur transition-colors hover:bg-ink-100 dark:border-soft-border dark:bg-[#151826]/70 dark:text-ink-200 dark:hover:bg-white/10"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex flex-col gap-1 rounded-2xl border border-ink-200 bg-white/90 p-1 shadow-lg backdrop-blur dark:border-soft-border dark:bg-[#151826]/70 dark:shadow-black/30">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggleCrmDesktopPanel()}
                title={crmDesktopOpen ? t("conversationDetail.crmPanelCollapse") : t("conversationDetail.crmPanelExpand")}
                aria-label={crmDesktopOpen ? t("conversationDetail.crmPanelCollapse") : t("conversationDetail.crmPanelExpand")}
                className={clsx(
                  "flex h-10 w-10 items-center justify-center rounded-xl transition-colors",
                  crmDesktopOpen
                    ? "bg-ink-100 text-ink-900 dark:bg-white/10 dark:text-ink-50"
                    : "text-ink-700 hover:bg-ink-100 dark:text-ink-200 dark:hover:bg-white/5",
                )}
              >
                <User className="h-5 w-5" />
              </button>
              {copilotEnabled ? (
                <button
                  type="button"
                  onClick={toggleCopilotPanel}
                  title={t("conversationDetail.copilotToggle")}
                  aria-label={t("conversationDetail.copilotToggle")}
                  className={clsx(
                    "flex h-10 w-10 items-center justify-center rounded-xl transition-colors",
                    copilotDesktopOpen
                      ? "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-200"
                      : "text-ink-700 hover:bg-ink-100 dark:text-ink-200 dark:hover:bg-white/5",
                  )}
                >
                  <Sparkles className="h-5 w-5" />
                </button>
              ) : null}
              {funnelEnabled ? (
                <Link
                  to="/crm"
                  title={t("conversationDetail.openKanban")}
                  aria-label={t("conversationDetail.openKanban")}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-700 transition-colors hover:bg-ink-100 dark:text-ink-200 dark:hover:bg-white/5"
                >
                  <Kanban className="h-5 w-5" />
                </Link>
              ) : null}
              {messageSearchOpen ? (
                <button
                  type="button"
                  onClick={() => setFloatingToolbarExpanded(false)}
                  title={t("conversationDetail.floatingToolbarCollapse")}
                  aria-label={t("conversationDetail.floatingToolbarCollapse")}
                  className="flex h-8 w-10 items-center justify-center rounded-xl text-ink-500 transition-colors hover:bg-ink-100 dark:text-ink-400 dark:hover:bg-white/5"
                >
                  <ChevronRight className="h-4 w-4 rotate-180" />
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <aside
        className={clsx(
          "min-h-0 shrink-0 flex-col overflow-hidden border-l border-ink-200/90 bg-white/95 transition-[width] duration-200 ease-out dark:border-soft-border dark:bg-[#151826]/70",
          // Fechado: sem rail (o toolbar flutuante controla). Aberto: largura fluida, sem roubar a conversa em notebooks.
          emailWorkspaceMode
            ? crmDesktopOpen
              ? "hidden xl:flex w-[min(100%,min(300px,30vw))] 2xl:w-[min(100%,320px)]"
              : "hidden"
            : crmDesktopOpen
              ? "hidden xl:flex w-[min(100%,min(300px,28vw))] 2xl:w-[min(100%,340px)]"
              : "hidden",
        )}
      >
        <div
          className={clsx(
            "flex shrink-0 items-center border-b border-ink-100 dark:border-soft-border",
            "justify-end px-1 py-2",
          )}
        >
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleCrmDesktopPanel()}
            className="rounded-lg p-1.5 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
            title={crmDesktopOpen ? t("conversationDetail.crmPanelCollapse") : t("conversationDetail.crmPanelExpand")}
            aria-expanded={crmDesktopOpen}
            aria-label={crmDesktopOpen ? t("conversationDetail.crmPanelCollapse") : t("conversationDetail.crmPanelExpand")}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        {crmDesktopOpen ? (
          <div ref={crmAsideScrollRef} className="crm-aside-scroll min-h-0 flex-1 overflow-y-auto p-3">
            {renderCrmPanel()}
          </div>
        ) : null}
      </aside>

      {copilotDesktopOpen ? (
        <aside className="hidden min-h-0 w-[min(100%,min(300px,28vw))] shrink-0 flex-col overflow-hidden border-l border-ink-200/90 bg-white/95 dark:border-soft-border dark:bg-[#151826]/70 xl:flex 2xl:w-[min(100%,340px)]">
          <div className="flex shrink-0 items-center justify-between border-b border-ink-100 px-3 py-2 dark:border-soft-border">
            <p className="text-sm font-semibold text-ink-900 dark:text-ink-50">{t("conversationDetail.copilotTitle")}</p>
            <button
              type="button"
              className="rounded-lg p-1.5 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
              onClick={() => setCopilotDesktopOpen(false)}
              aria-label={t("common.close")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {!assistantAiEnabled ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/35 dark:text-amber-100">
                {t("aiInsightsPage.aiDisabled")}
              </div>
            ) : (
              <>
                <h3 className="text-sm font-semibold text-ink-900 dark:text-ink-50">{t("conversationDetail.copilotStart")}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-600 dark:text-ink-400">{t("conversationDetail.copilotStartHint")}</p>
                <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-500">{t("conversationDetail.copilotTry")}</p>
                <div className="mt-2 space-y-2">
                  <button
                    type="button"
                    onClick={() => void loadCopilotInsights("summary")}
                    disabled={copilotBusy}
                    className="flex w-full items-center justify-between rounded-xl border border-ink-200 bg-white/80 px-3 py-2 text-left text-sm text-ink-800 shadow-sm hover:bg-ink-50 disabled:opacity-60 dark:border-soft-border dark:bg-white/5 dark:text-ink-100 dark:hover:bg-white/10"
                  >
                    <span>{t("conversationDetail.copilotCmdSummarize")}</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrivateNote(false);
                      void handleAiSuggestReply();
                    }}
                    disabled={copilotBusy || suggestReplyBusy || privateNote}
                    className="flex w-full items-center justify-between rounded-xl border border-ink-200 bg-white/80 px-3 py-2 text-left text-sm text-ink-800 shadow-sm hover:bg-ink-50 disabled:opacity-60 dark:border-soft-border dark:bg-white/5 dark:text-ink-100 dark:hover:bg-white/10"
                  >
                    <span>{t("conversationDetail.copilotCmdSuggest")}</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadCopilotInsights("evaluate")}
                    disabled={copilotBusy}
                    className="flex w-full items-center justify-between rounded-xl border border-ink-200 bg-white/80 px-3 py-2 text-left text-sm text-ink-800 shadow-sm hover:bg-ink-50 disabled:opacity-60 dark:border-soft-border dark:bg-white/5 dark:text-ink-100 dark:hover:bg-white/10"
                  >
                    <span>{t("conversationDetail.copilotCmdEvaluate")}</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}

            {copilotError ? (
              <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/35 dark:text-rose-100">
                {copilotError}
              </p>
            ) : null}

            {copilotBusy ? (
              <div className="mt-4 flex items-center gap-2 text-sm text-ink-600 dark:text-ink-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("aiInsightsPage.analyzing")}
              </div>
            ) : null}

            {copilotInsights ? (
              <div className="mt-6 space-y-4">
                <div className="rounded-xl border border-ink-200 bg-white p-4 dark:border-soft-border dark:bg-[#202736]/70">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-500">{t("aiInsightsPage.summary")}</p>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-800 dark:text-ink-100">{copilotInsights.summary}</p>
                </div>
                <div className="rounded-xl border border-ink-200 bg-white p-4 dark:border-soft-border dark:bg-[#202736]/70">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-500">{t("aiInsightsPage.sentiment")}</p>
                  <p className="mt-2 text-sm text-ink-800 dark:text-ink-100">{copilotInsights.sentiment}</p>
                  <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-500">{t("aiInsightsPage.intent")}</p>
                  <p className="mt-2 text-sm text-ink-800 dark:text-ink-100">{copilotInsights.intent}</p>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      ) : null}

      <AnimatePresence>
        {crmMobileOpen ? (
          <motion.div
            className="fixed inset-0 z-40 flex justify-end bg-black/40 xl:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setCrmMobileOpen(false)}
          >
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "tween", duration: 0.22 }}
              className="h-full w-full max-w-md overflow-y-auto border-l border-ink-200 bg-white shadow-2xl dark:border-soft-border dark:bg-[#151826]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="crm-aside-scroll p-3">{renderCrmPanel({ showMobileClose: true })}</div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {copilotMobileOpen ? (
          <motion.div
            className="fixed inset-0 z-40 flex justify-end bg-black/40 xl:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setCopilotMobileOpen(false)}
          >
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "tween", duration: 0.22 }}
              className="h-full w-full max-w-md overflow-y-auto border-l border-ink-200 bg-white shadow-2xl dark:border-soft-border dark:bg-[#151826]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3 dark:border-soft-border">
                <p className="text-sm font-semibold text-ink-900 dark:text-ink-50">{t("conversationDetail.copilotTitle")}</p>
                <button
                  type="button"
                  className="rounded-lg p-1.5 text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
                  onClick={() => setCopilotMobileOpen(false)}
                  aria-label={t("common.close")}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="p-4">
                {!assistantAiEnabled ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/35 dark:text-amber-100">
                    {t("aiInsightsPage.aiDisabled")}
                  </div>
                ) : (
                  <>
                    <h3 className="text-sm font-semibold text-ink-900 dark:text-ink-50">{t("conversationDetail.copilotStart")}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-600 dark:text-ink-400">{t("conversationDetail.copilotStartHint")}</p>
                    <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-500">{t("conversationDetail.copilotTry")}</p>
                    <div className="mt-2 space-y-2">
                      <button
                        type="button"
                        onClick={() => void loadCopilotInsights("summary")}
                        disabled={copilotBusy}
                        className="flex w-full items-center justify-between rounded-xl border border-ink-200 bg-white px-3 py-2 text-left text-sm text-ink-800 shadow-sm hover:bg-ink-50 disabled:opacity-60 dark:border-soft-border dark:bg-ink-800 dark:text-ink-100 dark:hover:bg-ink-700"
                      >
                        <span>{t("conversationDetail.copilotCmdSummarize")}</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrivateNote(false);
                          void handleAiSuggestReply();
                        }}
                        disabled={copilotBusy || suggestReplyBusy || privateNote}
                        className="flex w-full items-center justify-between rounded-xl border border-ink-200 bg-white px-3 py-2 text-left text-sm text-ink-800 shadow-sm hover:bg-ink-50 disabled:opacity-60 dark:border-soft-border dark:bg-ink-800 dark:text-ink-100 dark:hover:bg-ink-700"
                      >
                        <span>{t("conversationDetail.copilotCmdSuggest")}</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void loadCopilotInsights("evaluate")}
                        disabled={copilotBusy}
                        className="flex w-full items-center justify-between rounded-xl border border-ink-200 bg-white px-3 py-2 text-left text-sm text-ink-800 shadow-sm hover:bg-ink-50 disabled:opacity-60 dark:border-soft-border dark:bg-ink-800 dark:text-ink-100 dark:hover:bg-ink-700"
                      >
                        <span>{t("conversationDetail.copilotCmdEvaluate")}</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </>
                )}

                {copilotError ? (
                  <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/35 dark:text-rose-100">
                    {copilotError}
                  </p>
                ) : null}

                {copilotBusy ? (
                  <div className="mt-4 flex items-center gap-2 text-sm text-ink-600 dark:text-ink-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("aiInsightsPage.analyzing")}
                  </div>
                ) : null}

                {copilotInsights ? (
                  <div className="mt-6 space-y-4">
                    <div className="rounded-xl border border-ink-200 bg-white p-4 dark:border-soft-border dark:bg-ink-800">
                      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-500">{t("aiInsightsPage.summary")}</p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-800 dark:text-ink-100">{copilotInsights.summary}</p>
                    </div>
                  </div>
                ) : null}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <MobileBottomSheet
        open={mobileActionsOpen}
        onClose={() => setMobileActionsOpen(false)}
        title={t("conversationDetail.mobileActionsTitle")}
      >
        <div className="py-1">
          {copilotEnabled ? (
            <MobileBottomSheetAction
              icon={<Brain className="h-5 w-5 text-violet-600" />}
              label={t("conversationDetail.linkAiInsights")}
              onClick={() => {
                setMobileActionsOpen(false);
                navigate(`/ai-insights?conversation=${encodeURIComponent(conversation.id)}`);
              }}
            />
          ) : null}
          {copilotEnabled ? (
            <MobileBottomSheetAction
              icon={<Sparkles className="h-5 w-5 text-violet-600" />}
              label={t("conversationDetail.copilotToggle")}
              onClick={() => {
                setMobileActionsOpen(false);
                toggleCopilotPanel();
              }}
            />
          ) : null}
          {!isWebsiteInbox && contactDialPhone ? (
            <div className="px-4 py-2">
              <TelephonyCallButton
                phone={contactDialPhone}
                inboxId={conversation.inbox?.id}
                conversationId={conversation.id}
                contactId={conversation.contact.id}
                activeVoiceCall={conversation.activeVoiceCall}
                compact
              />
            </div>
          ) : null}
          {canStartAttendance ? (
            <MobileBottomSheetAction
              icon={<Headset className="h-5 w-5 text-emerald-600" />}
              label={t("conversationDetail.startAttendance")}
              disabled={actionLoading}
              onClick={() => {
                setMobileActionsOpen(false);
                if (user?.id) void applyStatus("OPEN", { assignedToId: user.id });
              }}
            />
          ) : null}
          {canShowTransfer ? (
            <MobileBottomSheetAction
              icon={<ArrowRightLeft className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.transferOpen")}
              disabled={actionLoading}
              onClick={() => {
                setMobileActionsOpen(false);
                openTransferModal();
              }}
            />
          ) : null}
          <MobileBottomSheetAction
            icon={<User className="h-5 w-5 text-slate-600" />}
            label={t("conversationDetail.mobileContactData")}
            onClick={() => {
              setMobileActionsOpen(false);
              setCrmMobileOpen(true);
            }}
          />
          <MobileBottomSheetAction
            icon={<Tag className="h-5 w-5 text-slate-600" />}
            label={t("conversationDetail.tagsSection")}
            onClick={() => {
              setMobileActionsOpen(false);
              setTagModalOpen(true);
            }}
          />
          {cannedResponses.length > 0 ? (
            <MobileBottomSheetAction
              icon={<MessageSquare className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.cannedResponses")}
              onClick={() => {
                setMobileActionsOpen(false);
                setCannedMenuOpen(true);
              }}
            />
          ) : null}
          {messageTemplates.length > 0 ? (
            <MobileBottomSheetAction
              icon={<Wrench className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.mobileTools")}
              onClick={() => {
                setMobileActionsOpen(false);
                setTemplatePickerOpen(true);
              }}
            />
          ) : null}
          {!emailWorkspaceMode ? (
            <MobileBottomSheetAction
              icon={<Globe className="h-5 w-5 text-slate-600" />}
              label={t("webchatLink.title")}
              onClick={() => {
                setMobileActionsOpen(false);
                setWebchatModalOpen(true);
              }}
            />
          ) : null}
          {funnelEnabled ? (
            <MobileBottomSheetAction
              icon={<Kanban className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.actionMoveFunnel")}
              onClick={() => {
                setMobileActionsOpen(false);
                navigate("/crm");
              }}
            />
          ) : null}
          {showTransferToBot ? (
            <MobileBottomSheetAction
              icon={<Bot className="h-5 w-5 text-violet-600" />}
              label={t("conversationDetail.transferToBot")}
              disabled={actionLoading}
              onClick={() => {
                setMobileActionsOpen(false);
                void applyStatus("PENDING", { assignedToId: null });
              }}
            />
          ) : null}
          {conversation.status === "OPEN" && !agentBotTriageActive ? (
            <MobileBottomSheetAction
              icon={<PauseCircle className="h-5 w-5 text-amber-600" />}
              label={t("conversationDetail.setPending")}
              disabled={actionLoading}
              onClick={() => {
                setMobileActionsOpen(false);
                void applyStatus("PENDING");
              }}
            />
          ) : null}
          <MobileBottomSheetAction
            icon={<Search className="h-5 w-5 text-slate-600" />}
            label={t("conversationDetail.messageSearch.open")}
            onClick={() => {
              setMobileActionsOpen(false);
              setMessageSearchOpen(true);
            }}
          />
          {conversation.status === "RESOLVED" ? (
            <MobileBottomSheetAction
              icon={<RotateCcw className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.reopen")}
              disabled={actionLoading}
              onClick={() => {
                setMobileActionsOpen(false);
                void applyStatus("OPEN");
              }}
            />
          ) : null}
          {canResolve ? (
            <MobileBottomSheetAction
              icon={<CheckCircle className="h-5 w-5 text-red-600" />}
              label={t("conversationDetail.finalize")}
              disabled={actionLoading}
              destructive
              onClick={() => {
                setMobileActionsOpen(false);
                openResolveModal(null);
              }}
            />
          ) : null}
        </div>
      </MobileBottomSheet>

      <MobileBottomSheet
        open={mobileComposerMoreOpen}
        onClose={() => setMobileComposerMoreOpen(false)}
        title={t("conversationDetail.mobileMoreOptionsTitle")}
      >
        <div className="py-1">
          {cannedResponses.length > 0 ? (
            <MobileBottomSheetAction
              icon={<MessageSquare className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.cannedResponses")}
              onClick={() => {
                setMobileComposerMoreOpen(false);
                setCannedMenuOpen(true);
              }}
            />
          ) : null}
          {!emailWorkspaceMode ? (
            <MobileBottomSheetAction
              icon={<Globe className="h-5 w-5 text-slate-600" />}
              label={t("webchatLink.title")}
              onClick={() => {
                setMobileComposerMoreOpen(false);
                setWebchatModalOpen(true);
              }}
            />
          ) : null}
          {messageTemplates.length > 0 ? (
            <MobileBottomSheetAction
              icon={<Wrench className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.templates")}
              onClick={() => {
                setMobileComposerMoreOpen(false);
                setTemplatePickerOpen(true);
              }}
            />
          ) : null}
          {(evolutionRichChat || isEmailInbox) ? (
            <MobileBottomSheetAction
              icon={<Paperclip className="h-5 w-5 text-slate-600" />}
              label={t("conversationDetail.attachFile")}
              disabled={
                attachBusy ||
                (!privateNote && (isOutsideWindow || contactIsBlocked) && !isEmailInbox) ||
                recording ||
                !!voicePreview
              }
              onClick={() => {
                setMobileComposerMoreOpen(false);
                fileInputRef.current?.click();
              }}
            />
          ) : null}
          <MobileBottomSheetAction
            icon={<PenLine className="h-5 w-5 text-slate-600" />}
            label={t("conversationDetail.composerSignatureLink")}
            onClick={() => {
              setMobileComposerMoreOpen(false);
              navigate("/profile");
            }}
          />
        </div>
      </MobileBottomSheet>

      <MobileBottomSheet
        open={mobileMessageTypeOpen}
        onClose={() => setMobileMessageTypeOpen(false)}
        title={t("conversationDetail.mobileMessageTypeTitle")}
      >
        <div className="space-y-1 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              setPrivateNote(false);
              setMobileMessageTypeOpen(false);
            }}
            className={clsx(
              "flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors",
              !privateNote ? "bg-brand-50 ring-1 ring-brand-200 dark:bg-brand-500/10 dark:ring-brand-500/30" : "hover:bg-ink-50 dark:hover:bg-white/5",
            )}
          >
            <span
              className={clsx(
                "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                !privateNote ? "border-brand-500 bg-brand-500" : "border-ink-300 dark:border-ink-600",
              )}
            >
              {!privateNote ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
            </span>
            <span>
              <span className="block text-sm font-semibold text-ink-900 dark:text-ink-50">
                {isEmailInbox ? t("conversationDetail.composerEmailTab") : t("conversationDetail.mobileReplyToClient")}
              </span>
              <span className="mt-0.5 block text-xs text-ink-500 dark:text-ink-400">
                {t("conversationDetail.mobileReplyToClientHint")}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPrivateNote(true);
              setMobileMessageTypeOpen(false);
            }}
            className={clsx(
              "flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors",
              privateNote ? "bg-amber-50 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30" : "hover:bg-ink-50 dark:hover:bg-white/5",
            )}
          >
            <span
              className={clsx(
                "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                privateNote ? "border-amber-500 bg-amber-500" : "border-ink-300 dark:border-ink-600",
              )}
            >
              {privateNote ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
            </span>
            <span>
              <span className="block text-sm font-semibold text-ink-900 dark:text-ink-50">
                {t("conversationDetail.mobilePrivateMessage")}
              </span>
              <span className="mt-0.5 block text-xs text-ink-500 dark:text-ink-400">
                {t("conversationDetail.mobilePrivateMessageHint")}
              </span>
            </span>
          </button>
        </div>
      </MobileBottomSheet>

      <AnimatePresence>
        {resolveOpen && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            variants={backdropVariants}
            initial="hidden"
            animate="show"
            exit="hidden"
            onMouseDown={(e) => {
              resolveBackdropMouseDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (
                resolveBackdropMouseDownRef.current &&
                e.target === e.currentTarget &&
                !actionLoading
              ) {
                setResolveOpen(false);
              }
              resolveBackdropMouseDownRef.current = false;
            }}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="show"
              exit="hidden"
              className="max-h-[90vh] w-full max-w-md overflow-auto rounded-2xl bg-white p-6 shadow-xl dark:border dark:border-soft-border dark:bg-ink-900"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-semibold text-ink-900 dark:text-ink-50">{t("conversationDetail.finalizeTitle")}</h3>
              <p className="mt-1 text-sm text-ink-500 dark:text-ink-400">{t("conversationDetail.finalizeSubtitle")}</p>
              {conversation?.reopenClosureDefaults?.afterWonSale ? (
                <p className="mt-2 rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/25 dark:text-emerald-100">
                  {t("conversationDetail.reopenAfterWonHint")}
                </p>
              ) : conversation?.reopenClosureDefaults?.closureValue != null &&
                conversation.reopenClosureDefaults.closureValue > 0 ? (
                <p className="mt-2 text-xs text-ink-500 dark:text-ink-400">
                  {t("conversationDetail.reopenCarryValueHint")}
                </p>
              ) : null}
              {(!resolveRequireClosureReason || !resolveRequireLeadType) && (
                <p className="mt-2 text-xs text-ink-500 dark:text-ink-400">{t("conversationDetail.finalizeRulesHint")}</p>
              )}
              <form onSubmit={submitResolve} className="mt-4 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                    {t("conversationDetail.leadType")}
                    {resolveRequireLeadType ? " *" : ` (${t("common.optional")})`}
                  </label>
                  <select
                    value={leadTypeId}
                    onChange={(e) => setLeadTypeId(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                    required={resolveRequireLeadType}
                  >
                    <option value="">{t("conversationDetail.selectLeadType")}</option>
                    {leadTypes.map((lt) => (
                      <option key={lt.id} value={lt.id}>
                        {lt.name}
                      </option>
                    ))}
                  </select>
                  {activePlaybook && selectedLeadType ? (
                    <div className="mt-2 rounded-lg border border-brand-200/60 bg-brand-50/50 px-3 py-2 text-xs text-brand-950 dark:border-brand-900/40 dark:bg-brand-950/20 dark:text-brand-100">
                      <p className="font-semibold">{t("conversationDetail.playbookNextStepTitle")}</p>
                      {willCreateDealOnResolve ? (
                        <p className="mt-1">{t("conversationDetail.playbookDealHint")}</p>
                      ) : (
                        <p className="mt-1">{t("conversationDetail.playbookNoDealHint")}</p>
                      )}
                      {showRemindersFeature &&
                      resolveOfferReminder &&
                      activePlaybook.suggestReminder !== false ? (
                        <p className="mt-1">{t("conversationDetail.playbookReminderHint")}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                    {t("conversationDetail.closureReason")}
                    {resolveRequireClosureReason ? " *" : ` (${t("common.optional")})`}
                  </label>
                  <textarea
                    value={closureReason}
                    onChange={(e) => setClosureReason(e.target.value)}
                    rows={4}
                    className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                    placeholder={t("conversationDetail.closureReasonHint")}
                    required={resolveRequireClosureReason}
                    minLength={resolveRequireClosureReason ? 3 : undefined}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                    {t("conversationDetail.closureValueOptional")}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={closureAmount}
                    onChange={(e) => setClosureAmount(e.target.value)}
                    placeholder={t("conversationDetail.closureValuePlaceholder")}
                    className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                  />
                  <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">{t("conversationDetail.closureValueHint")}</p>
                  {willCreateDealOnResolve ? (
                    <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                      {t("conversationDetail.closureValueDealAuto")}
                    </p>
                  ) : null}
                </div>
                {crmDealsEnabled && dealCategoryContext && willCreateDealOnResolve ? (
                  <DealCategoryFieldsForm
                    context={dealCategoryContext}
                    values={dealCategoryData}
                    onChange={setDealCategoryData}
                    onSuggestedAmountCents={(cents) => {
                      if (cents != null && cents > 0 && !closureAmount.trim()) {
                        setClosureAmount((cents / 100).toFixed(2));
                      }
                    }}
                    compact
                  />
                ) : null}
                {showRemindersFeature && resolveOfferReminder ? (
                  <div className="rounded-xl border border-ink-200 bg-ink-50/80 p-4 dark:border-soft-border dark:bg-ink-800/40">
                    <p className="text-sm font-medium text-ink-800 dark:text-ink-100">
                      {t("conversationDetail.resolveReminderTitle")}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">
                      {t("conversationDetail.resolveReminderHint")}
                    </p>
                    {conversation ? (
                      <p className="mt-2 text-xs text-ink-600 dark:text-ink-300">
                        {conversation.contact.name}
                        {formatContactPhoneForDisplay(
                          conversation.contact.phone,
                          t("conversationDetail.channelLabelWebsite"),
                        )
                          ? ` · ${formatContactPhoneForDisplay(
                              conversation.contact.phone,
                              t("conversationDetail.channelLabelWebsite"),
                            )}`
                          : ""}
                      </p>
                    ) : null}
                    <label className="mt-3 flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={createReminderOnResolve}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCreateReminderOnResolve(checked);
                          if (checked && !reminderNote.trim() && closureReason.trim()) {
                            setReminderNote(closureReason.trim());
                          }
                        }}
                        className="h-4 w-4 rounded border-ink-300 text-brand-500 focus:ring-brand-500 dark:border-ink-600"
                      />
                      <span className="text-sm text-ink-700 dark:text-ink-200">
                        {t("conversationDetail.resolveReminderEnable")}
                      </span>
                    </label>
                    {createReminderOnResolve ? (
                      <div className="mt-3 space-y-3">
                        <div>
                          <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                            {t("conversationDetail.resolveReminderNote")}
                          </label>
                          <textarea
                            value={reminderNote}
                            onChange={(e) => setReminderNote(e.target.value)}
                            rows={2}
                            placeholder={t("conversationDetail.resolveReminderNotePlaceholder")}
                            className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                              {t("conversationDetail.resolveReminderDueDate")}
                            </label>
                            <input
                              type="date"
                              value={reminderDueDate}
                              onChange={(e) => setReminderDueDate(e.target.value)}
                              className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                              {t("conversationDetail.resolveReminderDueTime")}
                            </label>
                            <input
                              type="time"
                              value={reminderDueTime}
                              onChange={(e) => setReminderDueTime(e.target.value)}
                              className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                            />
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {resolveError && (
                  <p className="text-sm text-red-600 dark:text-red-400">{resolveError}</p>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => setResolveOpen(false)}
                    className="rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm font-medium text-ink-700 hover:bg-ink-50 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50 dark:bg-brand-600 dark:hover:bg-brand-500"
                  >
                    {t("common.confirm")}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {transferOpen && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            variants={backdropVariants}
            initial="hidden"
            animate="show"
            exit="hidden"
            onClick={() => !actionLoading && setTransferOpen(false)}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="show"
              exit="hidden"
              className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-6 shadow-xl dark:border dark:border-soft-border dark:bg-ink-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                  <UserRound className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-semibold text-ink-900 dark:text-ink-50">
                    {t("conversationDetail.transferTitle")}
                  </h3>
                  <p className="mt-1 text-sm text-ink-500 dark:text-ink-400">
                    {transferUsesTeams
                      ? t("conversationDetail.transferSubtitle")
                      : t("conversationDetail.transferAgentOnlySubtitle")}
                  </p>
                </div>
              </div>
              <div className="mt-5 space-y-4">
                {transferUsesTeams ? (
                  <div>
                    <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                      {t("conversationDetail.transferTeamLabel")}
                    </label>
                    <select
                      value={transferTeamId}
                      onChange={(e) => {
                        setTransferTeamId(e.target.value);
                        setTransferAssigneeId("");
                      }}
                      className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                    >
                      {transferTeamChoices.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <div>
                  {!transferUsesTeams ? null : (
                    <label className="mb-2 block text-sm font-medium text-ink-700 dark:text-ink-300">
                      {t("conversationDetail.transferAssigneeLabel")}
                    </label>
                  )}
                  <AssigneePickerList
                    rows={transferMembers}
                    selectedId={transferAssigneeId}
                    onSelect={setTransferAssigneeId}
                    allowEmpty={transferUsesTeams}
                    emptyLabel={t("conversationDetail.transferAssigneeNone")}
                    listTitle={t("conversationDetail.transferAvailableAgents")}
                    onlineOnly
                  />
                  {transferBlockedByAvailability ? (
                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                      {t("conversationDetail.transferAssigneeMustBeOnline")}
                    </p>
                  ) : null}
                </div>
                <div className="flex justify-end gap-2 border-t border-ink-100 pt-4 dark:border-soft-border">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => setTransferOpen(false)}
                    className="rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm font-medium text-ink-700 hover:bg-ink-50 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="button"
                    disabled={
                      actionLoading ||
                      transferUnchanged ||
                      transferBlockedByAvailability ||
                      (transferUsesTeams ? !transferTeamId : !transferAssigneeId)
                    }
                    onClick={() => void submitTransfer()}
                    className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50 dark:bg-brand-600 dark:hover:bg-brand-500"
                  >
                    <ArrowRightLeft className="h-4 w-4" />
                    {t("conversationDetail.transferConfirm")}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {tagModalOpen && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            variants={backdropVariants}
            initial="hidden"
            animate="show"
            exit="hidden"
            onClick={() => !tagBusy && closeTagModal()}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="show"
              exit="hidden"
              className="max-h-[90vh] w-full max-w-md overflow-auto rounded-2xl bg-white p-6 shadow-xl dark:border dark:border-soft-border dark:bg-ink-900"
              onClick={(e) => e.stopPropagation()}
            >
              {tagModalPhase === "list" ? (
                <>
                  <h3 className="text-lg font-semibold text-ink-900 dark:text-ink-50">
                    {t("conversationDetail.tagManageTitle")}
                  </h3>
                  <p className="mt-1 text-sm text-ink-500 dark:text-ink-400">
                    {t("conversationDetail.tagManageSubtitle")}
                  </p>
                  <ul className="mt-4 max-h-64 space-y-2 overflow-auto">
                    {orgTags.length === 0 ? (
                      <li className="text-sm text-ink-500 dark:text-ink-400">{t("conversationDetail.tagsEmptyOrg")}</li>
                    ) : (
                      orgTags.map((tag) => (
                        <li
                          key={tag.id}
                          className="flex items-center gap-2 rounded-lg border border-ink-100 bg-ink-50/80 px-3 py-2 dark:border-soft-border dark:bg-ink-800/50"
                        >
                          <span
                            className="h-3 w-3 shrink-0 rounded-full ring-1 ring-ink-200 dark:ring-ink-600"
                            style={{ backgroundColor: tag.color }}
                          />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-800 dark:text-ink-100">
                            {tag.name}
                          </span>
                          <button
                            type="button"
                            disabled={tagBusy}
                            onClick={() => openTagModalEdit(tag)}
                            className="rounded-lg p-1.5 text-ink-600 hover:bg-ink-100 disabled:opacity-40 dark:text-ink-300 dark:hover:bg-ink-700"
                            aria-label={t("conversationDetail.tagEdit")}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={tagBusy}
                            onClick={() => void deleteOrgTag(tag)}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-950/40"
                            aria-label={t("conversationDetail.tagDelete")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={tagBusy}
                      onClick={() => openTagModalCreate(true)}
                      className="rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm font-medium text-ink-700 hover:bg-ink-50 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
                    >
                      {t("conversationDetail.tagNew")}
                    </button>
                    <button
                      type="button"
                      disabled={tagBusy}
                      onClick={() => closeTagModal()}
                      className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 dark:bg-brand-600 dark:hover:bg-brand-500"
                    >
                      {t("common.close")}
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={(e) => void submitTagForm(e)}>
                  <h3 className="text-lg font-semibold text-ink-900 dark:text-ink-50">
                    {tagModalFormEditingId
                      ? t("conversationDetail.tagEditTitle")
                      : t("conversationDetail.tagCreateTitle")}
                  </h3>
                  <div className="mt-4 space-y-3">
                    <div>
                      <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                        {t("conversationDetail.tagNameLabel")}
                      </label>
                      <input
                        type="text"
                        value={tagFormName}
                        onChange={(e) => setTagFormName(e.target.value)}
                        maxLength={50}
                        className="mt-1 block w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-100"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink-700 dark:text-ink-300">
                        {t("conversationDetail.tagColorLabel")}
                      </label>
                      <input
                        type="color"
                        value={tagFormColor}
                        onChange={(e) => setTagFormColor(e.target.value)}
                        className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-ink-300 bg-white dark:border-ink-600"
                      />
                    </div>
                    {tagFormError ? (
                      <p className="text-sm text-red-600 dark:text-red-400">{tagFormError}</p>
                    ) : null}
                  </div>
                  <div className="mt-6 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={tagBusy}
                      onClick={() => tagFormGoBack()}
                      className="rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm font-medium text-ink-700 hover:bg-ink-50 dark:border-ink-600 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
                    >
                      {tagModalFormFromList ? t("conversationDetail.tagBack") : t("common.cancel")}
                    </button>
                    <button
                      type="submit"
                      disabled={tagBusy}
                      className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50 dark:bg-brand-600 dark:hover:bg-brand-500"
                    >
                      {t("conversationDetail.tagSave")}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {lightboxSrc ? (
          <ImageLightboxModal
            src={lightboxSrc}
            downloadLabel={t("conversationDetail.downloadImage")}
            closeLabel={t("common.close")}
            onClose={() => setLightboxSrc(null)}
          />
        ) : null}
      </AnimatePresence>
      <ComposerTemplatePickerModal
        open={templatePickerOpen}
        templates={messageTemplates}
        onClose={() => setTemplatePickerOpen(false)}
        onSelect={handleComposerTemplateSelect}
      />
      <TemplateSendModal
        open={templateModalTemplate !== null}
        template={templateModalTemplate}
        mode={templateModalMode}
        contactId={conversation?.contact.id ?? ""}
        conversationId={conversation?.id}
        inboxId={conversation?.inbox?.id}
        onClose={() => setTemplateModalTemplate(null)}
        onInsert={(filledBody) => {
          setNewMessage(filledBody);
          if (!isEmailLayout) stickToBottomRef.current = true;
        }}
        onSent={async () => {
          if (!isEmailLayout) stickToBottomRef.current = true;
          await loadConversation();
        }}
      />
      {conversation ? (
        <WebchatLinkModal
          open={webchatModalOpen}
          conversationId={conversation.id}
          onClose={() => setWebchatModalOpen(false)}
          onSent={() => {
            if (!isEmailLayout) stickToBottomRef.current = true;
            void loadConversation();
          }}
        />
      ) : null}
    </div>
  );
}
