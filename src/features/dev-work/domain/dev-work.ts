export const DEV_WORK_PROJECT_STATUSES = [
  "Planned",
  "In Progress",
  "Blocked",
  "Completed",
] as const;

export type DevWorkProjectStatus = (typeof DEV_WORK_PROJECT_STATUSES)[number];

export type DevWorkProject = {
  id: string;
  title: string;
  client: string;
  plannedHours: number;
  loggedHours: number;
  hourlyRate: number;
  status: DevWorkProjectStatus;
  nextStep: string;
  revenueLogged: number;
  progressPercent: number;
  updatedAt: string;
};

export type DevWorkLogEntry = {
  id: string;
  projectId: string;
  hours: number;
  workDate: string;
  note: string;
  loggedByName: string;
  createdAt: string;
};
