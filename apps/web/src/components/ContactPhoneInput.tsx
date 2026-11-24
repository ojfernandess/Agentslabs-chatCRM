import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import {
  PHONE_COUNTRIES,
  normalizeContactPhoneIntl,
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

function detectCountryFromPaste(raw: string): { iso: string; national: string } | null {
  const compact = raw.replace(/[^\d+]/g, "");
  if (compact.startsWith("+")) {
    const split = splitE164ToCountryAndNational(compact);
    if (split) return { iso: split.country.iso2, national: split.nationalDigits };
  }
  if (raw.trim().replace(/\D/g, "").startsWith("00")) {
    const e164 = normalizeContactPhoneIntl(raw, { countryCallingCode: "55" });
    if (e164) {
      const split = splitE164ToCountryAndNational(e164);
      if (split) return { iso: split.country.iso2, national: split.nationalDigits };
    }
  }
  return null;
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

  useEffect(() => {
    setCountryIso(value.countryIso || defaultCountryIso);
    setInput(value.input);
  }, [value.countryIso, value.input, defaultCountryIso]);

  const previewE164 = useMemo(() => resolveState(input, countryIso).e164, [input, countryIso]);

  const applyInput = (nextInput: string, nextIso = countryIso) => {
    const pasted = detectCountryFromPaste(nextInput);
    const iso = pasted?.iso ?? nextIso;
    const national = pasted?.national ?? nextInput;
    setCountryIso(iso);
    setInput(national);
    onChange(resolveState(national, iso));
  };

  const onCountryChange = (iso: string) => {
    setCountryIso(iso);
    onChange(resolveState(input, iso));
  };

  const country = phoneCountryByIso(countryIso) ?? phoneCountryByIso("BR")!;

  return (
    <div className={clsx("space-y-1", className)}>
      <div className="flex gap-2">
        <div className="relative shrink-0">
          <select
            aria-label={t("contactPhone.countryLabel")}
            value={countryIso}
            disabled={disabled}
            onChange={(e) => onCountryChange(e.target.value)}
            className="max-w-[7.5rem] appearance-none rounded-lg border border-gray-200 bg-white py-2 pl-2 pr-7 text-sm dark:border-ink-600 dark:bg-ink-950 dark:text-ink-100"
          >
            {SORTED_COUNTRIES.map((row) => (
              <option key={row.iso2} value={row.iso2}>
                {phoneCountryFlagEmoji(row.iso2)} +{row.callingCode}
              </option>
            ))}
          </select>
        </div>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoFocus={autoFocus}
          disabled={disabled}
          value={input}
          onChange={(e) => applyInput(e.target.value)}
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