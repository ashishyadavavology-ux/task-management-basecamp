import { useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { ArrowRight, Calendar, CheckCircle2, ListTodo, Users } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ProjectStatusBadge, PriorityBadge } from "@/components/badges";
import { UserAvatar } from "@/components/user-avatar";
import { getUserDisplayName } from "@/lib/user-display";
import type { Project, Task, User } from "@/lib/types";

export function ProjectDetailSheet({
  project,
  tasks,
  open,
  onOpenChange,
  userById,
}: {
  project: Project | null;
  tasks: Task[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userById: (id: string | null) => User | undefined;
}) {
  const navigate = useNavigate();

  if (!project) return null;

  const projectTasks = tasks.filter((t) => t.projectId === project.id);
  const done = projectTasks.filter((t) => t.status === "done").length;
  const inProgress = projectTasks.filter((t) => t.status === "in_progress").length;
  const todo = projectTasks.filter((t) => t.status === "todo").length;
  const members = project.memberIds.map((id) => userById(id)).filter(Boolean) as User[];

  const openBoard = () => {
    onOpenChange(false);
    navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader className="space-y-3 text-left">
          <div className="flex items-center gap-2.5">
            <span
              className="h-4 w-4 shrink-0 rounded-full"
              style={{ background: project.color }}
            />
            <SheetTitle className="font-display text-xl">{project.name}</SheetTitle>
          </div>
          <div className="flex flex-wrap gap-2">
            <ProjectStatusBadge status={project.status} />
            <PriorityBadge priority={project.priority} />
          </div>
          <SheetDescription className="text-sm leading-relaxed text-foreground/80">
            {project.description || "No description yet."}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-6">
          <div className="space-y-2">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Progress</span>
              <span>{project.progress}%</span>
            </div>
            <Progress value={project.progress} className="h-2" />
          </div>

          {project.dueDate && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Calendar className="h-4 w-4" />
              Due {format(new Date(project.dueDate), "EEEE, MMM d, yyyy")}
            </div>
          )}

          {project.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {project.tags.map((t) => (
                <span
                  key={t}
                  className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                >
                  #{t}
                </span>
              ))}
            </div>
          )}

          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Tasks
            </p>
            <div className="grid grid-cols-3 gap-2">
              <StatBox icon={ListTodo} label="To do" value={todo} />
              <StatBox icon={Users} label="In progress" value={inProgress} />
              <StatBox icon={CheckCircle2} label="Done" value={done} />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {projectTasks.length} total tasks
            </p>
          </div>

          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Team ({members.length})
            </p>
            <div className="space-y-2">
              {members.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center gap-3 rounded-xl border px-3 py-2"
                >
                  <UserAvatar user={u} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{getUserDisplayName(u)}</p>
                    {u.title && (
                      <p className="truncate text-xs text-muted-foreground">{u.title}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Button className="w-full rounded-full" onClick={openBoard}>
            Open board <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function StatBox({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof ListTodo;
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-xl border bg-muted/30 px-3 py-2.5 text-center">
      <Icon className="mx-auto mb-1 h-4 w-4 text-muted-foreground" />
      <p className="text-lg font-semibold">{value}</p>
      <p className="text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}
