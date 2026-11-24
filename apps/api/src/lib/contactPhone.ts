import {
  normalizeContactPhoneIntl,
  type NormalizeContactPhoneOptions,
} from "@openconduit/shared";

export type { NormalizeContactPhoneOptions };

/**
 * Detecta telefone digitado no cadastro de contato (com espaços, hífen, parênteses)
 * e devolve E.164. Números com `+` ou prefixo `00` seguem o país informado.
 * Número nacional exige `countryCallingCode` (padrão 55).
 */
export function normalizeContactPhone(
  raw: string,
  options?: NormalizeContactPhoneOptions,
): string | null {
  return normalizeContactPhoneIntl(raw, options);
}

/**
 * Variantes do termo de busca para achar o mesmo número gravado em E.164,
 * mesmo com espaços, hífen ou +55. Não altera o valor persistido.
 */
export function contactPhoneSearchTokens(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const tokens = new Set<string>([trimmed]);
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length >= 8) {
    tokens.add(digits);
    if (digits.startsWith("00") && digits.length > 10) {
      tokens.add(digits.slice(2));
      tokens.add(`+${digits.slice(2)}`);
    } else {
      tokens.add(`+${digits}`);
    }
    const normalized = normalizeContactPhone(trimmed);
    if (normalized) tokens.add(normalized);
    if (digits.startsWith("55") && digits.length >= 12) {
      const national = digits.slice(2);
      if (national.length >= 10) {
        tokens.add(national);
        tokens.add(`+55${national}`);
      }
    }
  }
  return [...tokens];
}