import type { Task } from "@/features/tasks/domain/task";

export type TaskListFilters = {
  ownerName?: string;
  status?: Task["status"];
  linkedEntityType?: Task["linkedEntityType"];
  linkedEntityId?: string;
};

export type CreateTaskRecord = {
  title: string;
  description: string | null;
  type: Task["type"];
  status: Task["status"];
  priority: Task["priority"];
  dueDate: string | null;
  reminderAt: string | null;
  ownerUserId: string | null;
  ownerName: string;
  contactName: string | null;
  linkedEntityType: Task["linkedEntityType"];
  linkedEntityId: string | null;
  linkedEntityLabel: string;
  isRecurring: boolean;
  recurrenceRule: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId: string;
};

export type UpdateTaskRecord = Omit<CreateTaskRecord, "createdAt" | "createdByUserId">;

export interface TaskRepository {
  list(filters?: TaskListFilters): Promise<Task[]>;
  getById(taskId: string): Promise<Task | null>;
  create(record: CreateTaskRecord): Promise<Task>;
  update(taskId: string, record: UpdateTaskRecord): Promise<Task | null>;
  delete(taskId: string): Promise<boolean>;
}
