import assert from "node:assert/strict";
import test from "node:test";
import {
  leadImportColumns,
  mapLeadImportRow,
} from "../src/features/leads/application/lead-spreadsheet.ts";

test("exposes the requested Zoho lead columns", () => {
  for (const heading of [
    "Contact's Name",
    "Lead Conversion Time",
    "Overall Sales Duration",
    "Reason for Loss",
    "Terms",
    "Street Address",
    "State",
  ]) {
    assert.ok(leadImportColumns.includes(heading as (typeof leadImportColumns)[number]));
  }
});

test("maps Zoho lead aliases and migration values", () => {
  assert.deepEqual(
    mapLeadImportRow({
      "First Name": "Thandi",
      "Last Name": "Mokoena",
      "Lead Name": "Thandi Mokoena",
      Company: "Example Organization",
      Email: "thandi@example.org",
      "Annual Revenue": "R 125,000",
      "Last Activity Time": "2026-09-17",
      "Lead Conversion Time": "3",
      "Overall Sales Duration": 14,
      "Reason For Loss": "Competition",
    }),
    {
      firstName: "Thandi",
      lastName: "Mokoena",
      contactName: "Thandi Mokoena",
      company: "Example Organization",
      title: undefined,
      phone: undefined,
      mobile: undefined,
      email: "thandi@example.org",
      leadSource: undefined,
      leadStatus: undefined,
      industry: undefined,
      annualRevenue: 125000,
      rating: undefined,
      description: undefined,
      firstContactDate: undefined,
      lastContactDate: "2026-09-17",
      numberOfTimesContacted: 0,
      organizationType: undefined,
      terms: undefined,
      streetAddress: undefined,
      state: undefined,
      dataSource: undefined,
      leadConversionTime: 3,
      overallSalesDuration: 14,
      lossReason: "Competition",
      tag: undefined,
      productInterested: undefined,
    },
  );
});

test("keeps optional migration values absent instead of inventing zeroes", () => {
  const mapped = mapLeadImportRow({
    "First Name": "Sam",
    "Last Name": "Nkosi",
    Company: "Sample Organization",
  });

  assert.equal(mapped.leadConversionTime, undefined);
  assert.equal(mapped.overallSalesDuration, undefined);
  assert.equal(mapped.lossReason, undefined);
});

test("maps organization-oriented lead sheets and permits a blank organization name", () => {
  assert.deepEqual(
    mapLeadImportRow({
      "Organization Name ": "",
      Contact: "Madimakatso Malebapo",
      Role: "Principal",
      Phone: "073 563 7565",
      Email: "madimakatso7@gmail.com",
      "Last Contacted": "2026-09-01",
      "Next Action": "Call again",
      "Date Next Action": "2026-09-25",
      Notes: "Requested more information",
    }),
    {
      firstName: "",
      lastName: "",
      contactName: "Madimakatso Malebapo",
      company: "",
      title: "Principal",
      phone: "073 563 7565",
      mobile: undefined,
      email: "madimakatso7@gmail.com",
      leadSource: undefined,
      leadStatus: undefined,
      industry: undefined,
      annualRevenue: 0,
      rating: undefined,
      description: "Requested more information",
      firstContactDate: undefined,
      lastContactDate: "2026-09-01",
      numberOfTimesContacted: 0,
      organizationType: undefined,
      terms: undefined,
      streetAddress: undefined,
      state: undefined,
      dataSource: undefined,
      leadConversionTime: undefined,
      overallSalesDuration: undefined,
      lossReason: undefined,
      tag: undefined,
      productInterested: undefined,
    },
  );
});

test("maps the organization CRM pipeline headings and temperature status", () => {
  const mapped = mapLeadImportRow({
    "Organization Name": "La Salle College",
    Contact: "Martin Jooste",
    Role: "Deputy",
    Phone: "011 472 3524",
    Email: "m.jooste@lasalle.co.za",
    Type: "Independent",
    Status: "Hot",
    "Deal Value (R)": "R71,299.14",
    "First Contact": "2025-09-12",
    "Last Touchpoint": "2026-09-07",
    "Next Action": "Touch Base",
    "Next Action Date": "2026-09-29",
    Notes: "Had unexpected Capex in March",
  });

  assert.equal(mapped.company, "La Salle College");
  assert.equal(mapped.contactName, "Martin Jooste");
  assert.equal(mapped.title, "Deputy");
  assert.equal(mapped.organizationType, "Private");
  assert.equal(mapped.rating, "Hot");
  assert.equal(mapped.leadStatus, undefined);
  assert.equal(mapped.annualRevenue, 71299.14);
  assert.equal(mapped.firstContactDate, "2025-09-12");
  assert.equal(mapped.lastContactDate, "2026-09-07");
  assert.equal(mapped.description, "Had unexpected Capex in March");
});

test("maps terms and lead address columns", () => {
  const mapped = mapLeadImportRow({
    Terms: "FOURTH TERM",
    "Street Address": "12 Main Road",
    State: "Gauteng",
  });

  assert.equal(mapped.terms, "Fourth term");
  assert.equal(mapped.streetAddress, "12 Main Road");
  assert.equal(mapped.state, "Gauteng");
  assert.equal(mapLeadImportRow({ Terms: "Second term" }).terms, undefined);
});

test("maps pipeline outcomes and ignores unknown status and type values", () => {
  assert.equal(mapLeadImportRow({ Status: "Won" }).leadStatus, "Converted");
  assert.equal(mapLeadImportRow({ Status: "Lost" }).leadStatus, "Disqualified");

  const unknown = mapLeadImportRow({ Status: "Namibia", Type: "Teacher" });
  assert.equal(unknown.leadStatus, undefined);
  assert.equal(unknown.rating, undefined);
  assert.equal(unknown.organizationType, undefined);
});
