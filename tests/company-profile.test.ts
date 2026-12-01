import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_COMPANY_PROFILE, PRODUCT_NAME } from "../convex/brand.lib.ts";
import {
  addressLinesFromText,
  companyDocumentLines,
  isBareHostname,
  isValidEmailAddress,
  mergeCompanyProfile,
} from "../convex/companyProfile.lib.ts";
import { applyQuoteDocumentPolicy, quoteDocumentBankingLines } from "../convex/quoteDocumentPolicy.lib.ts";

test("with nothing saved the company profile is the default profile", () => {
  for (const row of [null, undefined]) {
    const profile = mergeCompanyProfile(row);
    assert.deepEqual(profile, DEFAULT_COMPANY_PROFILE);
    assert.notEqual(profile.banking, DEFAULT_COMPANY_PROFILE.banking, "a copy, never the shared default object");
  }
  assert.equal(mergeCompanyProfile(null).systemSenderName, PRODUCT_NAME);
});

test("a saved profile replaces the default identity", () => {
  const profile = mergeCompanyProfile({
    companyName: "  Acme Learning ",
    legalName: "Acme Learning (Pty) Ltd",
    website: "https://acme.example",
    email: "accounts@acme.example",
    addressLines: [" 1 Main Road ", "", "Durban"],
    phone: "031 000 0000",
    vatNumber: "4111111111",
    registrationNumber: "2020/123456/07",
    logoStorageId: "storage-1",
    bankAccountName: "Acme Learning",
    bankName: "First Bank",
    bankBranch: "Umhlanga",
    bankAccountNumber: "123456789",
    paymentTerms: "7 Days",
    emailSenderDomain: "Acme.Example",
    systemSenderName: "Acme CRM",
    emailSignOff: "The Acme team",
  });
  assert.deepEqual(profile, {
    companyName: "Acme Learning",
    legalName: "Acme Learning (Pty) Ltd",
    website: "https://acme.example",
    email: "accounts@acme.example",
    addressLines: ["1 Main Road", "Durban"],
    phone: "031 000 0000",
    vatNumber: "4111111111",
    registrationNumber: "2020/123456/07",
    banking: {
      accountName: "Acme Learning",
      bankName: "First Bank",
      branchName: "Umhlanga",
      accountNumber: "123456789",
      terms: "7 Days",
    },
    emailSenderDomain: "acme.example",
    systemSenderName: "Acme CRM",
    emailSignOff: "The Acme team",
    logoStorageId: "storage-1",
  });
});

test("blank name, domain and sender name fall back; blank address, VAT and banking stay blank", () => {
  const profile = mergeCompanyProfile({
    companyName: " ",
    website: "",
    email: "",
    emailSenderDomain: " ",
    systemSenderName: "",
    emailSignOff: "",
    bankAccountName: "",
    paymentTerms: "",
  });
  assert.equal(profile.companyName, DEFAULT_COMPANY_PROFILE.companyName);
  assert.equal(profile.website, DEFAULT_COMPANY_PROFILE.website);
  assert.equal(profile.emailSenderDomain, DEFAULT_COMPANY_PROFILE.emailSenderDomain);
  assert.equal(profile.systemSenderName, PRODUCT_NAME);
  assert.equal(profile.emailSignOff, DEFAULT_COMPANY_PROFILE.companyName);
  // Another company's contact and banking details are never printed for this one.
  assert.equal(profile.email, "");
  assert.deepEqual(profile.addressLines, []);
  assert.equal(profile.vatNumber, "");
  assert.deepEqual(profile.banking, { accountName: "", bankName: "", branchName: "", accountNumber: "", terms: "" });
  assert.equal(profile.logoStorageId, null);
});

test("a blank sign-off uses the saved company name", () => {
  assert.equal(mergeCompanyProfile({ companyName: "Acme Learning", emailSignOff: "" }).emailSignOff, "Acme Learning");
});

test("banking lines come from the document's own payment details and omit blanks", () => {
  assert.deepEqual(
    quoteDocumentBankingLines(
      { accountName: "Acme Learning", bankName: "First Bank", branchName: " ", accountNumber: "123456789" },
      "7 Days",
    ),
    ["Name: Acme Learning", "Bank: First Bank", "Account Number: 123456789", "Terms: 7 Days"],
  );
  assert.deepEqual(quoteDocumentBankingLines({ bankName: "", branchName: "", accountNumber: "" }, null), []);
  assert.deepEqual(
    quoteDocumentBankingLines({ accountName: "", bankName: "", branchName: "", accountNumber: "" }, " 30 Days "),
    ["Terms: 30 Days"],
  );
});

test("the document policy only capitalises the heading and keeps the document's identity", () => {
  const quote = {
    kind: "quote" as const,
    from: { companyName: "Acme Learning", representative: "Jane" },
    payment: { accountName: "Acme", bankName: "First Bank", branchName: "", accountNumber: "1", reference: "QT0001" },
  };
  const normalized = applyQuoteDocumentPolicy(quote);
  assert.equal(normalized.from.companyName, "ACME LEARNING");
  assert.deepEqual(normalized.payment, quote.payment);
  assert.equal(quote.from.companyName, "Acme Learning", "source data is not mutated");
  assert.equal(applyQuoteDocumentPolicy({ ...quote, from: { companyName: " " } }).from.companyName, "CYPHERSOFT");
  const deliveryNote = { ...quote, kind: "deliveryNote" as const };
  assert.equal(applyQuoteDocumentPolicy(deliveryNote), deliveryNote);
});

test("document company lines leave out blank details", () => {
  assert.deepEqual(
    companyDocumentLines({
      companyName: "ACME LEARNING",
      legalName: "Acme Learning (Pty) Ltd",
      addressLines: ["1 Main Road", "Durban"],
      phone: "",
      email: "accounts@acme.example",
      vatNumber: "4111111111",
      registrationNumber: "2020/123456/07",
    }),
    [
      "Acme Learning (Pty) Ltd",
      "1 Main Road",
      "Durban",
      "accounts@acme.example",
      "VAT Registration No. 4111111111",
      "Company Reg. No. 2020/123456/07",
    ],
  );
  // The legal name is not repeated when it is the company name; no VAT number prints no VAT line.
  assert.deepEqual(
    companyDocumentLines({ companyName: "ACME", legalName: "Acme", addressLines: [], phone: "", email: "", vatNumber: "" }),
    [],
  );
});

test("profile input helpers", () => {
  assert.ok(isBareHostname("acme.example"));
  assert.ok(isBareHostname("mail.acme.co.za"));
  for (const bad of ["https://acme.example", "acme", "@acme.example", "acme.example/path", "acme .example", "-acme.example"]) {
    assert.equal(isBareHostname(bad), false, bad);
  }
  assert.ok(isValidEmailAddress("accounts@acme.example"));
  assert.equal(isValidEmailAddress("accounts@acme"), false);
  assert.deepEqual(addressLinesFromText(" 1 Main Road \r\n\nDurban \n"), ["1 Main Road", "Durban"]);
});
