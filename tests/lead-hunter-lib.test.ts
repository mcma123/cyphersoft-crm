import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_RESULTS_PER_SEARCH,
  buildB2bActorInput,
  estimateCostUsd,
  hasAnyFilter,
  industryFilterError,
  resolveIndustries,
  suggestIndustries,
  mapApifyItemToProspect,
  nextPollDelayMs,
  prospectLeadDescription,
  readCountTotal,
} from "../convex/leadHunter.lib.ts";

test("buildB2bActorInput cleans lists, drops empties and applies defaults", () => {
  const input = buildB2bActorInput({
    jobTitles: [" CEO ", "ceo", "", "Head of Sales"],
    seniorities: ["VP", "Wizard"],
    companySizes: ["51-200", "huge"],
    companyDomains: ["https://www.Acme.co.za/about", "acme.co.za"],
    personLocations: [],
  });
  assert.deepEqual(input, {
    titleMatch: "CONTAINS",
    emailMode: "verified",
    maxResults: 25,
    countOnly: false,
    jobTitles: ["CEO", "Head of Sales"],
    seniorities: ["VP"],
    companyDomains: ["acme.co.za"],
    companySizes: ["51-200"],
  });
});

test("buildB2bActorInput clamps limits and passes count mode", () => {
  const input = buildB2bActorInput(
    { jobTitles: ["CTO"], maxResults: 999_999, maxPerCompany: 500, titleMatch: "SMART", emailMode: "none" },
    { countOnly: true },
  );
  assert.equal(input.maxResults, MAX_RESULTS_PER_SEARCH);
  assert.equal(input.maxPerCompany, 100);
  assert.equal(input.titleMatch, "SMART");
  assert.equal(input.emailMode, "none");
  assert.equal(input.countOnly, true);
  assert.equal(buildB2bActorInput({ titleMatch: "bogus", maxResults: 0 }).titleMatch, "CONTAINS");
  assert.equal(buildB2bActorInput({ maxResults: 0 }).maxResults, 1);
  const domains = Array.from({ length: 150 }, (_, i) => `d${i}.com`);
  assert.equal(buildB2bActorInput({ companyDomains: domains }).companyDomains?.length, 100);
});

test("hasAnyFilter requires a narrowing filter", () => {
  assert.equal(hasAnyFilter({ maxResults: 10, emailMode: "verified" }), false);
  assert.equal(hasAnyFilter({ jobTitles: ["  "] }), false);
  assert.equal(hasAnyFilter({ personLocations: ["South Africa"] }), true);
});

test("estimateCostUsd uses the per-lead prices", () => {
  assert.equal(estimateCostUsd(1000, "verified"), 4);
  assert.equal(estimateCostUsd(1000, "none"), 0.1);
  assert.equal(estimateCostUsd(25, "verified"), 0.1);
});

test("mapApifyItemToProspect maps the actor's output row", () => {
  const prospect = mapApifyItemToProspect({
    status: "lead",
    email: "Jane.Cooper@acme-analytics.com",
    email_status: "verified",
    full_name: "Jane Cooper",
    first_name: "Jane",
    last_name: "Cooper",
    job_title: "VP of Sales",
    seniority: "VP",
    departments: ["Sales", "Operations"],
    linkedin_url: "https://www.linkedin.com/in/jane-cooper-acme/",
    city: "Austin",
    state: "Texas",
    country: "United States",
    company_name: "Acme Analytics",
    company_domain: "acme-analytics.com",
    company_linkedin_url: "https://www.linkedin.com/company/acme-analytics/",
    company_industry: "Software Development",
    company_size: "51-200",
    company_employee_count: 140,
    company_country: "United States",
    job_start_date: "2024-03",
    getprospect_id: "64f1a2b3c4d5e6f7a8b9c0d1",
    charged: true,
  });
  assert.deepEqual(prospect, {
    getprospectId: "64f1a2b3c4d5e6f7a8b9c0d1",
    fullName: "Jane Cooper",
    firstName: "Jane",
    lastName: "Cooper",
    email: "jane.cooper@acme-analytics.com",
    emailStatus: "verified",
    jobTitle: "VP of Sales",
    seniority: "VP",
    departments: "Sales, Operations",
    linkedinUrl: "https://www.linkedin.com/in/jane-cooper-acme/",
    city: "Austin",
    state: "Texas",
    country: "United States",
    jobStartDate: "2024-03",
    companyName: "Acme Analytics",
    companyDomain: "acme-analytics.com",
    companyLinkedinUrl: "https://www.linkedin.com/company/acme-analytics/",
    companyIndustry: "Software Development",
    companySize: "51-200",
    companyEmployeeCount: 140,
    companyCountry: "United States",
  });
});

test("mapApifyItemToProspect skips count rows, nameless rows and unsafe links", () => {
  assert.equal(mapApifyItemToProspect({ status: "count", total: 10 }), null);
  assert.equal(mapApifyItemToProspect({ status: "lead", email: "x@y.com" }), null);
  assert.equal(mapApifyItemToProspect(null), null);
  const prospect = mapApifyItemToProspect({ first_name: "Sam", last_name: "Lee", linkedin_url: "javascript:alert(1)", email: null });
  assert.deepEqual(prospect, { fullName: "Sam Lee", firstName: "Sam", lastName: "Lee" });
});

test("readCountTotal reads the count row", () => {
  assert.equal(readCountTotal([{ status: "count", total: 47023 }]), 47023);
  assert.equal(readCountTotal([]), null);
  assert.equal(readCountTotal({}), null);
});

test("polling backs off and descriptions list the profile", () => {
  assert.equal(nextPollDelayMs(0), 15_000);
  assert.equal(nextPollDelayMs(20), 60_000);
  const description = prospectLeadDescription({
    fullName: "Jane Cooper",
    linkedinUrl: "https://www.linkedin.com/in/jane/",
    city: "Cape Town",
    country: "South Africa",
  });
  assert.match(description, /LinkedIn: https:\/\/www\.linkedin\.com\/in\/jane\//);
  assert.match(description, /Location: Cape Town, South Africa/);
});

test("industries resolve to GetProspect's exact spelling and reject free text", () => {
  assert.deepEqual(resolveIndustries(["software development", "Software & Internet", "SOFTWARE DEVELOPMENT"]), {
    valid: ["Software Development", "Software & Internet"],
    invalid: [],
  });
  const { invalid } = resolveIndustries(["software", "healthcare"]);
  assert.deepEqual(invalid.map((item) => item.value), ["software", "healthcare"]);
  assert.ok(invalid[0].suggestions.includes("Software & Internet"));
  assert.ok(invalid[1].suggestions.includes("Healthcare, Pharmaceuticals, & Biotech"));
  assert.ok(suggestIndustries("software").length > 0);
  assert.match(industryFilterError({ industries: ["software"] }) ?? "", /"software" is not an accepted industry - try/);
  assert.equal(industryFilterError({ industries: ["Software Development"] }), null);
  assert.deepEqual(buildB2bActorInput({ industries: ["software development", "software"] }).industries, ["Software Development"]);
});
