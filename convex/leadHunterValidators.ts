import { v } from "convex/values";

/** Filters a user enters on the B2B Lead Finder page (validated and cleaned by leadHunter.lib). */
export const b2bFiltersValidator = v.object({
  jobTitles: v.optional(v.array(v.string())),
  excludeJobTitles: v.optional(v.array(v.string())),
  titleMatch: v.optional(v.string()),
  seniorities: v.optional(v.array(v.string())),
  departments: v.optional(v.array(v.string())),
  personLocations: v.optional(v.array(v.string())),
  companyLocations: v.optional(v.array(v.string())),
  companyDomains: v.optional(v.array(v.string())),
  industries: v.optional(v.array(v.string())),
  companySizes: v.optional(v.array(v.string())),
  companyKeywords: v.optional(v.array(v.string())),
  maxPerCompany: v.optional(v.number()),
  emailMode: v.optional(v.string()),
  maxResults: v.optional(v.number()),
});

export const leadHunterSearchStatusValidator = v.union(
  v.literal("running"),
  v.literal("succeeded"),
  v.literal("failed"),
  v.literal("aborted"),
);

export const b2bProspectFields = {
  getprospectId: v.optional(v.string()),
  fullName: v.string(),
  firstName: v.optional(v.string()),
  lastName: v.optional(v.string()),
  email: v.optional(v.string()),
  emailStatus: v.optional(v.string()),
  jobTitle: v.optional(v.string()),
  seniority: v.optional(v.string()),
  departments: v.optional(v.string()),
  linkedinUrl: v.optional(v.string()),
  city: v.optional(v.string()),
  state: v.optional(v.string()),
  country: v.optional(v.string()),
  jobStartDate: v.optional(v.string()),
  companyName: v.optional(v.string()),
  companyDomain: v.optional(v.string()),
  companyLinkedinUrl: v.optional(v.string()),
  companyIndustry: v.optional(v.string()),
  companySize: v.optional(v.string()),
  companyEmployeeCount: v.optional(v.number()),
  companyCountry: v.optional(v.string()),
};

export const b2bProspectValidator = v.object(b2bProspectFields);
