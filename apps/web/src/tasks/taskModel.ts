import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type EnvironmentId,
  isListedThreadLineage,
  type Task,
  type TaskColor,
  type TaskId,
  type TaskListResult,
} from "@t3tools/contracts";

export const TASK_COLOR_HEX: Record<TaskColor, string> = {
  red: "#EF4444",
  orange: "#F97316",
  yellow: "#EAB308",
  green: "#22C55E",
  blue: "#3B82F6",
  purple: "#A855F7",
};

export interface EnvironmentTask extends Task {
  readonly environmentId: EnvironmentId;
  /** `<environmentId>:<taskId>`, unique across environments. */
  readonly key: string;
}

export interface TasksState {
  /** Newest first. */
  readonly tasks: readonly EnvironmentTask[];
  readonly taskByKey: ReadonlyMap<string, EnvironmentTask>;
  /** Thread key (`<environmentId>:<threadId>`) to the task key it is assigned to. */
  readonly taskKeyByThreadKey: ReadonlyMap<string, string>;
}

export const taskKey = (environmentId: EnvironmentId, taskId: TaskId) =>
  `${environmentId}:${taskId}`;

const threadKeyOf = (environmentId: EnvironmentId, threadId: string) =>
  `${environmentId}:${threadId}`;

export function buildTasksState(
  lists: ReadonlyArray<readonly [EnvironmentId, TaskListResult | null]>,
): TasksState {
  const tasks: EnvironmentTask[] = [];
  const taskKeyByThreadKey = new Map<string, string>();
  for (const [environmentId, list] of lists) {
    if (list === null) continue;
    for (const task of list.tasks) {
      tasks.push({ ...task, environmentId, key: taskKey(environmentId, task.id) });
    }
    for (const assignment of list.assignments) {
      taskKeyByThreadKey.set(
        threadKeyOf(environmentId, assignment.threadId),
        taskKey(environmentId, assignment.taskId),
      );
    }
  }
  tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { tasks, taskByKey: new Map(tasks.map((task) => [task.key, task])), taskKeyByThreadKey };
}

type TaskThread = Pick<
  EnvironmentThreadShell,
  "id" | "environmentId" | "lineage" | "delegatedFrom"
>;

/** Subagents, side chats and delegated tasks follow their parent; a fork is a thread of its own. */
function parentRef(thread: TaskThread) {
  if (!isListedThreadLineage(thread.lineage)) {
    const parentThreadId = thread.lineage.parentThreadId;
    return parentThreadId === null
      ? null
      : { environmentId: thread.environmentId, threadId: parentThreadId };
  }
  return thread.delegatedFrom == null
    ? null
    : {
        environmentId: thread.delegatedFrom.environmentId,
        threadId: thread.delegatedFrom.threadId,
      };
}

/** A thread's own task, otherwise the nearest ancestor's: subagent children follow their parent. */
export function resolveThreadTaskKey(
  thread: TaskThread,
  state: Pick<TasksState, "taskKeyByThreadKey" | "taskByKey">,
  findThread: (environmentId: EnvironmentId, threadId: string) => TaskThread | undefined,
): string | null {
  const visited = new Set<string>();
  let current: TaskThread | undefined = thread;
  while (current !== undefined) {
    const key = threadKeyOf(current.environmentId, current.id);
    if (visited.has(key)) return null;
    visited.add(key);
    const assigned = state.taskKeyByThreadKey.get(key);
    if (assigned !== undefined && state.taskByKey.has(assigned)) return assigned;
    const parent = parentRef(current);
    if (parent === null) return null;
    current = findThread(parent.environmentId, parent.threadId);
  }
  return null;
}

export const TASK_SECTIONS = ["pinned", "active", "working", "snoozed", "settled"] as const;
export type TaskSection = (typeof TASK_SECTIONS)[number];

export type TaskSections<T> = Record<TaskSection, readonly T[]>;

export interface TaskGroup<T> {
  /** Null for the "No task" group. */
  readonly task: EnvironmentTask | null;
  readonly sections: TaskSections<T>;
  readonly threadCount: number;
}

export interface TaskGroups<T> {
  readonly noTask: TaskGroup<T>;
  readonly inProgress: readonly TaskGroup<T>[];
  readonly done: readonly TaskGroup<T>[];
}

const emptySections = <T>(): Record<TaskSection, T[]> => ({
  pinned: [],
  active: [],
  working: [],
  snoozed: [],
  settled: [],
});

const matches = (text: string, query: string) => text.toLocaleLowerCase().includes(query);

/**
 * Splits each sidebar section across tasks, keeping the section's order. While searching, a task
 * whose title matches keeps every thread; otherwise only matching threads are kept and tasks left
 * empty are dropped.
 */
export function groupThreadsByTask<T extends { readonly title: string }>(input: {
  readonly sections: TaskSections<T>;
  readonly tasks: readonly EnvironmentTask[];
  readonly taskKeyOf: (thread: T) => string | null;
  readonly query: string;
}): TaskGroups<T> {
  const query = input.query.trim().toLocaleLowerCase();
  const byTask = new Map<string | null, Record<TaskSection, T[]>>();
  const sectionsFor = (key: string | null) => {
    let sections = byTask.get(key);
    if (sections === undefined) {
      sections = emptySections<T>();
      byTask.set(key, sections);
    }
    return sections;
  };
  const taskKeys = new Set(input.tasks.map((task) => task.key));
  const titleMatches = new Set(
    query === "" ? [] : input.tasks.filter((task) => matches(task.title, query)).map((t) => t.key),
  );
  for (const section of TASK_SECTIONS) {
    for (const thread of input.sections[section]) {
      const assigned = input.taskKeyOf(thread);
      const key = assigned !== null && taskKeys.has(assigned) ? assigned : null;
      if (query !== "" && !(key !== null && titleMatches.has(key)) && !matches(thread.title, query))
        continue;
      sectionsFor(key)[section].push(thread);
    }
  }
  const groupFor = (task: EnvironmentTask | null): TaskGroup<T> => {
    const sections = byTask.get(task?.key ?? null) ?? emptySections<T>();
    const threadCount = TASK_SECTIONS.reduce(
      (count, section) => count + sections[section].length,
      0,
    );
    return { task, sections, threadCount };
  };
  const keep = (group: TaskGroup<T>) =>
    query === "" ||
    group.threadCount > 0 ||
    (group.task !== null && titleMatches.has(group.task.key));
  const groups = input.tasks.map(groupFor).filter(keep);
  return {
    noTask: groupFor(null),
    inProgress: groups.filter((group) => group.task!.status === "in_progress"),
    done: groups.filter((group) => group.task!.status === "done"),
  };
}

/** The project a new thread in the task starts in: that of its most recently updated thread. */
export function taskDefaultProject<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "projectId" | "updatedAt">,
>(threads: readonly T[]): Pick<T, "environmentId" | "projectId"> | null {
  let latest: T | null = null;
  for (const thread of threads) {
    if (latest === null || thread.updatedAt > latest.updatedAt) latest = thread;
  }
  return latest === null
    ? null
    : { environmentId: latest.environmentId, projectId: latest.projectId };
}
