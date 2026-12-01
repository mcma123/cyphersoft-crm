import { ShieldCheck, Users, Activity as ActivityIcon, AlertTriangle } from "lucide-react";
import { useQuery } from "convex/react";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useSession } from "@/lib/use-session";
import { api } from "../../../../convex/_generated/api";

function formatZAR(value: number) {
  if (value >= 1_000_000) {
    return `R ${(value / 1_000_000).toFixed(2)}M`;
  }
  if (value >= 1_000) {
    return `R ${(value / 1_000).toFixed(0)}k`;
  }
  return `R ${value}`;
}

export function AdminDashboardPage() {
  const { can } = useSession();
  const overview = useQuery(api.adminDashboard.getDashboardOverview, {});

  if (!can("admin")) {
    return <NoAccess moduleName="Admin" />;
  }

  if (!overview) {
    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
          <Card className="p-6">
            <div className="text-sm text-muted-foreground">Loading admin dashboard...</div>
          </Card>
        </div>
      </AppShell>
    );
  }

  const maxPipeline = Math.max(
    1,
    ...overview.perUserWorkload.map((member) => member.pipelineValue),
  );

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
            <p className="text-sm text-muted-foreground">
              Visibility across the entire team. Dashboard data now comes through a backend query
              contract.
            </p>
          </div>
          <Badge className="ml-auto bg-primary text-primary-foreground">Admin only</Badge>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card className="p-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <div className="text-xs text-muted-foreground">Dashboard members</div>
            </div>
              <div className="mt-1 text-2xl font-semibold">
                {overview.teamMemberCounts.dashboardMemberCount}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {overview.teamMemberCounts.activeUsers} active users across the live CRM dataset
              </div>
            </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <ActivityIcon className="h-4 w-4 text-primary" />
              <div className="text-xs text-muted-foreground">Active deals</div>
            </div>
              <div className="mt-1 text-2xl font-semibold">
                {overview.activeDealsSummary.openDeals}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {overview.activeDealsSummary.wonDeals} closed-won deals in the database
              </div>
            </Card>

          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Total pipeline</div>
            <div className="mt-1 text-2xl font-semibold text-primary">
              {formatZAR(overview.pipelineSummary.totalValue)}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              {overview.pipelineSummary.byStage.length} live pipeline stages
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <div className="text-xs text-muted-foreground">Overdue tasks</div>
            </div>
              <div className="mt-1 text-2xl font-semibold">
                {overview.overdueTaskSummary.overdueTasks}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {overview.overdueTaskSummary.totalTasks} tracked tasks in the database
              </div>
            </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Team workload</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Profile</TableHead>
                  <TableHead>Leads</TableHead>
                  <TableHead>Deals</TableHead>
                  <TableHead>Tasks</TableHead>
                  <TableHead className="w-[260px]">Pipeline</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.perUserWorkload.map((member) => (
                  <TableRow key={member.rowKey}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Avatar className="h-8 w-8">
                          <AvatarFallback className="bg-primary text-xs text-primary-foreground">
                            {member.initials}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <div className="font-medium">{member.displayName}</div>
                          <div className="text-[11px] text-muted-foreground">
                            Live CRM workload
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{member.profileLabel}</Badge>
                    </TableCell>
                    <TableCell>{member.leadsCount}</TableCell>
                    <TableCell>{member.dealsCount}</TableCell>
                    <TableCell>{member.tasksCount}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Progress
                          value={(member.pipelineValue / maxPipeline) * 100}
                          className="h-2 flex-1"
                        />
                        <span className="w-20 text-right text-sm font-medium tabular-nums">
                          {formatZAR(member.pipelineValue)}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent activity (all team)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {overview.recentActivity.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
              >
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-primary/10 text-xs text-primary">
                    {item.actorInitials}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 text-sm">
                  <span className="font-medium">{item.actorDisplayName}</span>
                  <span className="text-muted-foreground"> {item.action} </span>
                  {item.target ? <span className="font-medium">{item.target}</span> : null}
                </div>
                <span className="text-xs text-muted-foreground">{item.timeLabel}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
