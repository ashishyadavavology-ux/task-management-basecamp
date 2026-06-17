import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { format } from "date-fns";
import { AppShell } from "@/components/app-shell";
import { KanbanBoard } from "@/components/kanban-board";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PriorityBadge } from "@/components/badges";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { TaskFormDialog } from "@/components/task-form-dialog";
import { Trash2, Pencil } from "lucide-react";
import { useAppData } from "@/hooks/use-app-data";
import { useBoardStore } from "@/lib/board-store";
import type { Task } from "@/lib/types";

export const Route = createFileRoute("/tasks")({
  head: () => ({ meta: [{ title: "Task Management — Basecamp" }] }),
  component: TaskManagement,
});

function TaskManagement() {
  const { projects, tasks, team, userById, isOwner, deleteTask, updateTask } = useAppData();
  const boardTasks = useBoardStore((s) => s.tasks);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const activeProject = projects.find((p) => p.id === projectId);
  const members = (activeProject?.memberIds || [])
    .map((id) => userById(id))
    .filter(Boolean);
  const listMembers = members.length > 0 ? members : team;

  useEffect(() => {
    if (!projectId && projects[0]) setProjectId(projects[0].id);
    if (projectId && !projects.find((p) => p.id === projectId)) {
      setProjectId(projects[0]?.id ?? "");
    }
  }, [projects, projectId]);

  const projectTasks = boardTasks.filter((t) => t.projectId === projectId);
  const myTasks = tasks.filter((t) => t.assigneeId);

  return (
    <AppShell title="Task Management">
      <div className="mx-auto max-w-7xl space-y-6">
        {projects.length === 0 ? (
          <Card className="rounded-2xl border-2 border-dashed p-12 text-center">
            <p className="text-muted-foreground">No projects yet. Create a project to manage tasks.</p>
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-primary">Projects</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {projectTasks.length} tasks in selected project
                </p>
              </div>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="w-[220px] rounded-xl">
                  <SelectValue placeholder="Select project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {activeProject && (
              <Card className="gap-2 rounded-2xl border-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ background: activeProject.color }}
                  />
                  <p className="font-medium">{activeProject.name}</p>
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: activeProject.id }}
                    className="text-xs text-primary hover:underline"
                  >
                    View project →
                  </Link>
                </div>
                <p className="text-sm text-muted-foreground">{activeProject.description}</p>
              </Card>
            )}

            {projectId && <KanbanBoard projectId={projectId} />}

            {myTasks.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                  All assigned tasks
                </p>
                <Card className="divide-y p-0">
                  {myTasks.map((t) => {
                    const project = projects.find((p) => p.id === t.projectId);
                    return (
                      <div key={t.id} className="flex items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{t.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {project?.name} · {t.status.replace("_", " ")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <PriorityBadge priority={t.priority} />
                          {t.dueDate && (
                            <span className="text-xs text-muted-foreground">
                              {format(new Date(t.dueDate), "MMM d")}
                            </span>
                          )}
                          <UserAvatar user={userById(t.assigneeId)} size="sm" />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => setEditingTask(t)}
                            aria-label="Edit task"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          {isOwner && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:bg-destructive/10"
                              onClick={() => {
                                if (window.confirm(`Delete task "${t.title}"?`)) deleteTask(t.id);
                              }}
                              aria-label="Delete task"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </Card>
              </div>
            )}
          </>
        )}
      </div>

      <TaskFormDialog
        open={!!editingTask}
        onOpenChange={(o) => !o && setEditingTask(null)}
        task={editingTask}
        members={listMembers}
        onSubmit={async (input) => {
          if (editingTask) await updateTask(editingTask.id, input);
        }}
      />
    </AppShell>
  );
}
