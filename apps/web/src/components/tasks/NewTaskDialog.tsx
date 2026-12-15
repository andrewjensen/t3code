import { useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ListChecksIcon } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";

import { usePrimaryEnvironmentId, useConnectedEnvironmentIds } from "../../state/environments";
import { createTask } from "../../tasks/taskState";
import { randomUUID } from "../../lib/utils";
import { DialogWindow } from "../DialogWindow";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";

const useRequest = create<{ key: string | null }>(() => ({ key: null }));

export function openNewTaskDialog() {
  useRequest.setState({ key: randomUUID() });
}

export function NewTaskDialogHost() {
  const key = useRequest((s) => s.key);
  if (key === null) return null;
  const close = () => {
    if (useRequest.getState().key === key) useRequest.setState({ key: null });
  };
  return (
    <DialogWindow key={key} onWindowClosed={close}>
      <NewTaskDialog close={close} />
    </DialogWindow>
  );
}

function NewTaskDialog({ close }: { close: () => void }) {
  const gt = useGT();
  const router = useRouter();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const environmentId =
    primaryEnvironmentId !== null && connectedEnvironmentIds.includes(primaryEnvironmentId)
      ? primaryEnvironmentId
      : (connectedEnvironmentIds[0] ?? null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const failureTitle = gt`Could not create the task`;

  const submit = async () => {
    if (busy || environmentId === null || title.trim() === "") return;
    setBusy(true);
    const task = await createTask(environmentId, title.trim(), failureTitle);
    setBusy(false);
    if (task === null) return;
    close();
    void router.navigate({
      to: "/tasks/$environmentId/$taskId",
      params: { environmentId, taskId: task.id },
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <span className="flex items-center gap-2">
                <ListChecksIcon className="size-4" />
                <T>New task</T>
              </span>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <Input
              aria-label={gt`Task title`}
              dir="auto"
              autoFocus
              placeholder={gt`Task title`}
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={busy || environmentId === null || title.trim() === ""}>
              <T>Create task</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
