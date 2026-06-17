import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type {
  Activity,
  Notification,
  Priority,
  Project,
  ProjectStatus,
  Task,
  TaskStatus,
  User,
} from "@/lib/types";
import {
  createTeamMember,
  deleteTeamMember,
  updateTeamMember,
} from "@/lib/api/admin.functions";
import {
  createMemberAsOwner,
  createProject,
  createTask,
  deleteProject,
  deleteTask as deleteTaskFromDb,
  fetchPendingInvites,
  fetchWorkspaceData,
  markNotificationsRead,
  sendMessage,
  updateProfile,
  updateProject,
  updateTaskInDb,
} from "@/lib/supabase/api";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./use-auth";
import type { MemberFormInput } from "@/components/member-form-dialog";
import type { TaskFormInput } from "@/components/task-form-dialog";
import { useBoardStore } from "@/lib/board-store";

type Workspace = { id: string; name: string; plan: string; memberCount: number; ownerId: string };

type AppDataContextValue = {
  loading: boolean;
  workspace: Workspace | null;
  me: User | null;
  isOwner: boolean;
  team: User[];
  pendingInvites: { id: string; email: string; created_at: string }[];
  projects: Project[];
  tasks: Task[];
  activities: Activity[];
  notifications: Notification[];
  userById: (id: string | null) => User | undefined;
  refresh: () => Promise<void>;
  createProject: (input: {
    name: string;
    description?: string;
    status?: ProjectStatus;
    priority?: Priority;
    dueDate?: string;
    memberIds?: string[];
  }) => Promise<void>;
  updateProject: (
    projectId: string,
    input: {
      name?: string;
      description?: string;
      status?: ProjectStatus;
      priority?: Priority;
      dueDate?: string | null;
      memberIds?: string[];
    },
  ) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  addMember: (input: MemberFormInput) => Promise<void>;
  editMember: (userId: string, input: MemberFormInput) => Promise<void>;
  removeMember: (userId: string) => Promise<void>;
  createTask: (projectId: string, input: TaskFormInput) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  updateTask: (taskId: string, input: TaskFormInput) => Promise<void>;
  moveTask: (taskId: string, toStatus: TaskStatus, toIndex: number) => Promise<void>;
  sendProjectMessage: (projectId: string, body: string) => Promise<void>;
  saveProfile: (patch: { full_name?: string; title?: string }) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
};

const AppDataContext = createContext<AppDataContextValue | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(false);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [me, setMe] = useState<User | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [team, setTeam] = useState<User[]>([]);
  const [pendingInvites, setPendingInvites] = useState<{ id: string; email: string; created_at: string }[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const setBoardTasks = useBoardStore((s) => s.setTasks);
  const boardMoveTask = useBoardStore((s) => s.moveTask);

  const refresh = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await fetchWorkspaceData(user.id);
      setWorkspace(data.workspace);
      setMe(data.me);
      setIsOwner(data.isOwner);
      setTeam(data.team);
      setProjects(data.projects);
      setTasks(data.tasks);
      setActivities(data.activities);
      setNotifications(data.notifications);
      setBoardTasks(data.tasks);

      if (data.isOwner) {
        const invites = await fetchPendingInvites(data.workspace.id);
        setPendingInvites(invites);
      } else {
        setPendingInvites([]);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load workspace");
    } finally {
      setLoading(false);
    }
  }, [user, setBoardTasks]);

  useEffect(() => {
    if (authLoading) return;
    if (user) refresh();
    else {
      setWorkspace(null);
      setMe(null);
      setIsOwner(false);
      setTeam([]);
      setPendingInvites([]);
      setProjects([]);
      setTasks([]);
      setBoardTasks([]);
    }
  }, [user, authLoading, refresh, setBoardTasks]);

  const userById = useCallback(
    (id: string | null) => (id ? team.find((u) => u.id === id) : undefined),
    [team],
  );

  const handleCreateProject = async (input: {
    name: string;
    description?: string;
    status?: ProjectStatus;
    priority?: Priority;
    dueDate?: string;
    memberIds?: string[];
  }) => {
    if (!user || !workspace) return;
    const project = await createProject(workspace.id, user.id, input);
    setProjects((p) => [project, ...p]);
    toast.success("Project created");
  };

  const handleUpdateProject = async (
    projectId: string,
    input: {
      name?: string;
      description?: string;
      status?: ProjectStatus;
      priority?: Priority;
      dueDate?: string | null;
      memberIds?: string[];
    },
  ) => {
    await updateProject(projectId, input);
    await refresh();
    toast.success("Project updated");
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteProject(projectId);
    setProjects((p) => p.filter((x) => x.id !== projectId));
    setTasks((t) => t.filter((x) => x.projectId !== projectId));
    toast.success("Project deleted");
  };

  const getAccessToken = async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Please sign in again.");
    return token;
  };

  const handleAddMember = async (input: MemberFormInput) => {
    if (!workspace) return;
    if (!input.password || input.password.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }

    try {
      const accessToken = await getAccessToken();
      await createTeamMember({
        data: {
          accessToken,
          workspaceId: workspace.id,
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          password: input.password,
          phone: input.phone,
        },
      });
    } catch {
      await createMemberAsOwner(workspace.id, {
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        password: input.password,
        phone: input.phone,
      });
    }

    await refresh();
    toast.success("Member added — they can sign in with email & password.");
  };

  const handleEditMember = async (userId: string, input: MemberFormInput) => {
    if (!workspace) return;
    try {
      const accessToken = await getAccessToken();
      await updateTeamMember({
        data: {
          accessToken,
          workspaceId: workspace.id,
          userId,
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          password: input.password,
          phone: input.phone,
        },
      });
    } catch (serverErr) {
      const { error } = await supabase.from("profiles").update({
        first_name: input.firstName.trim(),
        last_name: input.lastName.trim(),
        full_name: `${input.firstName.trim()} ${input.lastName.trim()}`.trim(),
        phone: input.phone?.trim() || "",
      }).eq("id", userId);
      if (error) throw serverErr;
      if (input.password) {
        toast.message("Profile updated. Password change needs SUPABASE_SERVICE_ROLE_KEY in .env.");
      }
    }
    await refresh();
    toast.success("Member updated");
  };

  const handleRemoveMember = async (userId: string) => {
    if (!workspace) return;
    try {
      const accessToken = await getAccessToken();
      await deleteTeamMember({
        data: { accessToken, workspaceId: workspace.id, userId },
      });
    } catch {
      if (userId === workspace.ownerId) throw new Error("Cannot remove the owner.");
      const { error } = await supabase
        .from("workspace_members")
        .delete()
        .eq("workspace_id", workspace.id)
        .eq("user_id", userId);
      if (error) throw error;
    }
    await refresh();
    toast.success("Member removed");
  };

  const handleCreateTask = async (projectId: string, input: TaskFormInput) => {
    if (!user) return;
    const task = await createTask(projectId, user.id, input);
    setTasks((t) => [...t, task]);
    useBoardStore.getState().addTask(task);
    toast.success("Task created");
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!isOwner) return;
    await deleteTaskFromDb(taskId);
    setTasks((t) => t.filter((x) => x.id !== taskId));
    useBoardStore.getState().deleteTask(taskId);
    toast.success("Task deleted");
  };

  const handleUpdateTask = async (taskId: string, input: TaskFormInput) => {
    await updateTaskInDb(taskId, {
      title: input.title,
      description: input.description,
      priority: input.priority,
      dueDate: input.dueDate,
      assigneeId: input.assigneeId,
      status: input.status,
    });
    const patch = {
      title: input.title,
      description: input.description || "",
      priority: input.priority || "medium",
      dueDate: input.dueDate ?? null,
      assigneeId: input.assigneeId ?? null,
      status: input.status || "todo",
    } as const;
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
    useBoardStore.getState().updateTask(taskId, patch);
    toast.success("Task updated");
  };

  const handleMoveTask = async (taskId: string, toStatus: TaskStatus, toIndex: number) => {
    boardMoveTask(taskId, toStatus, toIndex);
    const updated = useBoardStore.getState().tasks;
    setTasks(updated);
    const moved = updated.find((t) => t.id === taskId);
    if (!moved) return;
    try {
      await updateTaskInDb(taskId, { status: toStatus, position: toIndex });
      const sameColumn = updated.filter(
        (t) => t.projectId === moved.projectId && t.status === toStatus,
      );
      await Promise.all(
        sameColumn.map((t, i) => updateTaskInDb(t.id, { position: i })),
      );
    } catch {
      toast.error("Failed to save task move");
      refresh();
    }
  };

  const handleSendMessage = async (projectId: string, body: string) => {
    if (!user) return;
    await sendMessage(projectId, user.id, body);
  };

  const handleSaveProfile = async (patch: { full_name?: string; title?: string }) => {
    if (!user) return;
    await updateProfile(user.id, patch);
    await refresh();
    toast.success("Profile saved");
  };

  const handleMarkAllRead = async () => {
    if (!user) return;
    await markNotificationsRead(user.id);
    setNotifications((n) => n.map((x) => ({ ...x, read: true })));
  };

  const value = useMemo(
    () => ({
      loading: authLoading || loading,
      workspace,
      me,
      isOwner,
      team,
      pendingInvites,
      projects,
      tasks,
      activities,
      notifications,
      userById,
      refresh,
      createProject: handleCreateProject,
      updateProject: handleUpdateProject,
      deleteProject: handleDeleteProject,
      addMember: handleAddMember,
      editMember: handleEditMember,
      removeMember: handleRemoveMember,
      createTask: handleCreateTask,
      deleteTask: handleDeleteTask,
      updateTask: handleUpdateTask,
      moveTask: handleMoveTask,
      sendProjectMessage: handleSendMessage,
      saveProfile: handleSaveProfile,
      markAllNotificationsRead: handleMarkAllRead,
    }),
    [
      authLoading,
      loading,
      workspace,
      me,
      isOwner,
      team,
      pendingInvites,
      projects,
      tasks,
      activities,
      notifications,
      userById,
      refresh,
    ],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData() {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error("useAppData must be used within AppDataProvider");
  return ctx;
}

export function useAppDataOptional() {
  return useContext(AppDataContext);
}
