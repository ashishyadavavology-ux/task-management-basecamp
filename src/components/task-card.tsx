import { MessageSquare, Paperclip, CheckSquare, CalendarClock, Trash2, Pencil } from "lucide-react";
import { format } from "date-fns";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PriorityBadge } from "@/components/badges";
import { UserAvatar } from "@/components/user-avatar";
import type { Task, User } from "@/lib/types";
import { cn } from "@/lib/utils";

export function TaskCard({
  task,
  dragging,
  assignee,
  canDelete,
  onDelete,
  canEdit,
  onEdit,
}: {
  task: Task;
  dragging?: boolean;
  assignee?: User | null;
  canDelete?: boolean;
  onDelete?: () => void;
  canEdit?: boolean;
  onEdit?: () => void;
}) {
  const doneSubtasks = task.subtasks.filter((s) => s.done).length;

  return (
    <Card
      className={cn(
        "group relative cursor-grab gap-2.5 rounded-xl border-2 border-border/60 bg-card p-3.5 shadow-[var(--shadow-soft)] transition-all active:cursor-grabbing",
        "hover:border-primary/20 hover:shadow-[var(--shadow-card)]",
        dragging && "rotate-1 border-primary/30 shadow-[var(--shadow-lift)] ring-2 ring-primary/20",
      )}
    >
      {(canEdit || canDelete) && (
        <div className="absolute right-1 top-1 z-10 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          {canEdit && onEdit && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:bg-primary/10 hover:text-primary"
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              aria-label="Edit task"
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          )}
          {canDelete && onDelete && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                if (window.confirm(`Delete task "${task.title}"?`)) onDelete();
              }}
              aria-label="Delete task"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      )}

      <div className="flex items-start justify-between gap-2 pr-14">
        <p className="text-sm font-semibold leading-snug">{task.title}</p>
        <PriorityBadge priority={task.priority} className="shrink-0 text-[10px]" />
      </div>

      {task.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {task.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
          {task.subtasks.length > 0 && (
            <span className="flex items-center gap-1">
              <CheckSquare className="h-3.5 w-3.5" />
              {doneSubtasks}/{task.subtasks.length}
            </span>
          )}
          {task.commentCount > 0 && (
            <span className="flex items-center gap-1">
              <MessageSquare className="h-3.5 w-3.5" />
              {task.commentCount}
            </span>
          )}
          {task.attachmentCount > 0 && (
            <span className="flex items-center gap-1">
              <Paperclip className="h-3.5 w-3.5" />
              {task.attachmentCount}
            </span>
          )}
          {task.dueDate && (
            <span className="flex items-center gap-1 font-medium">
              <CalendarClock className="h-3.5 w-3.5" />
              {format(new Date(task.dueDate), "MMM d")}
            </span>
          )}
        </div>
        <UserAvatar user={assignee} size="sm" />
      </div>
    </Card>
  );
}
