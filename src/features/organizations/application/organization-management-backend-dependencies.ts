import type { CalendarQueryService } from "@/features/calendar/ports/calendar-query-service";
import type { ContactRepository } from "@/features/contacts/ports/contact-repository";
import type { DemoRepository } from "@/features/demos/ports/demo-repository";
import type { QualifiedLeadQueryService } from "@/features/leads/ports/qualified-lead-query-service";
import type {
  OrganizationDecisionProcessRepository,
  OrganizationManagementPermissionService,
  OrganizationRepository,
} from "@/features/organizations/ports";
import type { TaskRepository } from "@/features/tasks/ports/task-repository";

export type OrganizationManagementBackendDependencies = {
  organizationRepository: OrganizationRepository;
  organizationDecisionProcessRepository: OrganizationDecisionProcessRepository;
  contactRepository: ContactRepository;
  taskRepository: TaskRepository;
  demoRepository: DemoRepository;
  calendarQueryService: CalendarQueryService;
  qualifiedLeadQueryService: QualifiedLeadQueryService;
  permissionService: OrganizationManagementPermissionService;
};
