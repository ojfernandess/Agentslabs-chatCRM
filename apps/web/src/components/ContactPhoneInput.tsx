import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import {
  PHONE_COUNTRIES,
  normalizeContactPhoneIntl,
  parseInternationalPhoneInput,
  phoneCountryByIso,
  phoneCountryCallingCode,
  phoneCountryFlagEmoji,
  splitE164ToCountryAndNational,
  isWhatsAppReadyE164,
  type PhoneCountry,
} from "@openconduit/shared";
import { useI18n } from "@/i18n/I18nProvider";

const SORTED_COUNTRIES: PhoneCountry[] = [
  ...PHONE_COUNTRIES.filter((c) => c.iso2 === "BR"),
  ...PHONE_COUNTRIES.filter((c) => c.iso2 !== "BR").sort((a, b) => a.name.localeCompare(b.name, "pt")),
];

export type ContactPhoneFieldState = {
  countryIso: string;
  /** Número nacional ou colado com + / 00. */
  input: string;
  e164: string | null;
  valid: boolean;
};

export function createEmptyContactPhoneState(defaultIso = "BR"): ContactPhoneFieldState {
  return { countryIso: defaultIso, input: "", e164: null, valid: false };
}

export function contactPhoneStateFromE164(
  e164: string,
  fallbackIso = "BR",
): ContactPhoneFieldState {
  const split = splitE164ToCountryAndNational(e164);
  if (split) {
    const input = split.nationalDigits;
    return {
      countryIso: split.country.iso2,
      input,
      e164,
      valid: isWhatsAppReadyE164(e164),
    };
  }
  return { countryIso: fallbackIso, input: e164.replace(/\D/g, ""), e164: null, valid: false };
}

function resolveState(input: string, countryIso: string): ContactPhoneFieldState {
  const trimmed = input.trim();
  const callingCode = phoneCountryCallingCode(countryIso);
  const e164 = trimmed
    ? normalizeContactPhoneIntl(trimmed, { countryCallingCode: callingCode })
    : null;
  return {
    countryIso,
    input,
    e164,
    valid: isWhatsAppReadyE164(e164),
  };
}

export function ContactPhoneInput({
  value,
  onChange,
  defaultCountryIso = "BR",
  className,
  inputClassName,
  disabled,
  autoFocus,
  onKeyDown,
  id,
}: {
  value: ContactPhoneFieldState;
  onChange: (next: ContactPhoneFieldState) => void;
  defaultCountryIso?: string;
  className?: string;
  inputClassName?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  id?: string;
}) {
  const { t } = useI18n();
  const [countryIso, setCountryIso] = useState(value.countryIso || defaultCountryIso);
  const [input, setInput] = useState(value.input);
  const [countryOpen, setCountryOpen] = useState(false);
  const countryPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCountryIso(value.countryIso || defaultCountryIso);
    setInput(value.input);
  }, [value.countryIso, value.input, defaultCountryIso]);

  useEffect(() => {
    if (!countryOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (countryPickerRef.current?.contains(e.target as Node)) return;
      setCountryOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [countryOpen]);

  const previewE164 = useMemo(() => resolveState(input, countryIso).e164, [input, countryIso]);

  const commit = (national: string, iso: string) => {
    setCountryIso(iso);
    setInput(national);
    onChange(resolveState(national, iso));
  };

  const applyRawInput = (nextInput: string) => {
    const intl = parseInternationalPhoneInput(nextInput);
    if (intl) {
      commit(intl.national, intl.iso);
      return;
    }
    commit(nextInput, countryIso);
  };

  const onCountryChange = (iso: string) => {
    setCountryOpen(false);
    commit(input, iso);
  };

  const country = phoneCountryByIso(countryIso) ?? phoneCountryByIso("BR")!;

  return (
    <div className={clsx("space-y-1", className)}>
      <div className="flex gap-2">
        <div ref={countryPickerRef} className="relative shrink-0">
          <button
            type="button"
            disabled={disabled}
            aria-label={t("contactPhone.countryLabel")}
            aria-expanded={countryOpen}
            onClick={() => setCountryOpen((open) => !open)}
            className="flex min-w-[5.25rem] items-center gap-1 rounded-lg border border-gray-200 bg-white py-2 pl-2 pr-1.5 text-sm hover:bg-gray-50 disabled:opacity-50 dark:border-ink-600 dark:bg-ink-950 dark:hover:bg-ink-900"
          >
            <span
              className="text-xl leading-none"
              aria-hidden
              title={country.name}
            >
              {phoneCountryFlagEmoji(countryIso)}
            </span>
            <span className="text-xs font-semibold text-gray-800 dark:text-ink-100">+{country.callingCode}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-500 dark:text-ink-400" />
          </button>
          {countryOpen ? (
            <CountryPickerList onPick={onCountryChange} />
          ) : null}
        </div>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoFocus={autoFocus}
          disabled={disabled}
          value={input}
          onChange={(e) => applyRawInput(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (!text?.trim()) return;
            const intl = parseInternationalPhoneInput(text);
            if (intl) {
              e.preventDefault();
              commit(intl.national, intl.iso);
            }
          }}
          onKeyDown={onKeyDown}
          placeholder={country.iso2 === "BR" ? "(11) 99999-9999" : t("contactPhone.nationalPlaceholder")}
          className={clsx(
            "min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-950 dark:text-ink-100 dark:placeholder:text-ink-500",
            inputClassName,
          )}
        />
      </div>
      <p className="text-[11px] text-gray-500 dark:text-ink-400">
        {previewE164 ? (
          <span>
            {t("contactPhone.preview")}: <span className="font-mono text-gray-700 dark:text-ink-200">{previewE164}</span>
          </span>
        ) : (
          t("contactPhone.hint")
        )}
      </p>
    </div>
  );
}

function CountryPickerList({ onPick }: { onPick: (iso: string) => void }) {
  return (
    <div
      className="absolute left-0 z-[100] mt-1 max-h-60 w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-ink-600 dark:bg-ink-900"
      role="listbox"
    >
      {SORTED_COUNTRIES.map((row) => (
        <button
          key={row.iso2}
          type="button"
          role="option"
          onClick={() => onPick(row.iso2)}
          className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-ink-800"
        >
          <span className="w-7 shrink-0 text-center text-xl leading-none" aria-hidden>
            {phoneCountryFlagEmoji(row.iso2)}
          </span>
          <span className="min-w-0 flex-1 truncate text-gray-900 dark:text-ink-100">{row.name}</span>
          <span className="shrink-0 text-xs font-medium text-gray-500 dark:text-ink-400">+{row.callingCode}</span>
        </button>
      ))}
    </div>
  );
}

export function contactPhoneApiPayload(state: ContactPhoneFieldState): {
  phone: string;
  phoneCountryIso?: string;
} {
  const phone = state.e164 ?? state.input.trim();
  return {
    phone,
    phoneCountryIso: state.countryIso,
  };
}