import * as Schema from "effect/Schema";

import { IsoDateTime, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

// Tasks group threads by the work they serve rather than by project folder. A task belongs to one
// environment; a thread belongs to at most one task, and its subagent children follow it.

export const TaskId = TrimmedNonEmptyString.pipe(Schema.brand("TaskId"));
export type TaskId = typeof TaskId.Type;

export const TASK_COLORS = ["red", "orange", "yellow", "green", "blue", "purple"] as const;
export const TaskColor = Schema.Literals(TASK_COLORS);
export type TaskColor = typeof TaskColor.Type;

export const TaskStatus = Schema.Literals(["in_progress", "done"]);
export type TaskStatus = typeof TaskStatus.Type;

export const TaskTitle = TrimmedNonEmptyString.check(Schema.isMaxLength(200));
export const TaskJiraUrl = TrimmedNonEmptyString.check(
  Schema.isMaxLength(2000),
  Schema.isPattern(/^https?:\/\/\S+$/),
);
export const TaskDescription = Schema.String.check(Schema.isMaxLength(50_000));

export const Task = Schema.Struct({
  id: TaskId,
  title: TrimmedNonEmptyString,
  jiraUrl: Schema.NullOr(Schema.String),
  description: Schema.String,
  status: TaskStatus,
  color: TaskColor,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Task = typeof Task.Type;

export const TaskThreadAssignment = Schema.Struct({
  threadId: ThreadId,
  taskId: TaskId,
});
export type TaskThreadAssignment = typeof TaskThreadAssignment.Type;

export const TaskListInput = Schema.Struct({});
export type TaskListInput = typeof TaskListInput.Type;

export const TaskListResult = Schema.Struct({
  tasks: Schema.Array(Task),
  assignments: Schema.Array(TaskThreadAssignment),
});
export type TaskListResult = typeof TaskListResult.Type;

export const TaskCreateInput = Schema.Struct({
  title: TaskTitle,
  color: Schema.optional(TaskColor),
  jiraUrl: Schema.optional(Schema.NullOr(TaskJiraUrl)),
  description: Schema.optional(TaskDescription),
});
export type TaskCreateInput = typeof TaskCreateInput.Type;

/** Absent fields stay unchanged; a null `jiraUrl` clears the link. */
export const TaskUpdateInput = Schema.Struct({
  id: TaskId,
  title: Schema.optional(TaskTitle),
  color: Schema.optional(TaskColor),
  status: Schema.optional(TaskStatus),
  jiraUrl: Schema.optional(Schema.NullOr(TaskJiraUrl)),
  description: Schema.optional(TaskDescription),
});
export type TaskUpdateInput = typeof TaskUpdateInput.Type;

/** A null `taskId` takes the thread out of its task. */
export const TaskAssignThreadInput = Schema.Struct({
  threadId: ThreadId,
  taskId: Schema.NullOr(TaskId),
});
export type TaskAssignThreadInput = typeof TaskAssignThreadInput.Type;

export const TaskAssignThreadResult = Schema.Struct({
  threadId: ThreadId,
  taskId: Schema.NullOr(TaskId),
});
export type TaskAssignThreadResult = typeof TaskAssignThreadResult.Type;

export class TaskError extends Schema.TaggedError<TaskError>()("TaskError", {
  message: Schema.String,
  taskId: Schema.optional(TaskId),
  cause: Schema.optional(Schema.Defect()),
}) {}

/** The ticket key in a Jira browse or selected-issue URL, such as `PROJ-123`. */
export function jiraIssueKeyFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const selected = parsed.searchParams.get("selectedIssue");
  const candidates = [selected ?? "", ...parsed.pathname.split("/").reverse()];
  for (const candidate of candidates) {
    const match = /^([A-Z][A-Z0-9_]+-\d+)$/.exec(candidate.trim());
    if (match) return match[1]!;
  }
  return null;
}
