export type PhoneCountry = {
  iso2: string;
  /** Nome curto para UI (pt/en misto aceitável; web pode traduzir depois). */
  name: string;
  callingCode: string;
};

/** DDDs brasileiros (Anatel) — só na normalização nacional BR. */
const BR_DDD = new Set([
  "11", "12", "13", "14", "15", "16", "17", "18", "19",
  "21", "22", "24", "27", "28",
  "31", "32", "33", "34", "35", "37", "38",
  "41", "42", "43", "44", "45", "46", "47", "48", "49",
  "51", "53", "54", "55",
  "61", "62", "63", "64", "65", "66", "67", "68", "69",
  "71", "73", "74", "75", "77", "79",
  "81", "82", "83", "84", "85", "86", "87", "88", "89",
  "91", "92", "93", "94", "95", "96", "97", "98", "99",
]);

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { iso2: "BR", name: "Brasil", callingCode: "55" },
  { iso2: "US", name: "Estados Unidos", callingCode: "1" },
  { iso2: "CA", name: "Canadá", callingCode: "1" },
  { iso2: "PT", name: "Portugal", callingCode: "351" },
  { iso2: "ES", name: "Espanha", callingCode: "34" },
  { iso2: "AR", name: "Argentina", callingCode: "54" },
  { iso2: "UY", name: "Uruguai", callingCode: "598" },
  { iso2: "PY", name: "Paraguai", callingCode: "595" },
  { iso2: "BO", name: "Bolívia", callingCode: "591" },
  { iso2: "CL", name: "Chile", callingCode: "56" },
  { iso2: "CO", name: "Colômbia", callingCode: "57" },
  { iso2: "PE", name: "Peru", callingCode: "51" },
  { iso2: "VE", name: "Venezuela", callingCode: "58" },
  { iso2: "EC", name: "Equador", callingCode: "593" },
  { iso2: "MX", name: "México", callingCode: "52" },
  { iso2: "GB", name: "Reino Unido", callingCode: "44" },
  { iso2: "FR", name: "França", callingCode: "33" },
  { iso2: "DE", name: "Alemanha", callingCode: "49" },
  { iso2: "IT", name: "Itália", callingCode: "39" },
  { iso2: "NL", name: "Países Baixos", callingCode: "31" },
  { iso2: "BE", name: "Bélgica", callingCode: "32" },
  { iso2: "CH", name: "Suíça", callingCode: "41" },
  { iso2: "AT", name: "Áustria", callingCode: "43" },
  { iso2: "IE", name: "Irlanda", callingCode: "353" },
  { iso2: "SE", name: "Suécia", callingCode: "46" },
  { iso2: "NO", name: "Noruega", callingCode: "47" },
  { iso2: "DK", name: "Dinamarca", callingCode: "45" },
  { iso2: "FI", name: "Finlândia", callingCode: "358" },
  { iso2: "PL", name: "Polónia", callingCode: "48" },
  { iso2: "CZ", name: "Chéquia", callingCode: "420" },
  { iso2: "RU", name: "Rússia", callingCode: "7" },
  { iso2: "TR", name: "Turquia", callingCode: "90" },
  { iso2: "IL", name: "Israel", callingCode: "972" },
  { iso2: "AE", name: "Emirados", callingCode: "971" },
  { iso2: "SA", name: "Arábia Saudita", callingCode: "966" },
  { iso2: "IN", name: "Índia", callingCode: "91" },
  { iso2: "CN", name: "China", callingCode: "86" },
  { iso2: "JP", name: "Japão", callingCode: "81" },
  { iso2: "KR", name: "Coreia do Sul", callingCode: "82" },
  { iso2: "AU", name: "Austrália", callingCode: "61" },
  { iso2: "NZ", name: "Nova Zelândia", callingCode: "64" },
  { iso2: "ZA", name: "África do Sul", callingCode: "27" },
  { iso2: "AO", name: "Angola", callingCode: "244" },
  { iso2: "MZ", name: "Moçambique", callingCode: "258" },
  { iso2: "CV", name: "Cabo Verde", callingCode: "238" },
];

const CALLING_CODES_LONGEST_FIRST = [
  ...new Set(PHONE_COUNTRIES.map((c) => c.callingCode)),
].sort((a, b) => b.length - a.length);

const ISO_BY_CALLING_CODE = new Map<string, string>();
for (const row of PHONE_COUNTRIES) {
  if (!ISO_BY_CALLING_CODE.has(row.callingCode)) {
    ISO_BY_CALLING_CODE.set(row.callingCode, row.iso2);
  }
}

export function phoneCountryFlagEmoji(iso2: string): string {
  const code = iso2.trim().toUpperCase();
  if (code.length !== 2) return "🌐";
  const chars = [...code].map((c) => 0x1f1e6 + (c.charCodeAt(0) - 65));
  return String.fromCodePoint(...chars);
}

export function phoneCountryByIso(iso2: string): PhoneCountry | undefined {
  const key = iso2.trim().toUpperCase();
  return PHONE_COUNTRIES.find((c) => c.iso2 === key);
}

export function phoneCountryCallingCode(iso2: string, fallback = "55"): string {
  return phoneCountryByIso(iso2)?.callingCode ?? fallback;
}

export function detectCountryFromE164(e164: string): PhoneCountry | null {
  const digits = e164.replace(/^\+/, "").replace(/\D/g, "");
  if (!digits) return null;
  for (const code of CALLING_CODES_LONGEST_FIRST) {
    if (digits.startsWith(code)) {
      const iso = ISO_BY_CALLING_CODE.get(code);
      if (!iso) return null;
      const match = phoneCountryByIso(iso);
      if (match) return match;
    }
  }
  return null;
}

export function splitE164ToCountryAndNational(e164: string): {
  country: PhoneCountry;
  nationalDigits: string;
} | null {
  const trimmed = e164.trim();
  if (!trimmed.startsWith("+")) return null;
  const digits = trimmed.replace(/\D/g, "");
  const country = detectCountryFromE164(`+${digits}`);
  if (!country) return null;
  const nationalDigits = digits.slice(country.callingCode.length);
  if (!nationalDigits) return null;
  return { country, nationalDigits };
}

/**
 * Ao colar/digitar com `+` ou `00`, extrai país (DDI) e parte nacional — mesmo antes de E.164 completo.
 */
export function parseInternationalPhoneInput(raw: string): { iso: string; national: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digitsOnly = trimmed.replace(/\D/g, "");
  const looksIntl = trimmed.includes("+") || digitsOnly.startsWith("00");
  if (!looksIntl) return null;

  const e164 = normalizeContactPhoneIntl(trimmed, { countryCallingCode: "55" });
  if (e164) {
    const split = splitE164ToCountryAndNational(e164);
    if (split) return { iso: split.country.iso2, national: split.nationalDigits };
  }

  let compact = trimmed.replace(/[^\d+]/g, "");
  if (compact.startsWith("00") && compact.length > 2) compact = `+${compact.slice(2)}`;
  if (!compact.startsWith("+")) return null;

  const country = detectCountryFromE164(compact);
  if (!country) return null;
  const allDigits = compact.slice(1).replace(/\D/g, "");
  const national = allDigits.slice(country.callingCode.length);
  return { iso: country.iso2, national };
}

function validateE164Shape(e164: string): boolean {
  if (!/^\+\d{8,15}$/.test(e164)) return false;
  return detectCountryFromE164(e164) != null;
}

function normalizeBrazilNational(digits: string, trimmedRaw: string): string | null {
  let local = digits;
  const hadTrunkZero = local.startsWith("0") && (local.length === 11 || local.length === 12);
  if (hadTrunkZero) local = local.slice(1);

  const formatted = /[^\d+]/.test(trimmedRaw);
  const ddd = local.slice(0, 2);
  const brMobile = local.length === 11 && BR_DDD.has(ddd) && local[2] === "9";
  const brLandline = local.length === 10 && BR_DDD.has(ddd) && /^[2-5]$/.test(local[2] ?? "");
  if (brMobile || ((formatted || hadTrunkZero) && brLandline)) {
    const e164 = `+55${local}`;
    return validateE164Shape(e164) ? e164 : null;
  }

  if (local.startsWith("55") && (local.length === 12 || local.length === 13) && BR_DDD.has(local.slice(2, 4))) {
    const e164 = `+${local}`;
    return validateE164Shape(e164) ? e164 : null;
  }

  return null;
}

export type NormalizeContactPhoneOptions = {
  /** DDI quando o utilizador digita só o número nacional (padrão Brasil). */
  countryCallingCode?: string;
};

/**
 * Corrige `+00351…` (prefixo `00` a seguir ao `+`) ou `00351…` — E.164 válido é `+351…`.
 * Não altera `+55…` nem outros números já corretos.
 */
export function collapseInternationalDialPrefix(value: string): string {
  const compact = value.replace(/[^\d+]/g, "");
  if (!compact) return compact;

  if (compact.startsWith("+")) {
    const rest = compact.slice(1);
    if (rest.startsWith("00") && rest.length > 4) {
      return `+${rest.slice(2)}`;
    }
    return compact;
  }

  if (compact.startsWith("00") && compact.length > 4) {
    return `+${compact.slice(2)}`;
  }

  return compact;
}

/**
 * Normaliza telefone de contato para E.164 compatível com Meta WhatsApp (`to`).
 * Exige DDI conhecido — não acrescenta `+` cegamente a dígitos ambíguos.
 */
export function normalizeContactPhoneIntl(
  raw: string,
  options?: NormalizeContactPhoneOptions,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const defaultCode = (options?.countryCallingCode ?? "55").replace(/\D/g, "") || "55";

  const compact = collapseInternationalDialPrefix(trimmed);
  if (compact.startsWith("+")) {
    const digits = compact.slice(1);
    if (!/^\d{7,15}$/.test(digits)) return null;
    const e164 = `+${digits}`;
    return validateE164Shape(e164) ? e164 : null;
  }

  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  if (digits.startsWith("00") && digits.length > 4) {
    const intlDigits = digits.slice(2);
    if (!/^\d{7,15}$/.test(intlDigits)) return null;
    const e164 = `+${intlDigits}`;
    return validateE164Shape(e164) ? e164 : null;
  }

  if (defaultCode === "55") {
    const br = normalizeBrazilNational(digits, trimmed);
    if (br) return br;
    return null;
  }

  let national = digits;
  if (national.startsWith("0")) national = national.replace(/^0+/, "");
  if (!national) return null;

  if (national.startsWith(defaultCode) && national.length > defaultCode.length + 5) {
    const e164 = `+${national}`;
    return validateE164Shape(e164) ? e164 : null;
  }

  const composed = `+${defaultCode}${national}`;
  if (!/^\+\d{8,15}$/.test(composed)) return null;
  return validateE164Shape(composed) ? composed : null;
}

/** Válido para envio WhatsApp (E.164 com DDI reconhecido). */
export function isWhatsAppReadyE164(e164: string | null | undefined): boolean {
  if (!e164) return false;
  return validateE164Shape(e164.trim());
}

/**
 * Dígitos E.164 exigidos pela Meta Cloud API no campo `to` (sem `+`, espaços ou hífens).
 * Re-normaliza números já gravados com formatação ou `wa_id` só com dígitos.
 */
export function formatMetaWhatsAppRecipient(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("@")) return null;

  const toE164 = (input: string): string | null => {
    const normalized = normalizeContactPhoneIntl(input, { countryCallingCode: "55" });
    if (normalized && isWhatsAppReadyE164(normalized)) return normalized;
    const digits = input.replace(/\D/g, "");
    if (digits.length < 8) return null;
    const intl = `+${digits}`;
    if (isWhatsAppReadyE164(intl)) return intl;
    return null;
  };

  let e164: string | null = null;
  if (trimmed.startsWith("+") || trimmed.startsWith("00") || /[^\d]/.test(trimmed)) {
    e164 = toE164(trimmed);
  } else {
    e164 = toE164(trimmed) ?? toE164(`+${trimmed.replace(/\D/g, "")}`);
  }

  if (!e164) return null;
  return e164.replace(/\D/g, "");
}

/** Destino de envio Meta: prefere `waId` da Meta quando bate com E.164 válido. */
export function pickMetaWhatsAppSendTo(phone: string, waId?: string | null): string | null {
  const candidates: string[] = [];
  const wa = waId?.trim();
  if (wa && !wa.includes("@")) candidates.push(wa);
  candidates.push(phone.trim());

  for (const raw of candidates) {
    const digits = formatMetaWhatsAppRecipient(raw);
    if (digits) return `+${digits}`;
  }
  return null;
}

/** IDs aceitos em `context.message_id` na Cloud API. */
export function isMetaQuotedProviderMessageId(id: string | null | undefined): boolean {
  const t = id?.trim() ?? "";
  return t.length > 12 && /^wamid\./i.test(t);
}