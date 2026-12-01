import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { History } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSession } from "@/lib/use-session";
import { api } from "../../convex/_generated/api";

export const Route = createFileRoute("/audit-logs")({
  head: () => ({ meta: [{ title: "Audit Logs · Cyphersoft CRM" }] }),
  component: AuditLogsPage,
});

function AuditLogsPage() {
  const { can } = useSession();
  const [page, setPage] = useState(1);
  const [eventType, setEventType] = useState<string>("all");
  const [actorFilter, setActorFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const actors = useQuery(api.adminAudit.listAuditActors, {}) ?? [];
  const auditResult = useQuery(api.adminAudit.listAuditEvents, {
    page,
    pageSize: 25,
    actorFilter: actorFilter === "all" ? undefined : actorFilter,
    eventType: eventType === "all" ? undefined : (eventType as never),
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  useEffect(() => {
    setPage(1);
  }, [actorFilter, eventType, dateFrom, dateTo]);

  if (!can("audit-logs")) return <NoAccess moduleName="Audit Logs" />;

  const events = auditResult?.items ?? [];
  const totalCount = auditResult?.totalCount ?? 0;
  const totalPages = auditResult?.totalPages ?? 1;
  const availableEventTypes = auditResult?.availableEventTypes ?? [];

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] px-6 py-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary"><History className="h-5 w-5" /></div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Audit Logs</h1>
            <p className="text-sm text-muted-foreground">Every major action across the workspace. Admins only.</p>
          </div>
          <Badge className="ml-auto bg-primary text-primary-foreground">Admin only</Badge>
        </div>

        <Card>
          <CardHeader className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-base">Audit events ({totalCount})</CardTitle>
              <Badge variant="outline">Page {auditResult?.page ?? page} of {totalPages}</Badge>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <Select value={eventType} onValueChange={setEventType}>
                <SelectTrigger>
                  <SelectValue placeholder="All event types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All event types</SelectItem>
                  {availableEventTypes.map((type) => (
                    <SelectItem key={type} value={type}>{type}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={actorFilter} onValueChange={setActorFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="All actors" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All actors</SelectItem>
                  {actors.map((actor) => (
                    <SelectItem key={actor.actorKey} value={actor.actorKey}>{actor.actorDisplayName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
              <Input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[180px]">When</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Aggregate</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.length === 0 && (
                  <TableRow><TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-8">No events match the current filters.</TableCell></TableRow>
                )}
                {events.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="text-xs text-muted-foreground">{new Date(e.occurredAt).toLocaleString()}</TableCell>
                    <TableCell className="font-medium">{e.actorDisplayName}</TableCell>
                    <TableCell><Badge variant="outline" className="font-mono text-[10px]">{e.eventType}</Badge></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{e.aggregateType}</TableCell>
                    <TableCell className="text-sm">{e.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground">
                Showing {events.length} of {totalCount} events
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  disabled={page >= totalPages}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
