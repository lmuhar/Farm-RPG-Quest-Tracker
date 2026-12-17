# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --comments`, filtering comments by `jq` and also fetching labels.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone. The repo is `lmuhar/farm-rpg-quest-tracker`.

### In Claude Code cloud sessions

Cloud sessions refuse `gh issue` and `gh pr` (they use GraphQL); only `gh api` (REST) works there. Use the REST equivalents:

- **Create**: `gh api repos/lmuhar/farm-rpg-quest-tracker/issues -f title="..." -f body="..."` (add `-f "labels[]=needs-triage"` for labels)
- **Read**: `gh api repos/lmuhar/farm-rpg-quest-tracker/issues/<n>` and `.../issues/<n>/comments`
- **List**: `gh api "repos/lmuhar/farm-rpg-quest-tracker/issues?state=open&labels=<label>&per_page=100"` (results include PRs; drop entries that have a `pull_request` key)
- **Comment**: `gh api repos/lmuhar/farm-rpg-quest-tracker/issues/<n>/comments -f body="..."`
- **Labels**: `gh api repos/lmuhar/farm-rpg-quest-tracker/issues/<n>/labels -f "labels[]=..."` to add, `gh api -X DELETE repos/lmuhar/farm-rpg-quest-tracker/issues/<n>/labels/<label>` to remove
- **Close**: `gh api -X PATCH repos/lmuhar/farm-rpg-quest-tracker/issues/<n> -f state=closed`

This applies everywhere below too, including the wayfinding operations: swap each `gh issue` / `gh pr` command for its `gh api` REST form.

## Project board

Issues also live on the GitHub Project [Farm RPG Quest Tracker](https://github.com/users/lmuhar/projects/2) (user project #2, linked to this repo), a board whose columns are its **Status** field. Closed issues stay on the board, so it shows an issue's whole lifecycle, not just the open ones.

| Status          | Matches label     | How it gets there                                                   |
| --------------- | ----------------- | ------------------------------------------------------------------- |
| Needs triage    | `needs-triage`    | Automatic: new open issues in this repo land here (PRs aren't added) |
| Needs info      | `needs-info`      | By hand                                                             |
| Ready for agent | `ready-for-agent` | By hand                                                             |
| Ready for human | `ready-for-human` | By hand                                                             |
| In progress     | none              | Automatic: a PR is linked to the issue                              |
| Done            | none              | Automatic: the issue is closed or its PR merges                     |
| Won't fix       | `wontfix`         | By hand, after closing (closing moves the card to Done first)       |

The project's built-in workflows do the automatic moves. Reopened issues go back to Needs triage, and moving a card to Done closes its issue. Auto-archive is off, so nothing drops off the board.

The labels are the source of truth for the skills; the board is a view for humans and no skill reads it. If the two disagree, the label wins and the card should be moved to match.

Moving a card needs a token with the `project` scope. Cloud sessions can't reach user projects (their GitHub access is limited to repo endpoints), so there, change the label and say which column the card should move to. Locally, run `gh auth refresh -s project` once, then get the field and option ids with `gh project field-list 2 --owner lmuhar --format json`, the item id with `gh project item-list 2 --owner lmuhar --format json`, and set the Status with `gh project item-edit --project-id <id> --id <item-id> --field-id <status-field-id> --single-select-option-id <option-id>`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number> --comments` and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh pr list --state open --json number,title,body,labels,author,authorAssociation,comments` then keep only `authorAssociation` of `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, or `NONE` (drop `OWNER`/`MEMBER`/`COLLABORATOR`).
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (`gh api` on the sub-issues endpoint). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). GitHub reports `issue_dependencies_summary.blocked_by` (open blockers only, the live gate). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Frontier query**: list the map's open children (`gh issue list --state open`, scoped to the map's sub-issues / task list), drop any with an open blocker (`issue_dependencies_summary.blocked_by > 0`, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.
