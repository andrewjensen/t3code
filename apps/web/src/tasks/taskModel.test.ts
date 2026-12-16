import { EnvironmentId, TaskId, ThreadId, jiraIssueKeyFromUrl } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildTasksState,
  groupThreadsByTask,
  resolveThreadTaskKey,
  taskKey,
  type TaskSections,
} from "./taskModel";

const environmentId = EnvironmentId.make("env-1");

function task(id: string, title: string, status: "in_progress" | "done", createdAt: string) {
  return {
    id: TaskId.make(id),
    title,
    jiraUrl: null,
    description: "",
    status,
    color: "blue" as const,
    createdAt,
    updatedAt: createdAt,
  };
}

function thread(
  id: string,
  lineage: { parent?: string; relationship?: "fork" | "subagent"; sideChat?: boolean } = {},
) {
  return {
    id: ThreadId.make(id),
    environmentId,
    delegatedFrom: null,
    lineage: {
      parentThreadId: lineage.parent === undefined ? null : ThreadId.make(lineage.parent),
      relationshipToParent: lineage.relationship ?? null,
      rootThreadId: ThreadId.make(lineage.parent ?? id),
      ...(lineage.sideChat ? { sideChat: true } : {}),
    },
  };
}

const state = buildTasksState([
  [
    environmentId,
    {
      tasks: [
        task("task:old", "Billing export", "in_progress", "2026-12-01T00:00:00.000Z"),
        task("task:new", "Login bug", "in_progress", "2026-12-10T00:00:00.000Z"),
        task("task:done", "Shipped thing", "done", "2026-12-05T00:00:00.000Z"),
      ],
      assignments: [
        { threadId: ThreadId.make("parent"), taskId: TaskId.make("task:new") },
        { threadId: ThreadId.make("forked"), taskId: TaskId.make("task:old") },
      ],
    },
  ],
]);
const newKey = taskKey(environmentId, TaskId.make("task:new"));
const oldKey = taskKey(environmentId, TaskId.make("task:old"));
const doneKey = taskKey(environmentId, TaskId.make("task:done"));

describe("resolveThreadTaskKey", () => {
  const threads = new Map(
    [
      thread("parent"),
      thread("subagent", { parent: "parent", relationship: "subagent" }),
      thread("grandchild", { parent: "subagent", relationship: "subagent" }),
      thread("side", { parent: "parent", sideChat: true }),
      thread("fork-unassigned", { parent: "parent", relationship: "fork" }),
      thread("forked", { parent: "parent", relationship: "fork" }),
    ].map((entry) => [entry.id as string, entry]),
  );
  const resolve = (id: string) =>
    resolveThreadTaskKey(threads.get(id)!, state, (_env, threadId) => threads.get(threadId));

  it("follows subagents and side chats up to their parent's task", () => {
    expect(resolve("subagent")).toBe(newKey);
    expect(resolve("grandchild")).toBe(newKey);
    expect(resolve("side")).toBe(newKey);
  });

  it("keeps a fork out of its parent's task unless assigned", () => {
    expect(resolve("fork-unassigned")).toBeNull();
    expect(resolve("forked")).toBe(oldKey);
  });
});

describe("groupThreadsByTask", () => {
  const row = (title: string, key: string | null) => ({ title, key });
  type Row = ReturnType<typeof row>;
  const sections: TaskSections<Row> = {
    pinned: [row("Pinned login", newKey)],
    active: [row("Unsorted idea", null), row("Fix session refresh", newKey)],
    working: [],
    snoozed: [row("Old export", oldKey)],
    settled: [row("Release notes", doneKey)],
  };
  const group = (query: string) =>
    groupThreadsByTask({ sections, tasks: state.tasks, taskKeyOf: (r) => r.key, query });

  it("orders in-progress tasks newest first and keeps done tasks apart", () => {
    const groups = group("");
    expect(groups.inProgress.map((g) => g.task?.title)).toEqual(["Login bug", "Billing export"]);
    expect(groups.done.map((g) => g.task?.title)).toEqual(["Shipped thing"]);
    expect(groups.noTask.sections.active.map((r) => r.title)).toEqual(["Unsorted idea"]);
    expect(groups.inProgress[0]!.sections.pinned.map((r) => r.title)).toEqual(["Pinned login"]);
  });

  it("keeps every thread of a task whose title matches, and only matching threads otherwise", () => {
    const byTitle = group("billing");
    expect(byTitle.inProgress.map((g) => g.task?.title)).toEqual(["Billing export"]);
    expect(byTitle.inProgress[0]!.threadCount).toBe(1);

    const byThread = group("session");
    expect(byThread.inProgress.map((g) => g.task?.title)).toEqual(["Login bug"]);
    expect(byThread.inProgress[0]!.sections.pinned).toEqual([]);
    expect(byThread.done).toEqual([]);
    expect(byThread.noTask.threadCount).toBe(0);
  });
});

describe("jiraIssueKeyFromUrl", () => {
  it("reads the issue key from browse and board links", () => {
    expect(jiraIssueKeyFromUrl("https://acme.atlassian.net/browse/DX-1234")).toBe("DX-1234");
    expect(
      jiraIssueKeyFromUrl(
        "https://acme.atlassian.net/jira/software/c/projects/DX/boards/9?selectedIssue=DX-77",
      ),
    ).toBe("DX-77");
    expect(jiraIssueKeyFromUrl("https://acme.atlassian.net/jira/your-work")).toBeNull();
    expect(jiraIssueKeyFromUrl("not a url")).toBeNull();
  });
});
