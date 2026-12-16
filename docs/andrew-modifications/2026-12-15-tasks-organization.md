# Tasks organization

Organize threads around tasks I perform rather than project folders.

## Data model (server-side, one server per task)

- **Task** fields:
  - `id`
  - `title`, required
  - `jiraUrl`, an optional URL. The UI pulls the ticket key out of it, like `PROJ-123`, when it can.
  - `description`, plain text, displayed as Markdown
  - `status`, either `in_progress` or `done`
  - `color`, one of `red | orange | yellow | green | blue | purple`
  - `createdAt` and `updatedAt`
- **Colors** are stored by name and drawn with these hex codes: red `#EF4444`, orange `#F97316`, yellow `#EAB308`, green `#22C55E`, blue `#3B82F6`, purple `#A855F7`. A new task takes the color after the most recently created task's color, in that order.
- **Threads** belong to at most one task. Projects don't change: a project can have threads in many tasks, and a task can hold threads from many projects.
- **Child threads** (subagents and side chats) follow their parent's task dynamically: a thread's task is its own assignment, otherwise its parent's task. Moving a parent moves its children. Forks are independent threads and don't follow their source.
- **No deleting tasks** for now. Status changes are manual only and never stop, archive, or move threads.

### Storage

- Tasks and thread assignments live in a standalone server service (`TaskService` in `apps/server/src/tasks.ts`), not in the orchestration event log or on the thread record. This keeps the fork away from the upstream orchestrator and projection code, so merges from upstream stay easy.
- Clients get everything through one `tasks.subscribe` stream that re-emits the full list of tasks and assignments on every change. The list is small, so this is simpler than incremental events.
- The tables (`user_tasks`, `user_task_threads`) are created with `CREATE TABLE IF NOT EXISTS` when the service starts, not through a numbered migration. The migration runner rejects a database whose recorded migration names differ from the build, so any fork migration id would eventually clash with upstream.

## Sidebar

- **Mode setting**: `sidebarOrganization: "tasks" | "projects"`, defaulting to `"tasks"`. It's set only in Settings → Threads. Projects mode stays exactly as it is now.
- **Order in Tasks mode**:
  1. A "No task" group at the top, hidden when it has no threads.
  2. In-progress tasks, newest first.
  3. A "Show done (N)" toggle. When open, done tasks appear below, newest first, collapsed by default.
- **Task header**: a colored left border, the title, a status icon, and an activity dot when any of its threads is running or needs input. The dot is static rather than pulsing, because the repo forbids continuously repainting animations. A chevron collapses or expands the group, and each device remembers its own collapsed groups. Clicking the title opens the task page. A "+" button starts a new thread in the task.
- **Inside a task**: threads go in the order pinned, active, working, snoozed, settled, with a thin divider between non-empty sections and no headers. Snoozed threads collapse into a "Snoozed (N)" line, closed by default. Pinning only lifts a thread within its own task. Within a section, threads follow your existing sort setting. Archived threads are hidden. An empty task shows "No threads yet."
- **Thread rows**: always one line, using the folder-tree row style, with a fixed layout that ignores the row layout setting. From left to right: status and pin indicator, title cut off with "…", muted project name, pull request badge, and the time, which turns into the hover controls. Everything else moves to the hover card. Subagent children appear as single-line rows indented under their parent and collapse the same way as today.
- **Thread groups** (the opt-in label feature) are ignored in Tasks mode; their threads render as plain rows.
- **Search** matches task titles and thread titles. A task whose title matches shows all its threads. Otherwise, a task shows only the threads that match.
- **Project actions**: the add-project button stays. Project settings remain available through Settings → Projects and Projects mode.

## Creating and assigning threads and tasks

- **New task**: a sidebar button and a command palette entry. Only the title is required. After creation, the new task's page opens.
- **New thread in a task**: started from the "+" on the task header or task page, or by "new thread" while viewing a thread in that task. The project defaults to the task's most recently updated thread, or to your current default if the task is empty.
- **Moving a thread**: a top-level "Move to task" submenu in the thread's right-click menu lists in-progress tasks plus "No task". No drag and drop yet.

## Task page

- Lives at the route `/tasks/$environmentId/$taskId`.
- Everything is edited inline: title, status toggle, color picker, Jira URL (shown with its key), and description (a plain text area, displayed as Markdown).
- The thread list uses the same order as the sidebar, plus a collapsed "Archived (N)" section. It uses its own simple single-line row, which also shows the branch, rather than the sidebar's row component.

## Scope and delivery

- Web and desktop only. The data definitions live in the shared contracts package so mobile can be added later.
- Not included in this first version: MCP tools for agents, deleting tasks, drag and drop, mobile, and Jira issue lookup.
- New user-facing text is in the web translation files, following the repo's i18n process.
- Built on the `tasks-sidebar` branch, for a draft pull request against `andrewjensen/t3code` `main`.

## Known limitations

- Older settled threads load in pages, so a task may not list its oldest settled threads until those pages load.
- Mobile shows no tasks yet.

## Small defaults chosen without asking

- The status icons are an open circle for in progress and a check mark for done.
- The "No task" group has no color border and can't be renamed.
