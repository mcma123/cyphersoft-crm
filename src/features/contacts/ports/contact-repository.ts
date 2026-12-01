import type { Contact } from "@/features/contacts/domain/contact";

export type ContactListFilters = {
  schoolId?: string;
  accountId?: string;
  email?: string;
  ownerName?: string;
};

export type CreateContactRecord = {
  fullName: string;
  contactRole: Contact["contactRole"];
  title: string | null;
  position: string;
  department: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  preferredCommunicationMethod: Contact["preferredCommunicationMethod"];
  relationshipStrength: Contact["relationshipStrength"];
  schoolId: string | null;
  accountId: string | null;
  ownerUserId: string | null;
  ownerName: string;
  decisionRole: Contact["decisionRole"];
  influenceLevel: Contact["influenceLevel"];
  isPrimaryForSchool: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId: string;
};

export type UpdateContactRecord = Omit<CreateContactRecord, "createdAt" | "createdByUserId">;

export interface ContactRepository {
  list(filters?: ContactListFilters): Promise<Contact[]>;
  getById(contactId: string): Promise<Contact | null>;
  listBySchoolId(schoolId: string): Promise<Contact[]>;
  create(record: CreateContactRecord): Promise<Contact>;
  update(contactId: string, record: UpdateContactRecord): Promise<Contact | null>;
  delete(contactId: string): Promise<boolean>;
}
