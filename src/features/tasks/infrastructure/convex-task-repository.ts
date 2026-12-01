import type {
  CreateTaskRecord,
  TaskListFilters,
  TaskRepository,
  UpdateTaskRecord,
} from "@/features/tasks/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type SchoolManagementReadonlyDatabase,
  type SchoolManagementWritableDatabase,
  requireSchoolManagementWritableDatabase,
} from "@/features/schools/infrastructure/convex-school-management-database";
import { mapTaskDoc } from "@/features/schools/infrastructure/convex-school-mappers";

function toTaskId(value: string) {
  return value as Id<"crm_tasks">;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

export class ConvexTaskRepository implements TaskRepository {
  constructor(
    private readonly database: SchoolManagementReadonlyDatabase | SchoolManagementWritableDatabase,
  ) {}

  async list(filters: TaskListFilters = {}) {
    let documents = await this.database.query("crm_tasks").collect();
    if (filters.ownerName) {
      documents = documents.filter((document) => document.ownerName === filters.ownerName);
    }
    if (filters.status) {
      documents = documents.filter((document) => document.status === filters.status);
    }
    if (filters.linkedEntityType) {
      documents = documents.filter(
        (document) => document.linkedEntityType === filters.linkedEntityType,
      );
    }
    if (filters.linkedEntityId) {
      documents = documents.filter(
        (document) => document.linkedEntityId === filters.linkedEntityId,
      );
    }
    return documents.map(mapTaskDoc);
  }

  async getById(taskId: string) {
    const document = await this.database.get(toTaskId(taskId));
    return document ? mapTaskDoc(document) : null;
  }

  async create(record: CreateTaskRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const id = await database.insert("crm_tasks", {
      ...record,
      description: record.description ?? "",
      dueDate: record.dueDate ?? "",
      reminderAt: record.reminderAt ?? "",
      ownerUserId: optionalUserId(record.ownerUserId),
      contactName: record.contactName ?? "",
      linkedEntityId: record.linkedEntityId ?? "",
      recurrenceRule: record.recurrenceRule ?? "",
      completedAt: record.completedAt ?? "",
      createdByUserId: record.createdByUserId as Id<"users">,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const created = await database.get(id);
    if (!created) {
      throw new Error("Failed to load newly created task.");
    }
    return mapTaskDoc(created);
  }

  async update(taskId: string, record: UpdateTaskRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database.get(toTaskId(taskId));
    if (!existing) {
      return null;
    }
    await database.patch(toTaskId(taskId), {
      ...record,
      description: record.description ?? "",
      dueDate: record.dueDate ?? "",
      reminderAt: record.reminderAt ?? "",
      ownerUserId: optionalUserId(record.ownerUserId),
      contactName: record.contactName ?? "",
      linkedEntityId: record.linkedEntityId ?? "",
      recurrenceRule: record.recurrenceRule ?? "",
      completedAt: record.completedAt ?? "",
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const updated = await database.get(toTaskId(taskId));
    return updated ? mapTaskDoc(updated) : null;
  }

  async delete(taskId: string) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database.get(toTaskId(taskId));
    if (!existing) {
      return false;
    }
    await database.delete(toTaskId(taskId));
    return true;
  }
}
