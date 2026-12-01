import type { CalendarQueryService } from "@/features/calendar/ports/calendar-query-service";
import type { ContactRepository } from "@/features/contacts/ports/contact-repository";
import type { DemoRepository } from "@/features/demos/ports/demo-repository";
import type { QualifiedLeadQueryService } from "@/features/leads/ports/qualified-lead-query-service";
import type {
  SchoolDecisionProcessRepository,
  SchoolManagementPermissionService,
  SchoolRepository,
} from "@/features/schools/ports";
import type { TaskRepository } from "@/features/tasks/ports/task-repository";

export type SchoolManagementBackendDependencies = {
  schoolRepository: SchoolRepository;
  schoolDecisionProcessRepository: SchoolDecisionProcessRepository;
  contactRepository: ContactRepository;
  taskRepository: TaskRepository;
  demoRepository: DemoRepository;
  calendarQueryService: CalendarQueryService;
  qualifiedLeadQueryService: QualifiedLeadQueryService;
  permissionService: SchoolManagementPermissionService;
};
