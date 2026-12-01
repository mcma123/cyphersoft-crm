import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../../../convex/_generated/api";
import { CONTACT_POSITIONS, DECISION_ROLES, INFLUENCE_LEVELS, PREFERRED_COMMUNICATION_METHODS, RELATIONSHIP_STRENGTHS } from "@/features/contacts/domain/contact";
import { useSession } from "@/lib/use-session";

type SchoolContactListResult = {
  contacts: Array<{
    id: string;
    fullName: string;
    title: string | null;
    position: string;
    department: string | null;
    schoolId: string | null;
    schoolName: string | null;
    decisionRole: string | null;
    influenceLevel: string | null;
    email: string | null;
    phone: string | null;
    whatsapp: string | null;
    preferredCommunicationMethod: string | null;
    relationshipStrength: string | null;
    isPrimaryForSchool: boolean;
    ownerName: string;
    notes: string | null;
  }>;
  summary: {
    totalContacts: number;
    primaryContacts: number;
    decisionMakers: number;
    criticalInfluence: number;
  };
  filters: {
    schools: Array<{ id: string; name: string }>;
    positions: readonly string[];
    decisionRoles: readonly string[];
  };
};

export function useSchoolContactsPage() {
  const { can, isLoading: isSessionLoading } = useSession();
  const canView = can("school-contacts", "view");
  const canCreate = can("school-contacts", "create");
  const canDelete = can("school-contacts", "delete");
  const [query, setQuery] = useState("");
  const [schoolFilter, setSchoolFilter] = useState("all");
  const [positionFilter, setPositionFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const ensureSeedData = useMutation(api.schools.ensureSeedData);

  const result = useQuery(
    api.contacts.listSchoolContacts,
    canView
      ? {
          search: query || undefined,
          schoolId: schoolFilter === "all" ? undefined : (schoolFilter as never),
          position: positionFilter === "all" ? undefined : positionFilter,
          decisionRole: roleFilter === "all" ? undefined : roleFilter,
        }
      : "skip",
  ) as SchoolContactListResult | undefined;

  const createContact = useMutation(api.contacts.createContact);
  const updateContact = useMutation(api.contacts.updateContact);
  const importSchoolContacts = useMutation(api.contacts.importSchoolContacts);
  const deleteContact = useMutation(api.contacts.deleteContact);
  const deleteSchoolContacts = useMutation(api.contacts.deleteSchoolContacts);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  async function handleCreateContact(values: Record<string, string>) {
    await createContact({
      fullName: values.fullName,
      title: values.title || undefined,
      position: values.position,
      schoolId: values.schoolId as never,
      department: values.department || undefined,
      email: values.email || undefined,
      phone: values.phone || undefined,
      whatsapp: values.whatsapp || undefined,
      decisionRole: values.decisionRole || undefined,
      influenceLevel: values.influenceLevel || undefined,
      preferredCommunicationMethod: values.preferredCommunicationMethod || undefined,
      relationshipStrength: values.relationshipStrength || undefined,
      isPrimaryForSchool: values.isPrimaryForSchool === "Yes",
      notes: values.notes || undefined,
    });
  }

  async function handleUpdateContact(contactId: string, values: Record<string, string>) {
    await updateContact({
      contactId: contactId as never,
      fullName: values.fullName,
      title: values.title || undefined,
      position: values.position,
      schoolId: values.schoolId as never,
      accountId: undefined,
      contactRole: undefined,
      department: values.department || undefined,
      email: values.email || undefined,
      phone: values.phone || undefined,
      whatsapp: values.whatsapp || undefined,
      preferredCommunicationMethod: values.preferredCommunicationMethod || undefined,
      relationshipStrength: values.relationshipStrength || undefined,
      ownerName: undefined,
      decisionRole: values.decisionRole || undefined,
      influenceLevel: values.influenceLevel || undefined,
      isPrimaryForSchool: values.isPrimaryForSchool === "Yes",
      notes: values.notes || undefined,
    });
  }

  async function handleImportContacts(rows: Record<string, unknown>[]) {
    await importSchoolContacts({ rows });
  }

  async function handleDeleteContact(contactId: string) {
    await deleteContact({
      contactId: contactId as never,
    });
  }

  async function handleDeleteContacts(contactIds: string[]) {
    let deleted = 0;
    for (let index = 0; index < contactIds.length; index += 100) {
      const result = await deleteSchoolContacts({
        contactIds: contactIds.slice(index, index + 100) as never,
      });
      deleted += result.deleted;
    }
    return { deleted };
  }

  return {
    canView,
    canCreate,
    canDelete,
    isSessionLoading,
    query,
    setQuery,
    schoolFilter,
    setSchoolFilter,
    positionFilter,
    setPositionFilter,
    roleFilter,
    setRoleFilter,
    contacts: result?.contacts ?? [],
    summary: result?.summary ?? {
      totalContacts: 0,
      primaryContacts: 0,
      decisionMakers: 0,
      criticalInfluence: 0,
    },
    filters: result?.filters ?? {
      schools: [],
      positions: CONTACT_POSITIONS,
      decisionRoles: DECISION_ROLES,
    },
    handleCreateContact,
    handleUpdateContact,
    handleDeleteContact,
    constants: {
      influenceLevels: INFLUENCE_LEVELS,
      preferredCommunicationMethods: PREFERRED_COMMUNICATION_METHODS,
      relationshipStrengths: RELATIONSHIP_STRENGTHS,
    },
    handleImportContacts,
    handleDeleteContacts,
  };
}
