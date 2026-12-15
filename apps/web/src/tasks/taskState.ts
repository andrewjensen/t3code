import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ScopedThreadRef,
  type TaskId,
  type TaskUpdateInput,
  type ThreadId,
} from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { getMessages, type Msg } from "gt-react";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { readThreadShells } from "../state/entities";
import { environmentSummaries } from "../state/presentation";
import { serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { toastManager } from "../components/ui/toast";
import { buildTasksState, resolveThreadTaskKey, type TasksState } from "./taskModel";

export interface TaskRef {
  readonly environmentId: EnvironmentId;
  readonly taskId: TaskId;
}

const tasksStateAtom = Atom.make((get) =>
  buildTasksState(
    get(environmentSummaries.connectedEnvironmentIdsAtom).map(
      (environmentId) =>
        [
          environmentId,
          AsyncResult.getOrElse(
            get(serverEnvironment.tasksLive({ environmentId, input: {} })),
            () => null,
          ),
        ] as const,
    ),
  ),
).pipe(Atom.withLabel("web-tasks-state"));

export function useTasksState(): TasksState {
  return useAtomValue(tasksStateAtom);
}

/**
 * The task a new thread in `projectRef` joins: the one asked for, otherwise the task of the thread
 * it was started from. Tasks live on one environment, so another environment's task is dropped.
 */
export function resolveNewThreadTaskId(
  projectRef: { readonly environmentId: EnvironmentId },
  requested: TaskRef | null | undefined,
  sourceThreadRef: ScopedThreadRef | null,
): TaskId | null {
  if (requested !== undefined) {
    return requested?.environmentId === projectRef.environmentId ? requested.taskId : null;
  }
  if (sourceThreadRef === null) return null;
  const key = readThreadTaskKey(sourceThreadRef);
  const task = key === null ? undefined : appAtomRegistry.get(tasksStateAtom).taskByKey.get(key);
  return task?.environmentId === projectRef.environmentId ? task.id : null;
}

/** The thread's effective task, read outside render. */
function readThreadTaskKey(ref: ScopedThreadRef): string | null {
  const state = appAtomRegistry.get(tasksStateAtom);
  const shells = readThreadShells();
  const find = (environmentId: EnvironmentId, threadId: string) =>
    shells.find((shell) => shell.environmentId === environmentId && shell.id === threadId);
  const thread = find(ref.environmentId, ref.threadId);
  if (thread === undefined) {
    return state.taskKeyByThreadKey.get(`${ref.environmentId}:${ref.threadId}`) ?? null;
  }
  return resolveThreadTaskKey(thread, state, find);
}

async function reportTaskFailure(title: string | Msg, error: unknown) {
  const m = await getMessages();
  toastManager.add({
    type: "error",
    title: m(title),
    description: thrownErrorMessage(error, m) ?? String(error),
  });
}

export async function createTask(
  environmentId: EnvironmentId,
  title: string,
  failureTitle: string | Msg,
) {
  if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return null;
  const result = await runAtomCommand(appAtomRegistry, serverEnvironment.createTask, {
    environmentId,
    input: { title },
  });
  if (result._tag === "Success") return result.value;
  if (!isAtomCommandInterrupted(result)) {
    void reportTaskFailure(failureTitle, squashAtomCommandFailure(result));
  }
  return null;
}

export async function updateTask(
  environmentId: EnvironmentId,
  input: TaskUpdateInput,
  failureTitle: string | Msg,
) {
  if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
  const result = await runAtomCommand(appAtomRegistry, serverEnvironment.updateTask, {
    environmentId,
    input,
  });
  if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
    void reportTaskFailure(failureTitle, squashAtomCommandFailure(result));
  }
}

/** Puts the thread in the task, or in no task. Skips the write when nothing would change. */
export async function assignThreadToTask(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  taskId: TaskId | null,
  failureTitle: string | Msg,
) {
  const current = appAtomRegistry
    .get(tasksStateAtom)
    .taskKeyByThreadKey.get(`${environmentId}:${threadId}`);
  const next = taskId === null ? undefined : `${environmentId}:${taskId}`;
  if (current === next) return;
  if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
  const result = await runAtomCommand(appAtomRegistry, serverEnvironment.assignThreadToTask, {
    environmentId,
    input: { threadId, taskId },
  });
  if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
    void reportTaskFailure(failureTitle, squashAtomCommandFailure(result));
  }
}
