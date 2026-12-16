import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  AuthOrchestrationOperateScope,
  isListedThreadLineage,
  jiraIssueKeyFromUrl,
  TASK_COLORS,
  type EnvironmentId,
  type TaskId,
} from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import {
  ChevronDownIcon,
  CircleCheckIcon,
  CircleIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  PinIcon,
  PlusIcon,
} from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { isElectron } from "../../env";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useDelegatedUnderParent, useProjects } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { environmentThreadShells } from "../../state/threads";
import {
  groupThreadsByTask,
  resolveThreadTaskKey,
  TASK_COLOR_HEX,
  TASK_SECTIONS,
  taskDefaultProject,
  taskKey,
  type EnvironmentTask,
} from "../../tasks/taskModel";
import { updateTask, useTasksState } from "../../tasks/taskState";
import { textDirection } from "../../textDirection";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

export function TaskPage(props: { environmentId: EnvironmentId; taskId: TaskId }) {
  const gt = useGT();
  const tasksState = useTasksState();
  const task = tasksState.taskByKey.get(taskKey(props.environmentId, props.taskId));
  return (
    <SidebarInset
      {...workspaceAreaProps("task", 1, gt`Task`)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {isElectron ? <WorkspacePageHeader electron /> : null}
      {task ? (
        <TaskDetails key={task.key} task={task} />
      ) : (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>
              <T>Task not found</T>
            </EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
    </SidebarInset>
  );
}

function TaskDetails({ task }: { task: EnvironmentTask }) {
  const gt = useGT();
  const canEdit = useEnvironmentScope(task.environmentId, AuthOrchestrationOperateScope);
  const saveFailed = gt`Could not save the task`;
  const save = (input: Omit<Parameters<typeof updateTask>[1], "id">) =>
    void updateTask(task.environmentId, { id: task.id, ...input }, saveFailed);
  const [title, setTitle] = useState(task.title);
  const [jiraUrl, setJiraUrl] = useState(task.jiraUrl ?? "");
  const [editingDescription, setEditingDescription] = useState(false);
  const [description, setDescription] = useState(task.description);
  const jiraKey = jiraIssueKeyFromUrl(task.jiraUrl);

  const commitTitle = () => {
    const next = title.trim();
    if (next === "" || next === task.title) return setTitle(task.title);
    save({ title: next });
  };
  const commitJiraUrl = () => {
    const next = jiraUrl.trim();
    if (next === (task.jiraUrl ?? "")) return;
    if (next !== "" && !/^https?:\/\/\S+$/.test(next)) return setJiraUrl(task.jiraUrl ?? "");
    save({ jiraUrl: next === "" ? null : next });
  };
  const commitDescription = () => {
    setEditingDescription(false);
    if (description !== task.description) save({ description });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8">
        <div
          className="flex flex-col gap-3 border-s-4 ps-4"
          style={{ borderInlineStartColor: TASK_COLOR_HEX[task.color] }}
        >
          <div className="flex items-center gap-3">
            <Input
              aria-label={gt`Task title`}
              dir="auto"
              disabled={!canEdit}
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") setTitle(task.title);
              }}
              size="lg"
              className="flex-1"
            />
            <Button
              variant="outline"
              size="sm"
              disabled={!canEdit}
              onClick={() => save({ status: task.status === "done" ? "in_progress" : "done" })}
            >
              {task.status === "done" ? (
                <>
                  <CircleCheckIcon aria-hidden className="text-success-foreground" />
                  <T>Done</T>
                </>
              ) : (
                <>
                  <CircleIcon aria-hidden />
                  <T>In progress</T>
                </>
              )}
            </Button>
          </div>
          <div role="radiogroup" aria-label={gt`Task color`} className="flex items-center gap-2">
            {TASK_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={task.color === color}
                aria-label={color}
                disabled={!canEdit}
                onClick={() => save({ color })}
                className={cn(
                  "size-5 cursor-pointer rounded-full ring-offset-2 ring-offset-background disabled:cursor-default",
                  task.color === color && "ring-2 ring-foreground/60",
                )}
                style={{ backgroundColor: TASK_COLOR_HEX[color] }}
              />
            ))}
          </div>
        </div>

        <section className="flex flex-col gap-1.5">
          <label htmlFor="task-jira-url" className="text-xs font-medium text-muted-foreground">
            <T>Jira ticket</T>
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="task-jira-url"
              type="url"
              dir="ltr"
              placeholder="https://…/browse/PROJ-123"
              disabled={!canEdit}
              value={jiraUrl}
              onChange={(event) => setJiraUrl(event.target.value)}
              onBlur={commitJiraUrl}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className="flex-1"
            />
            {task.jiraUrl ? (
              <a
                href={task.jiraUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                {jiraKey ?? <T>Open</T>}
                <ExternalLinkIcon aria-hidden className="size-3.5" />
              </a>
            ) : null}
          </div>
        </section>

        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-medium text-muted-foreground">
              <T>Description</T>
            </h2>
            {canEdit && !editingDescription ? (
              <Button variant="ghost" size="xs" onClick={() => setEditingDescription(true)}>
                <T>Edit</T>
              </Button>
            ) : null}
          </div>
          {editingDescription ? (
            <Textarea
              aria-label={gt`Description`}
              dir="auto"
              autoFocus
              value={description}
              maxLength={50_000}
              onChange={(event) => setDescription(event.target.value)}
              onBlur={commitDescription}
              className="min-h-40"
            />
          ) : task.description.trim() !== "" ? (
            <ChatMarkdown
              text={task.description}
              cwd={undefined}
              environmentId={task.environmentId}
              parseRawHtml={false}
              className="text-sm"
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              <T>No description</T>
            </p>
          )}
        </section>

        <TaskThreadList task={task} canEdit={canEdit} />
      </div>
    </div>
  );
}

function TaskThreadList({ task, canEdit }: { task: EnvironmentTask; canEdit: boolean }) {
  const gt = useGT();
  const router = useRouter();
  const tasksState = useTasksState();
  const delegatedUnderParent = useDelegatedUnderParent();
  const shells = useAtomValue(environmentThreadShells.threadShellsAtom);
  const now = `${useNowMinute()}:00.000Z`;
  const newThreadContext = useHandleNewThread();
  const [showArchived, setShowArchived] = useState(false);
  const find = (environmentId: EnvironmentId, threadId: string) =>
    shells.find((shell) => shell.environmentId === environmentId && shell.id === threadId);
  const inTask = (thread: EnvironmentThreadShell) =>
    resolveThreadTaskKey(thread, tasksState, find) === task.key;
  const listed = shells.filter((thread) => isListedThreadLineage(thread.lineage) && inTask(thread));
  const partition = partitionThreadList({
    threads: listed,
    now,
    delegatedUnderParent,
    workingShelfEnabled: true,
  });
  const archived = listed.filter((thread) => thread.archivedAt !== null);
  const { inProgress, done } = groupThreadsByTask({
    sections: {
      pinned: partition.pinnedThreads,
      active: partition.activeThreads,
      working: partition.workingThreads,
      snoozed: partition.snoozedThreads,
      settled: partition.settledThreads,
    },
    tasks: [task],
    taskKeyOf: () => task.key,
    query: "",
  });
  const group = inProgress[0] ?? done[0];

  const startThread = () => {
    const recent = taskDefaultProject(listed);
    const fallback = newThreadContext.defaultProjectRef;
    const projectRef = recent
      ? scopeProjectRef(recent.environmentId, recent.projectId)
      : fallback?.environmentId === task.environmentId
        ? fallback
        : null;
    if (projectRef === null) return;
    void newThreadContext.handleNewThread(projectRef, {
      task: { environmentId: task.environmentId, taskId: task.id },
    });
  };
  const openThread = (thread: EnvironmentThreadShell) =>
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: thread.environmentId, threadId: thread.id },
    });

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium text-muted-foreground">
          {gt`Threads (${{ count: (group?.threadCount ?? 0) + archived.length }})`}
        </h2>
        <Button variant="ghost" size="xs" disabled={!canEdit} onClick={startThread}>
          <PlusIcon aria-hidden />
          <T>New thread</T>
        </Button>
      </div>
      {group === undefined || group.threadCount === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No threads yet</T>
        </p>
      ) : (
        <ul className="flex flex-col gap-px">
          {TASK_SECTIONS.flatMap((section, index) => {
            const threads = group.sections[section];
            if (threads.length === 0) return [];
            const divider = TASK_SECTIONS.slice(0, index).some(
              (s) => group.sections[s].length > 0,
            ) ? (
              <li key={`${section}:divider`} aria-hidden className="my-1 h-px bg-border" />
            ) : null;
            return [
              divider,
              ...threads.map((thread) => (
                <TaskThreadRow key={thread.id} thread={thread} now={now} onOpen={openThread} />
              )),
            ];
          })}
        </ul>
      )}
      {archived.length > 0 ? (
        <div className="mt-2 flex flex-col gap-px">
          <button
            type="button"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((value) => !value)}
            className="flex h-7 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3 transition-transform", !showArchived && "-rotate-90")}
            />
            {gt`Archived (${{ count: archived.length }})`}
          </button>
          {showArchived ? (
            <ul className="flex flex-col gap-px">
              {archived.map((thread) => (
                <TaskThreadRow key={thread.id} thread={thread} now={now} onOpen={openThread} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function TaskThreadRow(props: {
  thread: EnvironmentThreadShell;
  now: string;
  onOpen: (thread: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const projects = useProjects();
  const { thread } = props;
  const activityAt = resolveThreadActivityTimestamp(thread);
  const project = projects.find(
    (candidate) =>
      candidate.environmentId === thread.environmentId && candidate.id === thread.projectId,
  );
  const needsYou =
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest != null;
  const working = !needsYou && isThreadWorking(thread);
  return (
    <li className="list-none">
      <button
        type="button"
        onClick={() => props.onOpen(thread)}
        className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm hover:bg-accent"
      >
        <span
          role={needsYou || working ? "img" : undefined}
          aria-label={needsYou ? gt`Needs you` : working ? gt`Working` : undefined}
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            needsYou ? "bg-warning" : working ? "bg-info" : "bg-transparent",
          )}
        />
        {thread.pinnedAt != null ? (
          <PinIcon aria-label={gt`Pinned`} className="size-3 shrink-0 text-muted-foreground" />
        ) : null}
        <span className="min-w-0 flex-1 truncate" dir={textDirection(thread.title)}>
          {thread.title}
        </span>
        {project ? (
          <span
            className="max-w-[25%] min-w-0 truncate text-xs text-muted-foreground"
            dir={textDirection(project.title)}
          >
            {project.title}
          </span>
        ) : null}
        {thread.branch ? (
          <span className="flex max-w-[25%] min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <GitBranchIcon aria-hidden className="size-3 shrink-0" />
            <span className="truncate" dir="ltr">
              {thread.branch}
            </span>
          </span>
        ) : null}
        {activityAt === null ? null : (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatRelativeTimeLabel(activityAt, Date.parse(props.now), m)}
          </span>
        )}
      </button>
    </li>
  );
}
