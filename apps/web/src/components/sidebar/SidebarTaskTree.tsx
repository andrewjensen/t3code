import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { ChevronDownIcon, CircleCheckIcon, CircleIcon, PlusIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import * as Schema from "effect/Schema";
import { memo, useState, type ReactNode } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { TASK_COLOR_HEX, type EnvironmentTask, type TaskGroup } from "../../tasks/taskModel";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const TOGGLE_ROW_CLASS_NAME =
  "flex h-7 w-full cursor-pointer items-center gap-2 rounded-md ps-9 pe-2.5 text-left text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground";

/** The task's sidebar tree row; its thread rows name it as their parent. */
export function sidebarTaskRowId(task: EnvironmentTask | null) {
  return task === null ? "task:none" : `task:${task.key}`;
}

const TaskCollapsedOverrides = Schema.Record(Schema.String, Schema.Boolean);

/** Per-device open state of task groups. Done tasks start closed, others open. */
export function useSidebarTaskTreeState() {
  const [collapsedOverrides, setCollapsedOverrides] = useLocalStorage(
    "t3code:sidebar:task-collapsed",
    {},
    TaskCollapsedOverrides,
  );
  const [showDone, setShowDone] = useLocalStorage(
    "t3code:sidebar:tasks-show-done",
    false,
    Schema.Boolean,
  );
  const [openSnoozedKeys, setOpenSnoozedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const isCollapsed = (task: EnvironmentTask | null) =>
    collapsedOverrides[sidebarTaskRowId(task)] ?? task?.status === "done";
  return {
    isCollapsed,
    toggleCollapsed: (task: EnvironmentTask | null) => {
      const id = sidebarTaskRowId(task);
      const next = !isCollapsed(task);
      setCollapsedOverrides((current) => ({ ...current, [id]: next }));
    },
    isSnoozedOpen: (task: EnvironmentTask | null) => openSnoozedKeys.has(sidebarTaskRowId(task)),
    toggleSnoozed: (task: EnvironmentTask | null) =>
      setOpenSnoozedKeys((current) => {
        const next = new Set(current);
        const id = sidebarTaskRowId(task);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    showDone,
    toggleShowDone: () => setShowDone((value) => !value),
  };
}

function taskActivity(group: TaskGroup<EnvironmentThreadShell>) {
  let working = false;
  for (const threads of Object.values(group.sections)) {
    for (const thread of threads) {
      if (
        thread.hasPendingApprovals ||
        thread.hasPendingUserInput ||
        thread.pendingSubagentRequest != null
      ) {
        return "attention" as const;
      }
      if (!working && isThreadWorking(thread)) working = true;
    }
  }
  return working ? ("working" as const) : null;
}

export const SidebarTaskHeader = memo(function SidebarTaskHeader(props: {
  group: TaskGroup<EnvironmentThreadShell>;
  collapsed: boolean;
  onToggle: (task: EnvironmentTask | null) => void;
  onOpen: (task: EnvironmentTask) => void;
  onNewThread: (task: EnvironmentTask | null) => void;
}) {
  const gt = useGT();
  const { group, collapsed } = props;
  const task = group.task;
  const rowId = sidebarTaskRowId(task);
  const title = task?.title ?? gt`No task`;
  const activity = taskActivity(group);
  return (
    <li data-testid="sidebar-task" className="group/task list-none">
      <div className="flex h-8 items-center gap-1 rounded-(--control-radius) ps-0.5 pe-(--sidebar-row-content-inset) hover:bg-sidebar-row-hover">
        <button
          type="button"
          data-sidebar-row={rowId}
          aria-expanded={!collapsed}
          aria-label={collapsed ? gt`Expand ${{ task: title }}` : gt`Collapse ${{ task: title }}`}
          onClick={() => props.onToggle(task)}
          className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-sidebar-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <ChevronDownIcon
            aria-hidden
            className={cn("size-3 transition-transform", collapsed && "-rotate-90")}
          />
        </button>
        <button
          type="button"
          onClick={() => (task ? props.onOpen(task) : props.onToggle(task))}
          className={cn(
            "min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-medium outline-none focus-visible:underline",
            task ? "text-sidebar-foreground/90" : "text-sidebar-muted-foreground",
          )}
          dir={textDirection(title)}
        >
          {title}
        </button>
        {activity ? (
          <span
            role="img"
            aria-label={activity === "attention" ? gt`Needs you` : gt`Working`}
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              activity === "attention" ? "bg-warning" : "bg-info",
            )}
          />
        ) : null}
        {collapsed && group.threadCount > 0 ? (
          <span className="text-xs tabular-nums text-sidebar-muted-foreground group-hover/task:hidden">
            {group.threadCount}
          </span>
        ) : null}
        <span className="hidden group-hover/task:flex group-focus-within/task:flex pointer-coarse:flex">
          <SharedTooltipTrigger
            render={
              <Button
                data-sidebar-action-for={rowId}
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`New thread in ${{ task: title }}`}
                onClick={() => props.onNewThread(task)}
              />
            }
            label={gt`New thread in ${{ task: title }}`}
          >
            <PlusIcon aria-hidden />
          </SharedTooltipTrigger>
        </span>
        {task ? (
          task.status === "done" ? (
            <CircleCheckIcon
              role="img"
              aria-label={gt({ context: "task status" })`Done`}
              className="size-3.5 shrink-0 text-success-foreground"
            />
          ) : (
            <CircleIcon
              role="img"
              aria-label={gt({ context: "task status" })`In progress`}
              className="size-3.5 shrink-0 text-sidebar-muted-foreground"
            />
          )
        ) : null}
      </div>
    </li>
  );
});

/** A task's header and rows, with its color as a stripe down the whole group. */
export function SidebarTaskGroup(props: { task: EnvironmentTask | null; children: ReactNode }) {
  return (
    <li className="relative mt-2 list-none">
      {props.task ? (
        <div
          aria-hidden
          className="absolute inset-y-0 start-0 w-0.5"
          style={{ backgroundColor: TASK_COLOR_HEX[props.task.color] }}
        />
      ) : null}
      <ul className="ps-1">{props.children}</ul>
    </li>
  );
}

export function SidebarTaskDivider() {
  return <li aria-hidden className="mx-3 my-0.5 h-px list-none bg-sidebar-border/60" />;
}

export function SidebarTaskEmptyRow() {
  return (
    <li className="flex h-7 list-none items-center ps-9 text-xs text-sidebar-muted-foreground/70">
      <T>No threads yet</T>
    </li>
  );
}

export function SidebarTaskSnoozedToggle(props: {
  rowId: string;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  const gt = useGT();
  return (
    <li className="list-none">
      <button
        type="button"
        data-sidebar-row={`${props.rowId}:snoozed`}
        data-sidebar-parent={props.rowId}
        aria-expanded={props.open}
        onClick={props.onToggle}
        className={TOGGLE_ROW_CLASS_NAME}
      >
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3 shrink-0 transition-transform", !props.open && "-rotate-90")}
        />
        {gt`Snoozed (${{ count: props.count }})`}
      </button>
    </li>
  );
}

export function SidebarTaskDoneToggle(props: {
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  const gt = useGT();
  return (
    <li className="mt-2 list-none">
      <button
        type="button"
        data-sidebar-row="tasks:done"
        aria-expanded={props.open}
        onClick={props.onToggle}
        className={cn(TOGGLE_ROW_CLASS_NAME, "ps-2.5")}
      >
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3 shrink-0 transition-transform", !props.open && "-rotate-90")}
        />
        {props.open ? gt`Hide done` : gt`Show done (${{ count: props.count }})`}
      </button>
    </li>
  );
}

export function SidebarNewTaskRow(props: { onNewTask: () => void; disabled: boolean }) {
  return (
    <li className="mb-1 list-none">
      <button
        type="button"
        data-sidebar-row="tasks:new"
        disabled={props.disabled}
        onClick={props.onNewTask}
        className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-xs text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground disabled:cursor-default disabled:opacity-50"
      >
        <PlusIcon aria-hidden className="size-3.5 shrink-0" />
        <T>New task</T>
      </button>
    </li>
  );
}
