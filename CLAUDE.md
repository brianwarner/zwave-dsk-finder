
# Working in this repository

- Keep the code as simple as you can.
- Produce documentation, but ensure it always is in US english, and is simple, tightly worded, does not use em-dash or en-dash, and is straightforward. No marketing speak or superlatives, and focus on "how to configure and use" as opposed to "why a decision was made".
- You may not ever create any script that modifies absolute paths outside of this workspace.
- You may not perform git operations other than looking at the git log to determine the historical state of a file. Specifically, you may never `git add`,
`git commit`, `git rm`, `git mv`, `git reset`, `git push`, `git pull`, or
`git rebase`. You may not remove the `workspace.code-workspace` file.
- When you need a container engine, you should use podman.
- You should not create CI using GitHub actions unless explicitly requested. CI actions that perform linting are fine.
- All builds must pass before a task is complete, and test coverage must be above 85%.
- Create a Makefile for common dev commands.

## Project

CLI that recovers the S2 DSK and PIN of a Z-Wave device using a Z-Wave stick. TypeScript (ES modules), Node.js 22 or later, built on `zwave-js`.

## Commands

| Command | Action |
| --- | --- |
| `make install` | Install dependencies |
| `make build` | Compile to `dist/` |
| `make run ARGS="--timeout 120"` | Build and find the PIN |
| `make exclude` | Build and only exclude a device |
| `make test` | Run tests with coverage |
| `make lint` | Run Biome lint |
| `make clean` | Remove `dist/` and `coverage/` |

Run one test file with `npx vitest run test/operations.test.ts`.

A task is complete when `make build`, `make test`, and `make lint` pass.

## Layout

- `src/index.ts`: entry point. Only calls `main()` and is excluded from coverage.
- `src/cli.ts`: arguments, port prompt, driver setup, and the exclude, include, exclude sequence.
- `src/operations.ts`: `exclude()` and `include()`, with timeout, cancel, and listener cleanup.
- `test/`: Vitest tests. They fake the driver and controller, so no stick is needed.
- `cache/data/`: driver cache written at run time. Ignored by git.

## Behavior to preserve

- Inclusion grants only S2 Unauthenticated, so the device sends its full DSK.
- The security key is random for each run.
- The DSK and PIN are printed last, even if the final exclusion fails.
- A device from another network raises no `node removed` event. Exclusion is complete when the controller leaves exclusion mode.
- On timeout or cancel, the controller leaves inclusion or exclusion mode before the port closes.

Update `README.md` when options, messages, or usage change.
