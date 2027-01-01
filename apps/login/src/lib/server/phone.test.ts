import { countryFromAcceptLanguage, listCountries, normalizePhoneNumber, splitPhoneNumber } from "@/lib/server/phone";
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/server/zitadel", () => ({ getUserByID: vi.fn() }));
vi.mock("@/lib/server/cookies", () => ({ getSessionCookieById: vi.fn() }));
vi.mock("@/lib/server/session", () => ({ loadMostRecentSession: vi.fn(), loadSessionById: vi.fn() }));
vi.mock("@/lib/server/enrollment-guard", () => ({ getSetupAuthorizationError: vi.fn() }));

describe("countryFromAcceptLanguage", () => {
  test.each([
    ["de-CH,de;q=0.9,en-US;q=0.8", "CH"],
    ["en, pt-BR;q=0.5", "BR"],
    ["zh-Hant-TW", "TW"],
    ["en", undefined],
    ["*", undefined],
    ["not_a_tag,,;q=1", undefined],
    ["es-419", undefined],
    [null, undefined],
  ])("%s -> %s", (header, country) => {
    expect(countryFromAcceptLanguage(header)).toBe(country);
  });
});

describe("normalizePhoneNumber", () => {
  test.each([
    ["079 123 45 67", "CH", "+41791234567"],
    ["(202) 555-0123", "US", "+12025550123"],
    // the prefix wins over the selected country
    ["+49 151 23456789", "CH", "+4915123456789"],
    ["+41791234567", undefined, "+41791234567"],
    ["0791234567", undefined, undefined],
    ["", "CH", undefined],
  ])("%s in %s -> %s", (phone, country, expected) => {
    expect(normalizePhoneNumber(phone, country)).toBe(expected);
  });
});

test("splitPhoneNumber splits a stored number for the form", () => {
  expect(splitPhoneNumber("+41791234567")).toEqual({ country: "CH", number: "791234567" });
  expect(splitPhoneNumber("invalid")).toBeUndefined();
  expect(splitPhoneNumber(undefined)).toBeUndefined();
});

test("listCountries names the countries in the given language", () => {
  const german = listCountries("de");

  expect(german).toContainEqual({ code: "CH", name: "Schweiz", callingCode: "41" });
  expect(listCountries("en")).toContainEqual({ code: "CH", name: "Switzerland", callingCode: "41" });
  expect(german.findIndex((c) => c.code === "AT")).toBeLessThan(german.findIndex((c) => c.code === "CH"));
});
