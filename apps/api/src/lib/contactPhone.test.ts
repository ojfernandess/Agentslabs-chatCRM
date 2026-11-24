import test from "node:test";
import assert from "node:assert/strict";
import {
  formatMetaWhatsAppRecipient,
  isMetaQuotedProviderMessageId,
  parseInternationalPhoneInput,
  pickMetaWhatsAppSendTo,
} from "@openconduit/shared";
import { contactPhoneSearchTokens, normalizeContactPhone } from "./contactPhone.js";

test("normalizeContactPhone accepts spaced Brazilian mobile +55 11 94802-7351", () => {
  assert.equal(normalizeContactPhone("+55 11 94802-7351"), "+5511948027351");
  assert.equal(normalizeContactPhone("+55 (11) 94802-7351"), "+5511948027351");
  assert.equal(normalizeContactPhone("55 11 94802-7351"), "+5511948027351");
  assert.equal(normalizeContactPhone("(11) 94802-7351"), "+5511948027351");
  assert.equal(normalizeContactPhone("11 94802-7351"), "+5511948027351");
  assert.equal(normalizeContactPhone("011 94802-7351"), "+5511948027351");
  assert.equal(normalizeContactPhone("(11) 3333-4444"), "+551133334444");
});

test("normalizeContactPhone keeps international numbers with + or 00", () => {
  assert.equal(normalizeContactPhone("+5511948027351"), "+5511948027351");
  assert.equal(normalizeContactPhone("+1 415 555 2671"), "+14155552671");
  assert.equal(normalizeContactPhone("+1 (415) 555-2671"), "+14155552671");
  assert.equal(normalizeContactPhone("+44 20 7946 0958"), "+442079460958");
  assert.equal(normalizeContactPhone("+351 912 345 678"), "+351912345678");
  assert.equal(normalizeContactPhone("+34 612 34 56 78"), "+34612345678");
  assert.equal(normalizeContactPhone("0044 20 7946 0958"), "+442079460958");
  assert.equal(normalizeContactPhone("001 415 555 2671"), "+14155552671");
  assert.equal(normalizeContactPhone("14155552671", { countryCallingCode: "1" }), "+14155552671");
});

test("normalizeContactPhone rejects ambiguous foreign national without DDI", () => {
  assert.equal(normalizeContactPhone("4155552671"), null);
  assert.equal(normalizeContactPhone("612345678"), null);
  assert.equal(normalizeContactPhone("4155552671", { countryCallingCode: "1" }), "+14155552671");
  assert.equal(normalizeContactPhone("612345678", { countryCallingCode: "34" }), "+34612345678");
});

test("normalizeContactPhone rejects values that are not a phone", () => {
  assert.equal(normalizeContactPhone(""), null);
  assert.equal(normalizeContactPhone("abc"), null);
  assert.equal(normalizeContactPhone("123"), null);
});

test("contactPhoneSearchTokens finds the stored E.164 from formatted Brazilian numbers", () => {
  const stored = "+5511999990000";
  for (const raw of [
    "+55 11 99999-0000",
    "55 11 999990000",
    "55 11999990000",
    "5511 999990000",
    "5511999990000",
  ]) {
    const tokens = contactPhoneSearchTokens(raw);
    assert.ok(tokens.includes(stored), raw);
  }
});

test("normalizeContactPhone accepts Portuguese landline with +", () => {
  assert.equal(normalizeContactPhone("+351 21 394 8000"), "+351213948000");
});

test("parseInternationalPhoneInput detects US from pasted E.164", () => {
  const parsed = parseInternationalPhoneInput("+1 (415) 555-2671");
  assert.deepEqual(parsed, { iso: "US", national: "4155552671" });
});

test("parseInternationalPhoneInput detects country from partial + prefix", () => {
  const parsed = parseInternationalPhoneInput("+55 11 9");
  assert.equal(parsed?.iso, "BR");
  assert.equal(parsed?.national, "119");
});

test("collapseInternationalDialPrefix fixes +00 pasted before country code", () => {
  assert.equal(normalizeContactPhone("+00351915639241"), "+351915639241");
  assert.equal(formatMetaWhatsAppRecipient("+00351915639241"), "351915639241");
  assert.equal(normalizeContactPhone("+5511948027351"), "+5511948027351");
});

test("formatMetaWhatsAppRecipient strips formatting for Meta to field", () => {
  assert.equal(formatMetaWhatsAppRecipient("+1 (415) 555-2671"), "14155552671");
  assert.equal(formatMetaWhatsAppRecipient("+44 20 7946 0958"), "442079460958");
  assert.equal(formatMetaWhatsAppRecipient("14155552671"), "14155552671");
  assert.equal(formatMetaWhatsAppRecipient("+5511948027351"), "5511948027351");
  assert.equal(formatMetaWhatsAppRecipient("123"), null);
  assert.equal(formatMetaWhatsAppRecipient("group@g.us"), null);
});

test("pickMetaWhatsAppSendTo prefers wa_id digits from Meta webhook", () => {
  assert.equal(
    pickMetaWhatsAppSendTo("+1 415 555-2671", "14155552671"),
    "+14155552671",
  );
  assert.equal(pickMetaWhatsAppSendTo("invalid", "34612345678"), "+34612345678");
});

test("isMetaQuotedProviderMessageId accepts wamid only", () => {
  assert.equal(isMetaQuotedProviderMessageId("wamid.HBgMNTUxMTk5OTk5MDAwMDEVAg"), true);
  assert.equal(isMetaQuotedProviderMessageId("not-a-wamid"), false);
  assert.equal(isMetaQuotedProviderMessageId(""), false);
});