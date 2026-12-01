import { useAction, useMutation, useQuery } from "convex/react";
import { runBulkUpdateInBatches, type BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";
import {
  addContactLeadResults,
  emptyContactLeadResult,
  type ContactLeadBulkResult,
} from "../../../../convex/contactLead.lib";
import { ownerSelectionPayload } from "@/hooks/use-assignable-owners";
import { useCallback, useEffect, useMemo } from "react";
import { api } from "../../../../convex/_generated/api";
import { regionValues, withRegionValues } from "../../../../convex/region.lib";
import {
  CONTACT_POSITIONS,
  CONTACT_ROLES,
  PREFERRED_COMMUNICATION_METHODS,
} from "@/features/contacts/domain/contact";
import { mapContactImportRow } from "@/features/contacts/application/contact-spreadsheet";
import { useSession } from "@/lib/use-session";
import type { RecordEmailValues } from "@/features/emails/ui/record-email-dialog";
import type { ArchiveScope } from "../../../../convex/recordArchive.lib";
import { useSavedViewsWorkspace } from "@/hooks/use-saved-views-workspace";
import {
  contactViewCriteria,
  contactViewSort,
  createDefaultContactViewConfiguration,
  normalizeContactViewConfiguration,
  withContactFilter,
  withContactViewSort,
  type ContactViewFilterColumn,
} from "@/features/contacts/application/contact-views";
import { sortRecords, type ListSort } from "../../../../convex/listSort.lib";
import { CONTACT_SORT_ACCESSORS, CONTACT_SORT_OPTIONS } from "@/features/contacts/application/contact-sort";

type ContactListResult = {
  contacts: Array<{
    id: string;
    fullName: string;
    contactRole: string;
    title: string | null;
    position: string;
    email: string | null;
    phone: string | null;
    organizationId: string | null;
    organizationName: string | null;
    accountId: string | null;
    accountName: string | null;
    ownerName: string;
    archivedAt: string | null;
    canArchive: boolean;
    // Full projection used by the contact detail drawer.
    department: string | null;
    mobile: string | null;
    whatsapp: string | null;
    emailOptOut: boolean;
    lastActivityAt: string | null;
    preferredCommunicationMethod: string | null;
    relationshipStrength: string | null;
    ownerUserId: string | null;
    decisionRole: string | null;
    influenceLevel: string | null;
    isPrimaryForOrganization: boolean;
    notes: string | null;
    lastName: string | null;
    createdAt: string;
    updatedAt: string;
  }>;
  filters: {
    organizations: Array<{ id: string; name: string }>;
    accounts: Array<{ id: string; name: string }>;
    contactRoles: readonly string[];
    regions?: string[];
    owners?: string[];
  };
};

export function useContactsPage() {
  const { can, isLoading: isSessionLoading } = useSession();
  const canView = can("contacts", "view");
  const canCreate = can("contacts", "create");
  const canEdit = can("contacts", "edit");
  const canDelete = can("contacts", "delete");
  const canConvertToLead = can("leads", "create");
  // Search, exact filters, and Active/Archived scope live in the (temporary or saved) view.
  const views = useSavedViewsWorkspace({
    module: "contacts",
    enabled: canView,
    createDefault: createDefaultContactViewConfiguration,
    normalize: normalizeContactViewConfiguration,
  });
  const viewCounts = useQuery(api.contacts.getSavedViewCounts, canView ? {} : "skip");
  const viewCountMap = useMemo(
    () => Object.fromEntries((viewCounts?.views ?? []).map((item) => [String(item.viewId), item.total])),
    [viewCounts],
  );
  const criteria = contactViewCriteria(views.activeConfiguration);
  const { updateActiveConfiguration } = views;
  const archiveScope: ArchiveScope = criteria.archiveScope;
  const query = views.activeConfiguration.searchText;
  const accountFilter = criteria.accountId ?? "all";
  const organizationFilter = criteria.organizationId ?? "all";
  const contactRoleFilter = criteria.contactRole ?? "all";
  const regions = regionValues(views.activeConfiguration.filters);
  const ownerFilter = criteria.ownerName ?? "all";
  const setQuery = useCallback(
    (value: string) =>
      updateActiveConfiguration((current) =>
        current.searchText === value ? current : { ...current, searchText: value },
      ),
    [updateActiveConfiguration],
  );
  const setFilter = (column: ContactViewFilterColumn) => (value: string) =>
    updateActiveConfiguration((current) => withContactFilter(current, column, value));
  const setArchiveScope = (scope: ArchiveScope) =>
    updateActiveConfiguration((current) => ({ ...current, options: { ...current.options, archiveScope: scope } }));
  // The sort is stored in the active view (sortKey/sortDir) and applied client-side below.
  const sort = contactViewSort(views.activeConfiguration);
  const setSort = (value: ListSort) =>
    updateActiveConfiguration((current) => withContactViewSort(current, value));
  const setAccountFilter = setFilter("accountId");
  const setOrganizationFilter = setFilter("organizationId");
  const setContactRoleFilter = setFilter("contactRole");
  // Several regions may be picked; a record in any of them matches.
  const setRegions = (next: string[]) =>
    updateActiveConfiguration((current) => ({ ...current, filters: withRegionValues(current.filters, next) }));
  const setOwnerFilter = setFilter("ownerName");
  const ensureSeedData = useMutation(api.organizations.ensureSeedData);

  const result = useQuery(
    api.contacts.listContacts,
    canView
      ? {
          search: criteria.search || undefined,
          accountId: criteria.accountId as never,
          organizationId: criteria.organizationId as never,
          ownerName: criteria.ownerName,
          contactRole: criteria.contactRole,
          regions: regions.length ? regions : undefined,
          archiveScope,
        }
      : "skip",
  ) as ContactListResult | undefined;

  const sortedContacts = useMemo(
    () => sortRecords(result?.contacts ?? [], sort, CONTACT_SORT_OPTIONS, CONTACT_SORT_ACCESSORS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result?.contacts, sort.key, sort.dir],
  );

  const createContact = useMutation(api.contacts.createContact);
  const importContacts = useMutation(api.contacts.importContacts);
  const deleteContacts = useMutation(api.contacts.deleteContacts);
  const setContactsArchived = useMutation(api.contacts.setContactsArchived);
  const bulkUpdateContactFieldsMutation = useMutation(api.contacts.bulkUpdateContactFields);
  const markContactLeftOrganizationMutation = useMutation(api.contacts.markContactLeftOrganization);
  const convertContactToLeadMutation = useMutation(api.leads.convertContactToLead);
  const convertContactsToLeadsMutation = useMutation(api.leads.convertContactsToLeads);
  const updateContactMutation = useMutation(api.contacts.updateContact);
  const logContactActivityMutation = useMutation(api.contacts.logContactActivity);
  const recordWhatsAppMutation = useMutation(api.contacts.recordContactWhatsAppContact);
  const sendContactEmailAction = useAction(api.contactEmails.sendContactEmail);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  async function handleCreateContact(values: Record<string, string>) {
    await createContact({
      fullName: values.fullName,
      contactRole: values.contactRole || undefined,
      title: values.title || undefined,
      position: values.position,
      accountId: values.accountId ? (values.accountId as never) : undefined,
      organizationId: values.organizationId ? (values.organizationId as never) : undefined,
      email: values.email || undefined,
      phone: values.phone || undefined,
      ...(ownerSelectionPayload(values.ownerUserId) as { ownerUserId?: never; ownerName?: string }),
      preferredCommunicationMethod: values.preferredCommunicationMethod || undefined,
      notes: values.notes || undefined,
    });
  }

  async function handleDeleteContacts(contactIds: string[]) {
    let deleted = 0;
    let detachedDemos = 0;
    for (let index = 0; index < contactIds.length; index += 100) {
      const result = await deleteContacts({
        contactIds: contactIds.slice(index, index + 100) as never,
      });
      deleted += result.deleted;
      detachedDemos += result.detachedDemos;
    }
    return { deleted, detachedDemos };
  }

  async function handleSetContactsArchived(contactIds: string[], archived: boolean) {
    const totals = { affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < contactIds.length; index += 100) {
      const result = await setContactsArchived({
        contactIds: contactIds.slice(index, index + 100) as never,
        archived,
      });
      totals.affected += result.affected;
      totals.unchanged += result.unchanged;
      totals.forbidden += result.forbidden;
    }
    return totals;
  }

  async function handleConvertContactToLead(contactId: string) {
    return convertContactToLeadMutation({ contactId: contactId as never });
  }

  async function handleConvertContactsToLeads(contactIds: string[]): Promise<ContactLeadBulkResult> {
    let totals = emptyContactLeadResult();
    for (let index = 0; index < contactIds.length; index += 100) {
      const result = await convertContactsToLeadsMutation({
        contactIds: contactIds.slice(index, index + 100) as never,
      });
      totals = addContactLeadResults(totals, result);
    }
    return totals;
  }

  async function handleBulkUpdateContactFields(contactIds: string[], updates: BulkFieldUpdate[]) {
    return runBulkUpdateInBatches(contactIds, (batch) =>
      bulkUpdateContactFieldsMutation({ contactIds: batch as never, updates }),
    );
  }

  async function handleContactLeftOrganization(input: {
    contactId: string;
    archiveContact: boolean;
    replacement?: { fullName: string; email?: string; phone?: string; title?: string; role?: string };
    updateLinkedLeads: boolean;
  }) {
    return markContactLeftOrganizationMutation({ ...input, contactId: input.contactId as never });
  }

  // Contact drawer: updateContact overwrites every field, so the drawer sends the full record.
  async function handleUpdateContact(contactId: string, values: ContactEditValues) {
    const owner = ownerSelectionPayload(values.ownerUserId) as { ownerUserId?: never; ownerName?: string };
    await updateContactMutation({
      contactId: contactId as never,
      fullName: values.fullName,
      contactRole: values.contactRole || undefined,
      title: values.title || undefined,
      position: values.position,
      department: values.department || undefined,
      email: values.email || undefined,
      phone: values.phone || undefined,
      mobile: values.mobile,
      whatsapp: values.whatsapp || undefined,
      preferredCommunicationMethod: values.preferredCommunicationMethod || undefined,
      relationshipStrength: values.relationshipStrength || undefined,
      organizationId: values.organizationId ? (values.organizationId as never) : undefined,
      accountId: values.accountId ? (values.accountId as never) : undefined,
      ...owner,
      decisionRole: values.decisionRole || undefined,
      influenceLevel: values.influenceLevel || undefined,
      isPrimaryForOrganization: values.isPrimaryForOrganization,
      emailOptOut: values.emailOptOut,
      notes: values.notes || undefined,
    });
  }

  async function handleLogContactActivity(contactId: string, values: ContactActivityValues) {
    return logContactActivityMutation({ contactId: contactId as never, ...values });
  }

  async function handleContactWhatsApp(contactId: string) {
    await recordWhatsAppMutation({ contactId: contactId as never });
  }

  async function handleSendContactEmail(contactId: string, values: RecordEmailValues) {
    return sendContactEmailAction({ contactId: contactId as never, ...values });
  }

  async function handleImportContacts(rows: Record<string, unknown>[]) {
    let created = 0;
    let duplicates = 0;
    let skipped = 0;
    let accountsCreated = 0;

    for (let index = 0; index < rows.length; index += 100) {
      const result = await importContacts({
        rows: rows.slice(index, index + 100).map(mapContactImportRow),
      });
      created += result.created;
      duplicates += result.duplicates;
      skipped += result.skipped;
      accountsCreated += result.accountsCreated;
    }

    return {
      created,
      updated: 0,
      duplicates,
      skipped,
      accountsCreated,
      total: rows.length,
    };
  }

  return {
    canView,
    canCreate,
    canEdit,
    canDelete,
    canConvertToLead,
    isSessionLoading,
    views,
    viewCounts: { total: viewCounts?.total, byViewId: viewCountMap },
    archiveScope,
    setArchiveScope,
    query,
    setQuery,
    accountFilter,
    setAccountFilter,
    organizationFilter,
    setOrganizationFilter,
    contactRoleFilter,
    setContactRoleFilter,
    regions,
    setRegions,
    ownerFilter,
    setOwnerFilter,
    sort,
    setSort,
    sortOptions: CONTACT_SORT_OPTIONS,
    contacts: sortedContacts,
    filters: result?.filters ?? {
      organizations: [],
      accounts: [],
      contactRoles: CONTACT_ROLES,
    },
    handleCreateContact,
    handleImportContacts,
    handleDeleteContacts,
    handleSetContactsArchived,
    handleBulkUpdateContactFields,
    handleConvertContactToLead,
    handleConvertContactsToLeads,
    handleContactLeftOrganization,
    handleUpdateContact,
    handleLogContactActivity,
    handleContactWhatsApp,
    handleSendContactEmail,
    constants: {
      contactPositions: CONTACT_POSITIONS,
      preferredCommunicationMethods: PREFERRED_COMMUNICATION_METHODS,
    },
  };
}

export type ContactRow = ReturnType<typeof useContactsPage>["contacts"][number];

export type ContactEditValues = {
  fullName: string;
  contactRole: string;
  title: string;
  position: string;
  department: string;
  email: string;
  phone: string;
  mobile: string;
  whatsapp: string;
  preferredCommunicationMethod: string;
  relationshipStrength: string;
  organizationId: string;
  accountId: string;
  ownerUserId: string;
  decisionRole: string;
  influenceLevel: string;
  isPrimaryForOrganization: boolean;
  emailOptOut: boolean;
  notes: string;
};

export type ContactActivityValues = {
  callsMade: number;
  demosGiven: number;
  note: string;
  demoBooking?: { scheduledDate: string; scheduledTime: string; type: string; productLabel: string };
};

export function useContactActivityHistory(contactId: string | null, enabled: boolean) {
  return useQuery(
    api.contacts.getContactActivityHistory,
    contactId && enabled ? { contactId: contactId as never } : "skip",
  );
}

export function useContactMerge(recordIds: string[], enabled: boolean) {
  const preview = useQuery(
    api.contacts.getMergePreview,
    enabled ? { recordIds: recordIds as never } : "skip",
  );
  const mergeMutation = useMutation(api.contacts.mergeContacts);
  return {
    preview,
    merge: (input: {
      masterId: string;
      fieldChoices: Array<{ field: string; sourceId: string }>;
      confirmWeakMatch: boolean;
    }) =>
      mergeMutation({
        recordIds: recordIds as never,
        masterId: input.masterId as never,
        fieldChoices: input.fieldChoices as never,
        confirmWeakMatch: input.confirmWeakMatch,
      }),
  };
}

// Every active organization/account the viewer may link contacts to (used by bulk "Update field").
export function useContactLinkOptions(enabled: boolean) {
  const { can } = useSession();
  const organizations = useQuery(api.organizations.listOrganizationOptions, enabled && can("organizations") ? {} : "skip");
  const accounts = useQuery(api.accounts.listAccountOptions, enabled && can("accounts") ? {} : "skip");
  return {
    organizations: (organizations ?? []) as Array<{ id: string; name: string }>,
    accounts: (accounts ?? []) as Array<{ id: string; name: string }>,
  };
}
