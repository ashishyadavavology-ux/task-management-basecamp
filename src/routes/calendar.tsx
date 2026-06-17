import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  isSameMonth,
  isSameDay,
  parseISO,
  isToday,
  isBefore,
  startOfDay,
} from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PriorityBadge } from "@/components/badges";
import { useAppData } from "@/hooks/use-app-data";
import type { Priority } from "@/lib/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/calendar")({
  head: () => ({ meta: [{ title: "Calendar — Basecamp" }] }),
  component: CalendarPage,
});

const PRIORITY_DOT: Record<Priority, string> = {
  low: "bg-muted-foreground",
  medium: "bg-chart-4",
  high: "bg-warning",
  urgent: "bg-destructive",
};

function CalendarPage() {
  const { tasks, projects } = useAppData();
  const [cursor, setCursor] = useState(new Date());
  const [selected, setSelected] = useState<Date>(new Date());

  const monthStart = startOfMonth(cursor);
  const gridStart = startOfWeek(monthStart);
  const gridEnd = endOfWeek(endOfMonth(cursor));
  const days: Date[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) days.push(d);

  const tasksWithDue = useMemo(
    () => tasks.filter((t) => t.dueDate),
    [tasks],
  );

  const upcoming = useMemo(
    () =>
      [...tasksWithDue]
        .filter((t) => !isBefore(parseISO(t.dueDate!), startOfDay(new Date())))
        .sort((a, b) => parseISO(a.dueDate!).getTime() - parseISO(b.dueDate!).getTime())
        .slice(0, 8),
    [tasksWithDue],
  );

  const dueThisWeek = tasksWithDue.filter((t) => {
    const d = parseISO(t.dueDate!);
    const now = new Date();
    const weekEnd = addDays(now, 7);
    return d >= startOfDay(now) && d <= weekEnd;
  }).length;

  const overdue = tasksWithDue.filter(
    (t) => isBefore(parseISO(t.dueDate!), startOfDay(new Date())) && t.status !== "done",
  ).length;

  const selectedTasks = tasksWithDue.filter((t) =>
    isSameDay(parseISO(t.dueDate!), selected),
  );

  return (
    <AppShell title="Calendar">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="flex items-center gap-4 rounded-2xl border-2 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-semibold">{dueThisWeek}</p>
              <p className="text-sm text-muted-foreground">Due this week</p>
            </div>
          </Card>
          <Card className="flex items-center gap-4 rounded-2xl border-2 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-semibold">{overdue}</p>
              <p className="text-sm text-muted-foreground">Overdue</p>
            </div>
          </Card>
          <Card className="flex items-center gap-4 rounded-2xl border-2 p-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-kanban-done/80 text-foreground">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-semibold">{tasksWithDue.length}</p>
              <p className="text-sm text-muted-foreground">Scheduled tasks</p>
            </div>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-2xl font-semibold">
                {format(cursor, "MMMM yyyy")}
              </h2>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    const today = new Date();
                    setCursor(today);
                    setSelected(today);
                  }}
                >
                  Today
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="rounded-full"
                  onClick={() => setCursor(addMonths(cursor, -1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="rounded-full"
                  onClick={() => setCursor(addMonths(cursor, 1))}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <Card className="rounded-2xl border-2 p-4 shadow-[var(--shadow-soft)]">
              <div className="mb-2 grid grid-cols-7 gap-1 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="py-2">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {days.map((day) => {
                  const dayTasks = tasksWithDue.filter((t) =>
                    isSameDay(parseISO(t.dueDate!), day),
                  );
                  const isSelected = isSameDay(day, selected);
                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      onClick={() => setSelected(day)}
                      className={cn(
                        "min-h-[88px] rounded-xl border-2 p-2 text-left transition-all hover:border-primary/30 hover:bg-muted/40",
                        !isSameMonth(day, cursor) && "opacity-35",
                        isToday(day) && "border-primary/40 bg-primary/5",
                        isSelected && "border-primary ring-2 ring-primary/20",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium",
                          isToday(day) && "bg-primary text-primary-foreground",
                        )}
                      >
                        {format(day, "d")}
                      </span>
                      <div className="mt-1.5 space-y-1">
                        {dayTasks.slice(0, 3).map((t) => (
                          <div
                            key={t.id}
                            className="flex items-center gap-1 truncate rounded-md bg-background/80 px-1.5 py-0.5 text-[10px] font-medium"
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 shrink-0 rounded-full",
                                PRIORITY_DOT[t.priority],
                              )}
                            />
                            <span className="truncate">{t.title}</span>
                          </div>
                        ))}
                        {dayTasks.length > 3 && (
                          <p className="text-[10px] text-muted-foreground">
                            +{dayTasks.length - 3} more
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>

            {selectedTasks.length > 0 && (
              <Card className="rounded-2xl border-2 p-4">
                <p className="mb-3 text-sm font-semibold">
                  {format(selected, "EEEE, MMM d")} — {selectedTasks.length} task
                  {selectedTasks.length !== 1 ? "s" : ""}
                </p>
                <div className="space-y-2">
                  {selectedTasks.map((t) => {
                    const project = projects.find((p) => p.id === t.projectId);
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{t.title}</p>
                          <p className="text-xs text-muted-foreground">{project?.name}</p>
                        </div>
                        <PriorityBadge priority={t.priority} />
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Card className="gap-3 rounded-2xl border-2 p-5">
              <p className="text-xs font-bold uppercase tracking-widest text-primary">
                Upcoming
              </p>
              {upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground">No upcoming deadlines.</p>
              ) : (
                <div className="space-y-3">
                  {upcoming.map((t) => {
                    const project = projects.find((p) => p.id === t.projectId);
                    return (
                      <div key={t.id} className="border-b border-border/60 pb-3 last:border-0 last:pb-0">
                        <p className="text-sm font-medium leading-snug">{t.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {project?.name} · {format(parseISO(t.dueDate!), "MMM d")}
                        </p>
                        <div className="mt-1.5">
                          <PriorityBadge priority={t.priority} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <Link
                to="/tasks"
                className="mt-2 inline-block text-xs font-medium text-primary hover:underline"
              >
                Open task board →
              </Link>
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
