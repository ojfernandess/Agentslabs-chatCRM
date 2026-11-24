import { useState, useEffect, useRef, useCallback, useLayoutEffect, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import {
  Users,
  Plus,
  Search,
  Phone,
  Tag,
  ChevronDown,
  X,
  Sparkles,
  TrendingUp,
  MessageCircle,
  Send,
  Mail,
  Trash2,
  Upload,
  Download,
  Loader2,
} from "lucide-react";
import clsx from "clsx";
import {
  PageTransition,
  motion,
  AnimatePresence,
  staggerContainer,
  staggerItem,
  backdropVariants,
  modalVariants,
  dropdownVariants,
} from "@/components/Motion";
import { HelpContextButton } from "@/components/help/HelpContextButton";
import { useI18n } from "@/i18n/I18nProvider";
import { filterTagsForDisplay } from "@/lib/tagDisplay";
import { format } from "date-fns";
import { ContactProfileDrawer } from "@/components/ContactProfileDrawer";
import { ContactAvatar } from "@/components/ContactAvatar";
import { ContactQuickMessageModal } from "@/components/ContactQuickMessageModal";
import {
  ContactPhoneInput,
  contactPhoneApiPayload,
  createEmptyContactPhoneState,
  type ContactPhoneFieldState,
} from "@/components/ContactPhoneInput";
import { TelephonyCallButton } from "@/components/telephony/TelephonyCallButton";
import { ContactNvoipSmsModal } from "@/components/nvoip/ContactNvoipSmsModal";
import { ContactNvoipWaTemplateModal } from "@/components/nvoip/ContactNvoipWaTemplateModal";
import { useAuth } from "@/hooks/useAuth";
import { isTenantAdmin } from "@/lib/authRole";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { WhatsAppBrandIcon } from "@/components/WhatsAppBrandIcon";
import {
  formatContactPhoneForDisplay,
  resolveContactDialPhone,
} from "@/lib/contactWebsiteDisplay";

interface TagItem {
  id: string;
  name: string;
  color: string;
}

interface StageItem {
  id: string;
  name: string;
  color: string;
  order: number;
  leadTypeId?: string | null;
  probabilityPct?: number;
}

interface ContactListRow {
  id: string;
  name: string;
  phone: string;
  mobilePhone?: string | null;
  email: string | null;
  profilePictureUrl: string | null;
  optedIn: boolean;
  lifecycleStage: string | null;
  updatedAt: string;
  tags: { tag: TagItem }[];
  pipelineStage: StageItem | null;
  assignedTo: { id: string; name: string } | null;
  account: { id: string; name: string; metadata: unknown } | null;
  lastMessage: {
    preview: string;
    createdAt: string;
    direction: string;
    type: string;
  } | null;
  primaryChannel: string | null;
  inboxName: string | null;
  openDealsTotalCents: number;
  openDealsCurrency: string;
  openDealCount: number;
  engagementScore: number;
  recentlyActive: boolean;
}

const CONTACTS_PAGE_SIZE = 50;

function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "BRL",
      maximumFractionDigits: 0,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(0)} ${currency}`;
  }
}

function ChannelIcon({ channel }: { channel: string | null }) {
  const c = (channel ?? "").toUpperCase();
  if (c === "WHATSAPP") return <WhatsAppBrandIcon className="h-4 w-4 shrink-0" />;
  if (c === "EMAIL") return <Mail className="h-4 w-4 shrink-0 text-slate-400 dark:text-ink-500" />;
  return <MessageCircle className="h-4 w-4 shrink-0 text-slate-400 dark:text-ink-500" />;
}

export function ContactsPage() {
  const { t, dateLocale } = useI18n();
  const { user } = useAuth();
  const canBulkDelete = isTenantAdmin(user?.role, user?.actingOrganizationId);
  const nvoipSmsEnabled = user?.organizationFeatures?.nvoip_sms ?? false;
  const nvoipWhatsappEnabled = user?.organizationFeatures?.nvoip_whatsapp ?? false;
  const [contacts, setContacts] = useState<ContactListRow[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<{ withOpenDeals: number; avgEngagementOnPage: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhoneField, setNewPhoneField] = useState<ContactPhoneFieldState>(() =>
    createEmptyContactPhoneState("BR"),
  );
  const [createError, setCreateError] = useState("");
  const [existingDuplicate, setExistingDuplicate] = useState<{
    id: string;
    name: string;
    phone: string;
  } | null>(null);

  const [drawerContactId, setDrawerContactId] = useState<string | null>(null);
  const [quickContact, setQuickContact] = useState<{ id: string; name: string; phone: string } | null>(null);
  const [nvoipSmsContact, setNvoipSmsContact] = useState<{ id: string; name: string; phone: string } | null>(
    null,
  );
  const [nvoipWaContact, setNvoipWaContact] = useState<{ id: string; name: string; phone: string } | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importUpdateExisting, setImportUpdateExisting] = useState(true);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    created: number;
    updated: number;
    skipped: number;
    errors: { row: number; reason: string }[];
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  const [allTags, setAllTags] = useState<TagItem[]>([]);
  const [allStages, setAllStages] = useState<StageItem[]>([]);

  const [tagPickerFor, setTagPickerFor] = useState<string | null>(null);
  const [stagePickerFor, setStagePickerFor] = useState<string | null>(null);
  const dropdownAnchorRef = useRef<HTMLButtonElement | null>(null);
  const hasAnimated = useRef(false);

  const tChannel = useCallback(
    (type: string) => {
      const key = `contacts.channelTypes.${type}` as const;
      const label = t(key);
      return label === key ? type : label;
    },
    [t],
  );

  const loadContacts = async (searchQuery = "", showSpinner = false, nextPage = page) => {
    if (showSpinner) setLoading(true);
    try {
      const params = new URLSearchParams({
        pageSize: String(CONTACTS_PAGE_SIZE),
        page: String(nextPage),
      });
      if (searchQuery) params.set("search", searchQuery);
      const res = await api.get<{
        data: ContactListRow[];
        total: number;
        stats?: { withOpenDeals: number; avgEngagementOnPage: number };
      }>(`/contacts?${params}`);
      setContacts(res.data);
      setTotal(res.total);
      setPage(nextPage);
      setStats(res.stats ?? null);
      setSelectedIds(new Set());
      setStagePickerFor(null);
      setTagPickerFor(null);
      const ids = res.data.map((c) => c.id).slice(0, 40);
      if (ids.length > 0) {
        void api.post("/contacts/sync-avatars", { contactIds: ids }).catch(() => {});
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    async function init() {
      try {
        await Promise.all([
          loadContacts("", true),
          api.get<TagItem[]>("/tags").then(setAllTags),
          api.get<StageItem[]>("/lead-types").then((stages) => setAllStages(stages.sort((a, b) => a.order - b.order))),
        ]);
      } catch {
        /* ignore */
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (!showExportMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [showExportMenu]);

  const handleSearch = () => {
    void loadContacts(search, true, 1);
  };

  const handleCreate = async () => {
    setCreateError("");
    setExistingDuplicate(null);
    if (!newPhoneField.valid) {
      setCreateError(t("contactPhone.invalid"));
      return;
    }
    try {
      await api.post("/contacts", { name: newName, ...contactPhoneApiPayload(newPhoneField) });
      setNewName("");
      setNewPhoneField(createEmptyContactPhoneState("BR"));
      setShowCreate(false);
      void loadContacts(search, true, 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setCreateError(t("contacts.duplicatePhone"));
        const raw = err.details?.existingContact;
        if (raw && typeof raw === "object") {
          const row = raw as { id?: unknown; name?: unknown; phone?: unknown };
          if (typeof row.id === "string" && typeof row.name === "string" && typeof row.phone === "string") {
            setExistingDuplicate({ id: row.id, name: row.name, phone: row.phone });
          }
        }
        return;
      }
      setCreateError(err instanceof Error ? err.message : t("contacts.createFailed"));
    }
  };

  const addTag = async (contactId: string, tagId: string) => {
    try {
      const updated = await api.post<{ tags: { tag: TagItem }[] }>(`/contacts/${contactId}/tags`, {
        tagIds: [tagId],
      });
      setContacts((prev) =>
        prev.map((c) => (c.id === contactId ? { ...c, tags: updated.tags } : c)),
      );
    } catch {
      /* ignore */
    }
    setTagPickerFor(null);
  };

  const removeTag = async (contactId: string, tagId: string) => {
    try {
      await api.delete(`/contacts/${contactId}/tags/${tagId}`);
      setContacts((prev) =>
        prev.map((c) =>
          c.id === contactId ? { ...c, tags: c.tags.filter((x) => x.tag.id !== tagId) } : c,
        ),
      );
    } catch {
      /* ignore */
    }
  };

  const confirmDeleteContact = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api.delete(`/contacts/${deleteTarget.id}`);
      setContacts((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTarget.id);
        return next;
      });
      if (drawerContactId === deleteTarget.id) setDrawerContactId(null);
      setDeleteTarget(null);
    } catch {
      setDeleteError(t("contacts.deleteError"));
    } finally {
      setDeleteBusy(false);
    }
  };

  const toggleContactSelected = (contactId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(contactId);
      else next.delete(contactId);
      return next;
    });
  };

  const toggleSelectAllOnPage = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(contacts.map((c) => c.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const confirmBulkDeleteContacts = async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api.post<{ deleted: number }>("/contacts/bulk-delete", { ids });
      setContacts((prev) => prev.filter((c) => !selectedIds.has(c.id)));
      if (drawerContactId && selectedIds.has(drawerContactId)) setDrawerContactId(null);
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
      const remainingOnPage = contacts.filter((c) => !selectedIds.has(c.id)).length;
      const nextPage =
        remainingOnPage === 0 && page > 1 ? page - 1 : page;
      void loadContacts(search, true, nextPage);
    } catch {
      setDeleteError(t("contacts.bulkDeleteError"));
    } finally {
      setDeleteBusy(false);
    }
  };

  const allOnPageSelected = contacts.length > 0 && contacts.every((c) => selectedIds.has(c.id));
  const someOnPageSelected = contacts.some((c) => selectedIds.has(c.id));

  const setStage = async (contactId: string, leadTypeId: string | null) => {
    try {
      const updated = await api.put<{ pipelineStage: StageItem | null }>(`/contacts/${contactId}/stage`, {
        leadTypeId,
      });
      setContacts((prev) =>
        prev.map((c) => (c.id === contactId ? { ...c, pipelineStage: updated.pipelineStage } : c)),
      );
    } catch {
      /* ignore */
    }
    setStagePickerFor(null);
  };

  const exportContacts = async (format: "csv" | "xlsx" | "vcf") => {
    setExportBusy(true);
    setShowExportMenu(false);
    try {
      const params = new URLSearchParams({ format });
      if (search.trim()) params.set("search", search.trim());
      const blob = await api.fetchBlob(`/contacts/export?${params}`);
      const ext = format === "vcf" ? "vcf" : format;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `contacts-${new Date().toISOString().slice(0, 10)}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      window.alert(t("contacts.importExport.exportFailed"));
    } finally {
      setExportBusy(false);
    }
  };

  const openImportModal = () => {
    setShowImport(true);
    setImportFile(null);
    setImportError(null);
    setImportResult(null);
    setImportUpdateExisting(true);
  };

  const closeImportModal = () => {
    if (importBusy) return;
    setShowImport(false);
    setImportFile(null);
    setImportError(null);
    setImportResult(null);
  };

  const importErrorLabel = (reason: string) => {
    if (reason === "invalid_phone") return t("contacts.importExport.errorInvalidPhone");
    if (reason === "duplicate") return t("contacts.importExport.errorDuplicate");
    return reason;
  };

  const submitImport = async () => {
    if (!importFile) return;
    setImportBusy(true);
    setImportError(null);
    setImportResult(null);
    try {
      const form = new FormData();
      form.append("file", importFile);
      form.append("updateExisting", importUpdateExisting ? "true" : "false");
      const res = await api.postMultipart<{
        created: number;
        updated: number;
        skipped: number;
        errors: { row: number; reason: string }[];
      }>("/contacts/import", form);
      setImportResult(res);
      if (res.created > 0 || res.updated > 0) {
        await loadContacts(search, true, 1);
        void api.get<TagItem[]>("/tags").then(setAllTags);
      }
    } catch (e) {
      setImportError(e instanceof ApiError ? e.message : t("contacts.importExport.importFailed"));
    } finally {
      setImportBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / CONTACTS_PAGE_SIZE));
  const rangeFrom = total === 0 ? 0 : (page - 1) * CONTACTS_PAGE_SIZE + 1;
  const rangeTo = Math.min(page * CONTACTS_PAGE_SIZE, total);

  return (
    <PageTransition>
      <div className="page-shell min-h-full w-full min-w-0 max-w-full bg-gradient-to-b from-slate-50/90 to-white dark:from-ink-950 dark:to-ink-950">
        <motion.div
          className="mx-auto w-full min-w-0 max-w-[1600px]"
          variants={staggerContainer}
          initial={hasAnimated.current ? false : "hidden"}
          animate="show"
          onAnimationComplete={() => {
            hasAnimated.current = true;
          }}
        >
          <motion.div variants={staggerItem} className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-1 inline-flex items-center gap-2 rounded-full border border-brand-200/80 bg-brand-50/80 px-3 py-1 text-xs font-medium text-brand-800 dark:border-brand-800/50 dark:bg-brand-950/40 dark:text-brand-200">
                <Sparkles className="h-3.5 w-3.5" />
                {t("contacts.hubCaption")}
              </div>
              <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-ink-50 md:text-3xl">
                {t("contacts.title")}
                <HelpContextButton articleSlug="contacts/overview" className="p-1" />
              </h1>
              <p className="mt-1 max-w-xl text-sm text-slate-600 dark:text-ink-400">{t("contacts.subtitle")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative" ref={exportMenuRef}>
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => setShowExportMenu((v) => !v)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:bg-ink-800"
                >
                  {exportBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {t("contacts.importExport.export")}
                  <ChevronDown className="h-4 w-4 opacity-60" />
                </button>
                <AnimatePresence>
                  {showExportMenu && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      className="absolute right-0 z-20 mt-2 min-w-[180px] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-ink-700 dark:bg-ink-900"
                    >
                      {(["csv", "xlsx", "vcf"] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => void exportContacts(fmt)}
                          className="block w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-ink-200 dark:hover:bg-ink-800"
                        >
                          {fmt === "csv"
                            ? t("contacts.importExport.exportCsv")
                            : fmt === "xlsx"
                              ? t("contacts.importExport.exportXlsx")
                              : t("contacts.importExport.exportVcf")}
                        </button>
                      ))}
                      <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400 dark:border-ink-800 dark:text-ink-500">
                        {t("contacts.importExport.exportScopeHint")}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <button
                type="button"
                onClick={openImportModal}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:bg-ink-800"
              >
                <Upload className="h-4 w-4" />
                {t("contacts.importExport.import")}
              </button>
              <motion.button
                onClick={() => {
                  setCreateError("");
                  setExistingDuplicate(null);
                  setShowCreate(true);
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-brand-500/25 hover:bg-brand-600"
                whileTap={{ scale: 0.97 }}
              >
                <Plus className="h-4 w-4" />
                {t("contacts.addContact")}
              </motion.button>
            </div>
          </motion.div>

          <motion.div variants={staggerItem} className="mb-6 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-ink-800 dark:bg-ink-900/50">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-ink-500">
                {t("contacts.metricTotalContacts")}
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-ink-50">{total}</p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-ink-800 dark:bg-ink-900/50">
              <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-ink-500">
                <TrendingUp className="h-3.5 w-3.5" />
                {t("contacts.metricWithDeals")}
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-ink-50">
                {stats?.withOpenDeals ?? "—"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-ink-800 dark:bg-ink-900/50">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-ink-500">
                {t("contacts.metricAvgScore")}
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-ink-50">
                {stats?.avgEngagementOnPage != null ? stats.avgEngagementOnPage : "—"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400 dark:text-ink-500">{t("contacts.metricAvgScoreHint")}</p>
            </div>
          </motion.div>

          {canBulkDelete && selectedIds.size > 0 ? (
            <motion.div
              variants={staggerItem}
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200/80 bg-red-50/70 px-4 py-3 dark:border-red-900/40 dark:bg-red-950/20"
            >
              <p className="text-sm font-medium text-red-900 dark:text-red-100">
                {t("contacts.bulkSelected").replace("{count}", String(selectedIds.size))}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-50 dark:border-red-800 dark:bg-ink-900 dark:text-red-200 dark:hover:bg-red-950/40"
                >
                  {t("contacts.bulkClearSelection")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setBulkDeleteOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                  {t("contacts.bulkDelete")}
                </button>
              </div>
            </motion.div>
          ) : null}

          <motion.div variants={staggerItem} className="mb-5 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-ink-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                placeholder={t("contacts.searchPlaceholder")}
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-100 dark:placeholder:text-ink-500"
              />
            </div>
            <button
              onClick={handleSearch}
              className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:bg-ink-800"
            >
              {t("contacts.search")}
            </button>
          </motion.div>

          <AnimatePresence>
            {showCreate && (
              <motion.div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 dark:bg-black/60"
                variants={backdropVariants}
                initial="hidden"
                animate="show"
                exit="exit"
              >
                <motion.div
                  className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-ink-700 dark:bg-ink-900"
                  variants={modalVariants}
                  initial="hidden"
                  animate="show"
                  exit="exit"
                >
                  <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-ink-50">{t("contacts.newContactTitle")}</h2>
                  {createError && (
                    <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
                      {createError}
                      {existingDuplicate ? (
                        <div className="mt-2 rounded-md border border-red-200 bg-white/80 px-3 py-2 dark:border-red-900/50 dark:bg-ink-950/50">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-red-800 dark:text-red-200">
                            {t("contacts.duplicatePhoneExisting")}
                          </p>
                          <p className="mt-1 font-medium text-slate-900 dark:text-ink-50">{existingDuplicate.name}</p>
                          <p className="text-xs text-slate-600 dark:text-ink-300">
                            {formatContactPhoneForDisplay(existingDuplicate.phone)}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              const id = existingDuplicate.id;
                              setShowCreate(false);
                              setCreateError("");
                              setExistingDuplicate(null);
                              setDrawerContactId(id);
                            }}
                            className="mt-2 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300"
                          >
                            {t("contacts.openExistingContact")}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                  <div className="space-y-3">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-ink-300">
                        {t("contacts.fieldName")}
                      </label>
                      <input
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-700 dark:bg-ink-950 dark:text-ink-100"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-ink-300">
                        {t("contacts.fieldPhone")}
                      </label>
                      <ContactPhoneInput
                        className="mt-1"
                        value={newPhoneField}
                        onChange={setNewPhoneField}
                      />
                    </div>
                  </div>
                  <div className="mt-6 flex justify-end gap-3">
                    <button
                      onClick={() => {
                        setShowCreate(false);
                        setCreateError("");
                        setExistingDuplicate(null);
                      }}
                      className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-ink-700 dark:text-ink-200 dark:hover:bg-ink-800"
                    >
                      {t("contacts.cancel")}
                    </button>
                    <motion.button
                      onClick={handleCreate}
                      disabled={!newName.trim() || !newPhoneField.valid}
                      className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
                      whileTap={{ scale: 0.97 }}
                    >
                      {t("contacts.create")}
                    </motion.button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {showImport && (
              <motion.div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 dark:bg-black/60"
                variants={backdropVariants}
                initial="hidden"
                animate="show"
                exit="exit"
                onClick={closeImportModal}
              >
                <motion.div
                  className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-ink-700 dark:bg-ink-900"
                  variants={modalVariants}
                  initial="hidden"
                  animate="show"
                  exit="exit"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900 dark:text-ink-50">
                        {t("contacts.importExport.importTitle")}
                      </h2>
                      <p className="mt-1 text-sm text-slate-500 dark:text-ink-400">
                        {t("contacts.importExport.importHint")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeImportModal}
                      disabled={importBusy}
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  {importError && (
                    <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
                      {importError}
                    </div>
                  )}

                  {importResult && (
                    <div className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                      {t("contacts.importExport.importSuccess")
                        .replace("{created}", String(importResult.created))
                        .replace("{updated}", String(importResult.updated))
                        .replace("{skipped}", String(importResult.skipped))}
                    </div>
                  )}

                  {importResult && importResult.errors.length > 0 && (
                    <div className="mb-3 max-h-32 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
                      <p className="mb-1 font-semibold">{t("contacts.importExport.errorsTitle")}</p>
                      <ul className="space-y-0.5">
                        {importResult.errors.slice(0, 12).map((err) => (
                          <li key={`${err.row}-${err.reason}`}>
                            #{err.row}: {importErrorLabel(err.reason)}
                          </li>
                        ))}
                        {importResult.errors.length > 12 && (
                          <li>… +{importResult.errors.length - 12}</li>
                        )}
                      </ul>
                    </div>
                  )}

                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".csv,.xlsx,.xls,.vcf,.vcard,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/vcard"
                    className="hidden"
                    onChange={(e) => {
                      setImportFile(e.target.files?.[0] ?? null);
                      setImportError(null);
                      setImportResult(null);
                    }}
                  />

                  <button
                    type="button"
                    disabled={importBusy}
                    onClick={() => importInputRef.current?.click()}
                    className="w-full rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-4 py-6 text-sm font-medium text-slate-600 hover:border-brand-400 hover:bg-brand-50/50 disabled:opacity-50 dark:border-ink-600 dark:bg-ink-950/50 dark:text-ink-300 dark:hover:border-brand-700"
                  >
                    {importFile ? importFile.name : t("contacts.importExport.chooseFile")}
                  </button>

                  <label className="mt-4 flex items-center gap-2 text-sm text-slate-600 dark:text-ink-300">
                    <input
                      type="checkbox"
                      checked={importUpdateExisting}
                      disabled={importBusy}
                      onChange={(e) => setImportUpdateExisting(e.target.checked)}
                    />
                    {t("contacts.importExport.updateExisting")}
                  </label>

                  <div className="mt-6 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeImportModal}
                      disabled={importBusy}
                      className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-ink-700 dark:text-ink-200 dark:hover:bg-ink-800"
                    >
                      {t("contacts.cancel")}
                    </button>
                    <motion.button
                      type="button"
                      onClick={() => void submitImport()}
                      disabled={!importFile || importBusy}
                      className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
                      whileTap={{ scale: 0.97 }}
                    >
                      {importBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                      {importBusy ? t("contacts.importExport.importing") : t("contacts.importExport.importSubmit")}
                    </motion.button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {loading ? (
            <div className="flex justify-center py-16">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
            </div>
          ) : contacts.length === 0 ? (
            <motion.div
              className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white py-20 dark:border-ink-700 dark:bg-ink-900/40"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
            >
              <Users className="mb-3 h-12 w-12 text-slate-300 dark:text-ink-600" />
              <p className="text-sm text-slate-500 dark:text-ink-400">{t("contacts.empty")}</p>
            </motion.div>
          ) : (
            <motion.div
              variants={staggerItem}
              className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-ink-800 dark:bg-ink-900/40"
            >
              <div className="contacts-table-scroll">
                <table className="w-max min-w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/90 dark:border-ink-800 dark:bg-ink-900/80">
                      {canBulkDelete ? (
                        <th className="w-10 px-3 py-3">
                          <input
                            type="checkbox"
                            checked={allOnPageSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = someOnPageSelected && !allOnPageSelected;
                            }}
                            onChange={(e) => toggleSelectAllOnPage(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-ink-600"
                            aria-label={t("contacts.bulkSelectAll")}
                          />
                        </th>
                      ) : null}
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-ink-400">
                        {t("contacts.colContact")}
                      </th>
                      <th className="hidden px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 lg:table-cell dark:text-ink-400">
                        {t("contacts.colCompany")}
                      </th>
                      <th className="px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-ink-400">
                        {t("contacts.colChannel")}
                      </th>
                      <th className="hidden px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:table-cell dark:text-ink-400">
                        {t("contacts.colPipeline")}
                      </th>
                      <th className="hidden px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 xl:table-cell dark:text-ink-400">
                        {t("contacts.colOwner")}
                      </th>
                      <th className="hidden px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 lg:table-cell dark:text-ink-400">
                        {t("contacts.colTags")}
                      </th>
                      <th className="hidden px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 xl:table-cell dark:text-ink-400">
                        {t("contacts.colLastMessage")}
                      </th>
                      <th className="hidden px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 lg:table-cell dark:text-ink-400">
                        {t("contacts.colValue")}
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-ink-400">
                        {t("contacts.colScore")}
                      </th>
                      <th className="hidden px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:table-cell dark:text-ink-400">
                        {t("contacts.colSource")}
                      </th>
                      <th className="sticky right-0 z-20 whitespace-nowrap border-l border-slate-200/80 bg-slate-50/95 px-2 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)] backdrop-blur-sm dark:border-ink-700 dark:bg-ink-900/95 dark:text-ink-400 dark:shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.35)]">
                        {t("contacts.colActions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-ink-800">
                    {contacts.map((contact) => {
                      const assignedTagIds = new Set(contact.tags.map((x) => x.tag.id));
                      const availableTags = allTags.filter((x) => !assignedTagIds.has(x.id));

                      return (
                        <tr
                          key={contact.id}
                          className={clsx(
                            "group cursor-pointer transition-colors hover:bg-slate-50/90 dark:hover:bg-ink-900/70",
                            selectedIds.has(contact.id) && "bg-brand-50/40 dark:bg-brand-950/15",
                          )}
                          onClick={() => setDrawerContactId(contact.id)}
                        >
                          {canBulkDelete ? (
                            <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={selectedIds.has(contact.id)}
                                onChange={(e) => toggleContactSelected(contact.id, e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-ink-600"
                                aria-label={t("contacts.bulkSelectOne").replace("{name}", contact.name)}
                              />
                            </td>
                          ) : null}
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="relative shrink-0">
                                <ContactAvatar
                                  contactId={contact.id}
                                  name={contact.name}
                                  profilePictureUrl={contact.profilePictureUrl}
                                  className="h-10 w-10 rounded-xl text-sm"
                                />
                                <span
                                  className={clsx(
                                    "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-ink-900",
                                    contact.recentlyActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-ink-600",
                                  )}
                                  title={
                                    contact.recentlyActive ? t("contacts.online") : t("contacts.offline")
                                  }
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900 dark:text-ink-50">{contact.name}</p>
                                {formatContactPhoneForDisplay(
                                  { phone: contact.phone, mobilePhone: contact.mobilePhone },
                                  {
                                    website: t("conversationDetail.channelLabelWebsite"),
                                    telegram: t("conversationDetail.channelLabelTelegram"),
                                  },
                                ) ? (
                                  <span className="flex items-center gap-1 text-xs text-slate-500 dark:text-ink-400">
                                    <Phone className="h-3 w-3 shrink-0" />
                                    {formatContactPhoneForDisplay(
                                      { phone: contact.phone, mobilePhone: contact.mobilePhone },
                                      {
                                        website: t("conversationDetail.channelLabelWebsite"),
                                        telegram: t("conversationDetail.channelLabelTelegram"),
                                      },
                                    )}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="hidden max-w-[140px] px-3 py-3 lg:table-cell">
                            <span className="line-clamp-2 text-slate-600 dark:text-ink-300">
                              {contact.account?.name ?? t("contacts.noCompany")}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2 text-slate-600 dark:text-ink-300">
                              <ChannelIcon channel={contact.primaryChannel} />
                              <span className="max-w-[100px] truncate text-xs">
                                {contact.inboxName ?? tChannel(contact.primaryChannel ?? "API")}
                              </span>
                            </div>
                          </td>
                          <td className="hidden px-3 py-3 md:table-cell" onClick={(e) => e.stopPropagation()}>
                            <div className="relative">
                              <button
                                type="button"
                                ref={stagePickerFor === contact.id ? dropdownAnchorRef : undefined}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  dropdownAnchorRef.current = e.currentTarget;
                                  setTagPickerFor(null);
                                  setStagePickerFor(stagePickerFor === contact.id ? null : contact.id);
                                }}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium hover:opacity-90"
                                style={
                                  contact.pipelineStage
                                    ? {
                                        backgroundColor: `${contact.pipelineStage.color}20`,
                                        color: contact.pipelineStage.color,
                                      }
                                    : undefined
                                }
                              >
                                {contact.pipelineStage ? (
                                  <>
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: contact.pipelineStage.color }}
                                    />
                                    <span className="truncate">{contact.pipelineStage.name}</span>
                                    <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
                                  </>
                                ) : (
                                  <span className="flex items-center gap-1 border border-dashed border-slate-300 px-2 py-0.5 text-slate-400 dark:border-ink-600 dark:text-ink-500">
                                    <Plus className="h-3 w-3" />
                                    {t("contacts.stage")}
                                  </span>
                                )}
                              </button>
                              <AnimatePresence>
                                {stagePickerFor === contact.id && (
                                  <DropdownPortal anchorRef={dropdownAnchorRef} onClose={() => setStagePickerFor(null)}>
                                    <motion.div
                                      className="w-48 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-ink-700 dark:bg-ink-900"
                                      variants={dropdownVariants}
                                      initial="hidden"
                                      animate="show"
                                      exit="exit"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => setStage(contact.id, null)}
                                        className="block w-full px-3 py-1.5 text-left text-sm text-slate-400 hover:bg-slate-50 dark:text-ink-500 dark:hover:bg-ink-800"
                                      >
                                        {t("contacts.noStage")}
                                      </button>
                                      {allStages.map((stage) => (
                                        <button
                                          key={stage.id}
                                          type="button"
                                          onClick={() => setStage(contact.id, stage.id)}
                                          className={clsx(
                                            "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-ink-200 dark:hover:bg-ink-800",
                                            (contact.pipelineStage?.leadTypeId ?? contact.pipelineStage?.id) ===
                                              stage.id && "bg-slate-50 font-medium dark:bg-ink-800 dark:text-ink-100",
                                          )}
                                        >
                                          <span
                                            className="h-2.5 w-2.5 rounded-full"
                                            style={{ backgroundColor: stage.color }}
                                          />
                                          {stage.name}
                                        </button>
                                      ))}
                                    </motion.div>
                                  </DropdownPortal>
                                )}
                              </AnimatePresence>
                            </div>
                          </td>
                          <td className="hidden max-w-[120px] px-3 py-3 xl:table-cell">
                            <span className="truncate text-slate-600 dark:text-ink-300">
                              {contact.assignedTo?.name ?? "—"}
                            </span>
                          </td>
                          <td className="hidden px-3 py-3 lg:table-cell" onClick={(e) => e.stopPropagation()}>
                            <div className="flex max-w-[180px] flex-wrap items-center gap-1">
                              <AnimatePresence mode="popLayout">
                                {filterTagsForDisplay(contact.tags).map(({ tag }) => (
                                  <motion.span
                                    key={tag.id}
                                    layout
                                    initial={{ opacity: 0, scale: 0.8 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    exit={{ opacity: 0, scale: 0.8 }}
                                    transition={{ duration: 0.2 }}
                                    className="inline-flex items-center gap-0.5 rounded-full py-0.5 pl-2 pr-1 text-[10px] font-medium"
                                    style={{
                                      backgroundColor: `${tag.color}20`,
                                      color: tag.color,
                                    }}
                                  >
                                    <Tag className="h-2 w-2.5" />
                                    <span className="max-w-[72px] truncate">{tag.name}</span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        removeTag(contact.id, tag.id);
                                      }}
                                      className="ml-0.5 rounded-full p-0.5 opacity-50 hover:opacity-100"
                                    >
                                      <X className="h-2.5 w-2.5" />
                                    </button>
                                  </motion.span>
                                ))}
                              </AnimatePresence>
                              {availableTags.length > 0 && (
                                <div className="relative">
                                  <button
                                    type="button"
                                    ref={tagPickerFor === contact.id ? dropdownAnchorRef : undefined}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      dropdownAnchorRef.current = e.currentTarget;
                                      setStagePickerFor(null);
                                      setTagPickerFor(tagPickerFor === contact.id ? null : contact.id);
                                    }}
                                    className="rounded-full border border-dashed border-slate-300 p-0.5 text-slate-400 dark:border-ink-600 dark:text-ink-500"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                  <AnimatePresence>
                                    {tagPickerFor === contact.id && (
                                      <DropdownPortal anchorRef={dropdownAnchorRef} onClose={() => setTagPickerFor(null)}>
                                        <motion.div
                                          className="w-48 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-ink-700 dark:bg-ink-900"
                                          variants={dropdownVariants}
                                          initial="hidden"
                                          animate="show"
                                          exit="exit"
                                        >
                                          <p className="px-3 py-1.5 text-xs font-medium text-slate-400 dark:text-ink-500">
                                            {t("contacts.addTag")}
                                          </p>
                                          {availableTags.map((tag) => (
                                            <button
                                              key={tag.id}
                                              type="button"
                                              onClick={() => addTag(contact.id, tag.id)}
                                              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50 dark:text-ink-200 dark:hover:bg-ink-800"
                                            >
                                              <span
                                                className="h-2.5 w-2.5 rounded-full"
                                                style={{ backgroundColor: tag.color }}
                                              />
                                              {tag.name}
                                            </button>
                                          ))}
                                        </motion.div>
                                      </DropdownPortal>
                                    )}
                                  </AnimatePresence>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="hidden max-w-[200px] px-3 py-3 xl:table-cell">
                            {contact.lastMessage ? (
                              <div className="space-y-0.5">
                                <p className="line-clamp-2 text-xs text-slate-600 dark:text-ink-300">
                                  {contact.lastMessage.direction === "OUTBOUND" ? "↗ " : "↙ "}
                                  {contact.lastMessage.preview || `(${contact.lastMessage.type})`}
                                </p>
                                <time
                                  className="text-[10px] text-slate-400 dark:text-ink-500"
                                  dateTime={contact.lastMessage.createdAt}
                                >
                                  {format(new Date(contact.lastMessage.createdAt), "PPp", { locale: dateLocale })}
                                </time>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-ink-500">—</span>
                            )}
                          </td>
                          <td className="hidden px-3 py-3 lg:table-cell">
                            {contact.openDealCount > 0 ? (
                              <span className="text-xs font-medium text-slate-800 dark:text-ink-200">
                                {formatMoney(contact.openDealsTotalCents, contact.openDealsCurrency)}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-ink-500">—</span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <div className="h-2 w-14 overflow-hidden rounded-full bg-slate-100 dark:bg-ink-800">
                                <div
                                  className="h-full rounded-full bg-brand-500 transition-all"
                                  style={{ width: `${contact.engagementScore}%` }}
                                />
                              </div>
                              <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-ink-200">
                                {contact.engagementScore}
                              </span>
                            </div>
                          </td>
                          <td className="hidden px-3 py-3 md:table-cell">
                            <span className="line-clamp-2 text-xs text-slate-500 dark:text-ink-400">
                              {contact.lifecycleStage ?? t("contacts.sourceUnknown")}
                            </span>
                          </td>
                          <td
                            className="sticky right-0 z-20 whitespace-nowrap border-l border-slate-200/80 bg-white px-2 py-2 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)] group-hover:bg-slate-50/90 dark:border-ink-700 dark:bg-ink-900/40 dark:shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.35)] dark:group-hover:bg-ink-900/70"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex flex-nowrap items-center gap-0.5">
                              {resolveContactDialPhone(contact) ? (
                                <TelephonyCallButton
                                  phone={resolveContactDialPhone(contact)!}
                                  contactId={contact.id}
                                  iconOnly
                                  stopPropagation
                                />
                              ) : null}
                              <button
                                type="button"
                                onClick={() =>
                                  setQuickContact({ id: contact.id, name: contact.name, phone: contact.phone })
                                }
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:border-brand-700 dark:hover:text-brand-300"
                                title={t("contacts.quickMessage")}
                                aria-label={t("contacts.quickMessage")}
                              >
                                <Send className="h-3.5 w-3.5" />
                              </button>
                              {nvoipSmsEnabled ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNvoipSmsContact({
                                      id: contact.id,
                                      name: contact.name,
                                      phone: contact.phone,
                                    })
                                  }
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:border-brand-700 dark:hover:text-brand-300"
                                  title={t("nvoip.sms.send")}
                                  aria-label={t("nvoip.sms.send")}
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                              {nvoipWhatsappEnabled ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNvoipWaContact({
                                      id: contact.id,
                                      name: contact.name,
                                      phone: contact.phone,
                                    })
                                  }
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:border-brand-700 dark:hover:text-brand-300"
                                  title={t("nvoip.whatsapp.send")}
                                  aria-label={t("nvoip.whatsapp.send")}
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={deleteBusy && deleteTarget?.id === contact.id}
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget({ id: contact.id, name: contact.name });
                                }}
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 shadow-sm hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50 dark:bg-ink-900 dark:text-red-400 dark:hover:bg-red-950/40"
                                title={t("contacts.deleteContact")}
                                aria-label={t("contacts.deleteContact")}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {total > CONTACTS_PAGE_SIZE ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 dark:border-ink-800">
                  <p className="text-xs text-slate-500 dark:text-ink-400">
                    {t("contacts.paginationSummary")
                      .replace("{from}", String(rangeFrom))
                      .replace("{to}", String(rangeTo))
                      .replace("{total}", String(total))}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1 || loading}
                      onClick={() => void loadContacts(search, true, page - 1)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:bg-ink-800"
                    >
                      {t("contacts.paginationPrev")}
                    </button>
                    <span className="min-w-[4.5rem] text-center text-xs tabular-nums text-slate-500 dark:text-ink-400">
                      {page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages || loading}
                      onClick={() => void loadContacts(search, true, page + 1)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200 dark:hover:bg-ink-800"
                    >
                      {t("contacts.paginationNext")}
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="border-t border-slate-100 px-4 py-2 text-center text-xs text-slate-400 dark:border-ink-800 dark:text-ink-500">
                {t("contacts.footerHint")}{" "}
                <Link to="/crm" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
                  {t("contacts.footerKanban")}
                </Link>
              </div>
            </motion.div>
          )}
        </motion.div>
      </div>

      <ContactProfileDrawer
        contactId={drawerContactId}
        open={drawerContactId != null}
        onClose={() => setDrawerContactId(null)}
        onQuickMessage={(c) => {
          setQuickContact(c);
          setDrawerContactId(null);
        }}
        onRequestDelete={(c) => {
          setDeleteError(null);
          setDeleteTarget(c);
        }}
        tChannel={tChannel}
      />

      <ContactQuickMessageModal
        open={quickContact != null}
        onClose={() => setQuickContact(null)}
        contact={quickContact}
      />
      <ContactNvoipSmsModal
        open={nvoipSmsContact != null}
        onClose={() => setNvoipSmsContact(null)}
        contact={nvoipSmsContact}
      />
      <ContactNvoipWaTemplateModal
        open={nvoipWaContact != null}
        onClose={() => setNvoipWaContact(null)}
        contact={nvoipWaContact}
      />

      <ConfirmDialog
        open={deleteTarget != null}
        title={t("contacts.deleteTitle")}
        message={
          deleteTarget ? t("contacts.deleteConfirm").replace("{name}", deleteTarget.name) : ""
        }
        confirmLabel={t("contacts.deleteContact")}
        variant="danger"
        loading={deleteBusy}
        error={deleteError}
        onConfirm={() => void confirmDeleteContact()}
        onCancel={() => {
          if (!deleteBusy) setDeleteTarget(null);
        }}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={t("contacts.bulkDeleteTitle")}
        message={t("contacts.bulkDeleteConfirm").replace("{count}", String(selectedIds.size))}
        confirmLabel={t("contacts.bulkDelete")}
        variant="danger"
        loading={deleteBusy}
        error={deleteError}
        onConfirm={() => void confirmBulkDeleteContacts()}
        onCancel={() => {
          if (!deleteBusy) {
            setBulkDeleteOpen(false);
            setDeleteError(null);
          }
        }}
      />
    </PageTransition>
  );
}

function computeDropdownPosition(
  anchor: HTMLElement,
  panel: HTMLDivElement | null,
): { top: number; left: number; maxHeight: number } {
  const rect = anchor.getBoundingClientRect();
  const viewportPad = 8;
  const gap = 4;
  const panelWidth = panel?.offsetWidth ?? 192;
  const panelHeight = panel?.offsetHeight ?? 240;
  const spaceBelow = window.innerHeight - rect.bottom - viewportPad;
  const spaceAbove = rect.top - viewportPad;
  const openUp = spaceBelow < Math.min(panelHeight, 256) && spaceAbove > spaceBelow;
  const maxHeight = Math.max(120, Math.min(256, openUp ? spaceAbove - gap : spaceBelow - gap));
  const top = openUp ? Math.max(viewportPad, rect.top - maxHeight - gap) : rect.bottom + gap;
  let left = rect.left;
  if (left + panelWidth > window.innerWidth - viewportPad) {
    left = window.innerWidth - panelWidth - viewportPad;
  }
  left = Math.max(viewportPad, left);
  return { top, left, maxHeight };
}

function DropdownPortal({
  children,
  onClose,
  anchorRef,
}: {
  children: React.ReactNode;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);

  const updatePosition = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    setPos(computeDropdownPosition(el, ref.current));
  }, [anchorRef]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition, children]);

  useEffect(() => {
    const onReposition = () => updatePosition();
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [updatePosition]);

  useEffect(() => {
    const panel = ref.current;
    if (!panel || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => updatePosition());
    observer.observe(panel);
    return () => observer.disconnect();
  }, [updatePosition]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose, anchorRef]);

  const anchor = anchorRef.current;
  if (!anchor) return null;
  const layout = pos ?? computeDropdownPosition(anchor, null);

  return createPortal(
    <div
      ref={ref}
      className="fixed z-[200] overflow-y-auto overscroll-contain"
      style={{ top: layout.top, left: layout.left, maxHeight: layout.maxHeight }}
    >
      {children}
    </div>,
    document.body,
  );
}
