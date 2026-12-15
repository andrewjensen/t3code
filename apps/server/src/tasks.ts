import {
  TASK_COLORS,
  Task,
  type TaskAssignThreadInput,
  type TaskAssignThreadResult,
  type TaskCreateInput,
  TaskError,
  TaskId,
  type TaskListResult,
  TaskThreadAssignment,
  type TaskUpdateInput,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

export class TaskService extends Context.Service<
  TaskService,
  {
    readonly list: () => Effect.Effect<TaskListResult, TaskError>;
    readonly subscribeList: () => Stream.Stream<TaskListResult, TaskError>;
    readonly create: (input: TaskCreateInput) => Effect.Effect<Task, TaskError>;
    readonly update: (input: TaskUpdateInput) => Effect.Effect<Task, TaskError>;
    readonly assignThread: (
      input: TaskAssignThreadInput,
    ) => Effect.Effect<TaskAssignThreadResult, TaskError>;
  }
>()("t3/tasks/TaskService") {}

const decodeTasks = Schema.decodeUnknownEffect(Schema.Array(Task));
const decodeAssignments = Schema.decodeUnknownEffect(Schema.Array(TaskThreadAssignment));

const isTaskError = Schema.is(TaskError);

const fail = (message: string, extra?: { taskId?: TaskId; cause?: unknown }) =>
  new TaskError({ message, ...extra });

const TASK_COLUMNS = `task_id AS "id", title, jira_url AS "jiraUrl", description, status, color,
  created_at AS "createdAt", updated_at AS "updatedAt"`;

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  // Fork-only tables live outside the numbered migrations: the runner rejects a database whose
  // recorded migration names differ from the build, so any fork id would clash with upstream.
  yield* sql`
    CREATE TABLE IF NOT EXISTS user_tasks (
      task_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      jira_url TEXT,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS user_task_threads (
      thread_id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL
    )
  `;
  // Every change re-emits the whole list, so slow subscribers need only the newest signal.
  const changes = yield* PubSub.sliding<void>(1);
  const notifyChanged = PubSub.publish(changes, undefined).pipe(Effect.asVoid);

  const readTask = (id: TaskId) =>
    sql`SELECT ${sql.literal(TASK_COLUMNS)} FROM user_tasks WHERE task_id = ${id}`.pipe(
      Effect.flatMap(decodeTasks),
      Effect.map((tasks) => tasks[0]),
    );

  const list = Effect.fn("TaskService.list")(function* () {
    const read = Effect.gen(function* () {
      const tasks = yield* sql`
        SELECT ${sql.literal(TASK_COLUMNS)} FROM user_tasks ORDER BY created_at DESC
      `.pipe(Effect.flatMap(decodeTasks));
      const assignments = yield* sql`
        SELECT thread_id AS "threadId", task_id AS "taskId" FROM user_task_threads
      `.pipe(Effect.flatMap(decodeAssignments));
      return { tasks, assignments };
    });
    return yield* read.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError((cause) => fail("Could not read tasks.", { cause })),
    );
  });

  const subscribeList: TaskService["Service"]["subscribeList"] = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before reading so a change between the two is not lost.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(list()),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list())),
        );
      }),
    );

  const commit = <A, E, R>(write: Effect.Effect<A, E, R>, message: string, taskId?: TaskId) =>
    // Uninterruptible so a cancelled request cannot commit without telling subscribers.
    sql.withTransaction(write).pipe(
      Effect.mapError((cause) =>
        isTaskError(cause) ? cause : fail(message, { cause, ...(taskId ? { taskId } : {}) }),
      ),
      Effect.tap(() => notifyChanged),
      Effect.uninterruptible,
    );

  const create: TaskService["Service"]["create"] = Effect.fn("TaskService.create")(
    function* (input) {
      const now = DateTime.formatIso(yield* DateTime.now);
      const id = TaskId.make(`task:${yield* random.uuidV4()}`);
      const write = Effect.gen(function* () {
        let color = input.color;
        if (color === undefined) {
          const latest = yield* sql<{ color: string }>`
            SELECT color FROM user_tasks ORDER BY created_at DESC LIMIT 1
          `;
          const index = TASK_COLORS.indexOf(latest[0]?.color as (typeof TASK_COLORS)[number]);
          color = TASK_COLORS[(index + 1) % TASK_COLORS.length]!;
        }
        yield* sql`
          INSERT INTO user_tasks (task_id, title, jira_url, description, status, color, created_at, updated_at)
          VALUES (${id}, ${input.title}, ${input.jiraUrl ?? null}, ${input.description ?? ""},
            'in_progress', ${color}, ${now}, ${now})
        `;
        return yield* readTask(id);
      });
      const task = yield* commit(write, "Could not create the task.");
      if (task === undefined) return yield* fail("The new task disappeared.", { taskId: id });
      return task;
    },
  );

  const update: TaskService["Service"]["update"] = Effect.fn("TaskService.update")(
    function* (input) {
      const now = DateTime.formatIso(yield* DateTime.now);
      const write = Effect.gen(function* () {
        const existing = yield* readTask(input.id);
        if (existing === undefined) {
          return yield* fail(`No task has id ${input.id}.`, { taskId: input.id });
        }
        const next = {
          title: input.title ?? existing.title,
          color: input.color ?? existing.color,
          status: input.status ?? existing.status,
          jiraUrl: input.jiraUrl === undefined ? existing.jiraUrl : input.jiraUrl,
          description: input.description ?? existing.description,
        };
        yield* sql`
          UPDATE user_tasks
          SET title = ${next.title}, color = ${next.color}, status = ${next.status},
            jira_url = ${next.jiraUrl}, description = ${next.description}, updated_at = ${now}
          WHERE task_id = ${input.id}
        `;
        return { ...existing, ...next, updatedAt: now };
      });
      return yield* commit(write, "Could not save the task.", input.id);
    },
  );

  const assignThread: TaskService["Service"]["assignThread"] = Effect.fn(
    "TaskService.assignThread",
  )(function* ({ threadId, taskId }) {
    const write = Effect.gen(function* () {
      if (taskId === null) {
        yield* sql`DELETE FROM user_task_threads WHERE thread_id = ${threadId}`;
        return { threadId, taskId };
      }
      if ((yield* readTask(taskId)) === undefined) {
        return yield* fail(`No task has id ${taskId}.`, { taskId });
      }
      yield* sql`
        INSERT INTO user_task_threads (thread_id, task_id) VALUES (${threadId}, ${taskId})
        ON CONFLICT (thread_id) DO UPDATE SET task_id = excluded.task_id
      `;
      return { threadId, taskId };
    });
    return yield* commit(write, "Could not move the thread.", taskId ?? undefined);
  });

  return TaskService.of({ list, subscribeList, create, update, assignThread });
});

export const layer = Layer.effect(TaskService, make);
