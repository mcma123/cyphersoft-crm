import { useEffect, useMemo, useState } from "react";
import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { Clock, Plus, Wrench } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/core/utils/money";
import {
  DEV_WORK_PROJECT_STATUSES,
  type DevWorkLogEntry,
  type DevWorkProject,
  type DevWorkProjectStatus,
} from "@/features/dev-work/domain/dev-work";
import { useSession } from "@/lib/use-session";
import { toast } from "sonner";

type Overview = {
  summary: {
    activeProjects: number;
    totalPlannedHours: number;
    totalLoggedHours: number;
    averageHourlyRate: number;
    totalRevenueLogged: number;
  };
  projects: DevWorkProject[];
};

type LogDialogState = {
  projectId: string;
  projectTitle: string;
} | null;

export function DevWorkPage() {
  const { can, isLoading } = useSession();
  const overview = useQuery(api.devWork.getOverview, {}) as Overview | undefined;
  const ensureSeedData = useMutation(api.devWork.ensureSeedData);
  const createProject = useMutation(api.devWork.createProject);
  const logHours = useMutation(api.devWork.logHours);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [logDialog, setLogDialog] = useState<LogDialogState>(null);
  const [viewLogProject, setViewLogProject] = useState<LogDialogState>(null);

  useEffect(() => {
    if (!can("dev-work")) {
      return;
    }

    void ensureSeedData().catch(() => {});
  }, [can, ensureSeedData]);

  if (isLoading) {
    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1400px] px-6 py-6">
          <div className="text-sm text-muted-foreground">Loading dev work...</div>
        </div>
      </AppShell>
    );
  }

  if (!can("dev-work")) {
    return <NoAccess moduleName="Dev Work" />;
  }

  const canCreate = can("dev-work", "create");
  const canEdit = can("dev-work", "edit");
  const summary = overview?.summary ?? {
    activeProjects: 0,
    totalPlannedHours: 0,
    totalLoggedHours: 0,
    averageHourlyRate: 650,
    totalRevenueLogged: 0,
  };
  const projects = overview?.projects ?? [];

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-6 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Wrench className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Dev Work</h1>
              <p className="text-sm text-muted-foreground">
                {summary.activeProjects} active projects - {summary.totalLoggedHours}h logged of{" "}
                {summary.totalPlannedHours}h planned
              </p>
            </div>
          </div>
          <Button size="sm" className="gap-1.5" onClick={() => setIsCreateOpen(true)} disabled={!canCreate}>
            <Plus className="h-3.5 w-3.5" /> New project
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <MetricCard label="Hours planned" value={`${summary.totalPlannedHours}h`} />
          <MetricCard label="Hours logged" value={`${summary.totalLoggedHours}h`} />
          <MetricCard label="Billing rate" value={`${formatCurrency(summary.averageHourlyRate)}/h`} />
          <MetricCard label="Revenue logged" value={formatCurrency(summary.totalRevenueLogged)} accent />
        </div>

        {projects.length === 0 ? (
          <Card className="p-8 text-center">
            <div className="text-lg font-semibold">No dev-work projects yet</div>
            <p className="mt-2 text-sm text-muted-foreground">
              Create the first project to start planning hours and logging work.
            </p>
            <div className="mt-4">
              <Button onClick={() => setIsCreateOpen(true)} disabled={!canCreate}>
                <Plus className="mr-1.5 h-4 w-4" /> New project
              </Button>
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {projects.map((project) => (
              <Card key={project.id} className="space-y-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold">{project.title}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{project.client}</div>
                  </div>
                  <Badge variant={project.status === "Completed" ? "secondary" : "outline"}>
                    {project.status}
                  </Badge>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  {project.loggedHours}h / {project.plannedHours}h - {formatCurrency(project.revenueLogged)}
                </div>
                <Progress value={project.progressPercent} className="h-2" />
                <div className="text-xs">
                  <span className="text-muted-foreground">Next: </span>
                  {project.nextStep || "No next step recorded"}
                </div>
                <div className="flex gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setLogDialog({ projectId: project.id, projectTitle: project.title })}
                    disabled={!canEdit}
                  >
                    <Plus className="h-3 w-3" /> Log hours
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setViewLogProject({ projectId: project.id, projectTitle: project.title })}
                  >
                    View log
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}

        <CreateProjectDialog
          open={isCreateOpen}
          onOpenChange={setIsCreateOpen}
          onSubmit={async (values) => {
            try {
              await createProject(values);
              toast.success("Project created", {
                description: `${values.title.trim()} is now tracked in Dev Work.`,
              });
              setIsCreateOpen(false);
            } catch (error) {
              throw normalizeError(error, "Failed to create project.");
            }
          }}
        />

        <LogHoursDialog
          open={!!logDialog}
          projectTitle={logDialog?.projectTitle ?? ""}
          onOpenChange={(open) => {
            if (!open) {
              setLogDialog(null);
            }
          }}
          onSubmit={async (values) => {
            if (!logDialog) {
              return;
            }

            try {
              await logHours({
                projectId: logDialog.projectId as never,
                ...values,
              });
              toast.success("Hours logged", {
                description: `${values.hours}h added to ${logDialog.projectTitle}.`,
              });
              setLogDialog(null);
            } catch (error) {
              throw normalizeError(error, "Failed to log hours.");
            }
          }}
        />

        <ProjectLogDialog
          open={!!viewLogProject}
          project={viewLogProject}
          onOpenChange={(open) => {
            if (!open) {
              setViewLogProject(null);
            }
          }}
        />
      </div>
    </AppShell>
  );
}

function MetricCard({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <Card className="p-4">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${accent ? "text-primary" : ""}`}>{value}</div>
    </Card>
  );
}

function CreateProjectDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: {
    title: string;
    client: string;
    plannedHours: number;
    hourlyRate: number;
    status: DevWorkProjectStatus;
    nextStep: string;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [client, setClient] = useState("");
  const [plannedHours, setPlannedHours] = useState("8");
  const [hourlyRate, setHourlyRate] = useState("650");
  const [status, setStatus] = useState<(typeof DEV_WORK_PROJECT_STATUSES)[number]>("Planned");
  const [nextStep, setNextStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await onSubmit({
        title,
        client,
        plannedHours: Number(plannedHours),
        hourlyRate: Number(hourlyRate),
        status,
        nextStep,
      });
      setTitle("");
      setClient("");
      setPlannedHours("8");
      setHourlyRate("650");
      setStatus("Planned");
      setNextStep("");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Failed to create project.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Create new project</DialogTitle>
          <DialogDescription>
            Add a tracked development project and persist it to Convex.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? <ErrorBanner message={error} /> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Project title">
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Cubroid AI LMS - build phase + testing"
              />
            </Field>
            <Field label="Client">
              <Input value={client} onChange={(event) => setClient(event.target.value)} placeholder="Internal" />
            </Field>
            <Field label="Planned hours">
              <Input type="number" min="1" value={plannedHours} onChange={(event) => setPlannedHours(event.target.value)} />
            </Field>
            <Field label="Hourly rate">
              <Input type="number" min="0" value={hourlyRate} onChange={(event) => setHourlyRate(event.target.value)} />
            </Field>
            <Field label="Status">
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as (typeof DEV_WORK_PROJECT_STATUSES)[number])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEV_WORK_PROJECT_STATUSES.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Next step">
              <Input
                value={nextStep}
                onChange={(event) => setNextStep(event.target.value)}
                placeholder="Schedule build review"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LogHoursDialog({
  open,
  projectTitle,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  projectTitle: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: { hours: number; workDate: string; note: string }) => Promise<void>;
}) {
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [hours, setHours] = useState("1");
  const [workDate, setWorkDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setHours("1");
      setWorkDate(today);
      setNote("");
      setError(null);
    }
  }, [open, today]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await onSubmit({
        hours: Number(hours),
        workDate,
        note,
      });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Failed to log hours.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log hours</DialogTitle>
          <DialogDescription>
            {projectTitle ? `Record work against ${projectTitle}.` : "Record work for this project."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? <ErrorBanner message={error} /> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Hours">
              <Input type="number" min="0.25" step="0.25" value={hours} onChange={(event) => setHours(event.target.value)} />
            </Field>
            <Field label="Work date">
              <Input type="date" value={workDate} onChange={(event) => setWorkDate(event.target.value)} />
            </Field>
          </div>
          <Field label="Work note">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={4}
              placeholder="What was completed?"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              Save log
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProjectLogDialog({
  open,
  project,
  onOpenChange,
}: {
  open: boolean;
  project: LogDialogState;
  onOpenChange: (open: boolean) => void;
}) {
  const result = useQuery(
    api.devWork.listProjectLogs,
    project ? { projectId: project.projectId as never } : "skip",
  ) as { logs: DevWorkLogEntry[]; totalHours: number } | undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Project log</DialogTitle>
          <DialogDescription>
            {project ? `${project.projectTitle} - ${result?.totalHours ?? 0}h logged` : "Project work log"}
          </DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[420px] pr-3">
          <div className="space-y-3">
            {(result?.logs ?? []).length === 0 ? (
              <Card className="p-6 text-center text-sm text-muted-foreground">
                No hours have been logged for this project yet.
              </Card>
            ) : (
              result?.logs.map((log) => (
                <Card key={log.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium">{log.hours}h</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {new Date(log.workDate).toLocaleDateString()} by {log.loggedByName}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <p className="mt-3 text-sm">{log.note || "No note recorded."}</p>
                </Card>
              ))
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
      {message}
    </div>
  );
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof ConvexError || error instanceof Error) {
    return new Error(error.message);
  }

  return new Error(fallbackMessage);
}
