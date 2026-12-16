import { EnvironmentId, TaskId } from "@t3tools/contracts";
import { createFileRoute } from "@tanstack/react-router";

import { TaskPage } from "../components/tasks/TaskPage";

function TaskRouteView() {
  const { environmentId, taskId } = Route.useParams();
  return (
    <TaskPage environmentId={EnvironmentId.make(environmentId)} taskId={TaskId.make(taskId)} />
  );
}

export const Route = createFileRoute("/_chat/tasks/$environmentId/$taskId")({
  component: TaskRouteView,
});
