export type LeadOrganizationLink = {
  leadId: string;
  organizationId: string | null;
  organizationName: string | null;
};

export type LinkLeadToOrganizationCommand = {
  leadId: string;
  organizationId?: string;
  organizationName?: string;
};
