export type LeadSchoolLink = {
  leadId: string;
  schoolId: string | null;
  schoolName: string | null;
};

export type LinkLeadToSchoolCommand = {
  leadId: string;
  schoolId?: string;
  schoolName?: string;
};
