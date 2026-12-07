# Contributing

## From branch to review

1. Start from an up-to-date `main` and create a short-lived branch for one change.

   ```sh
   git switch main
   git pull --ff-only
   git switch -c feature/project-brief
   ```

2. Stage the files that belong together and review them with `git diff --staged`. The [one-time setup](README.md#getting-started) enables a pre-commit hook that rejects new whitespace errors and conflict markers in staged changes. Run `git diff --staged --check` for an early check.
3. Commit one logical change at a time. Use a type and an imperative summary, such as `docs: describe the project idea` or `fix: handle empty input`.
4. Push your branch with `git push -u origin HEAD` and open a pull request against `main`. Explain the reason for the change and how you verified it. Ask a teammate to review it and resolve any failed checks before merging.

## Coding conventions

- Follow the shared EditorConfig settings. Choose names that describe what the code does, and use comments to explain decisions that a reader could otherwise miss.
- Keep a change focused enough that a reviewer can trace its behavior. Put unrelated formatting and refactoring in a separate change.
- For behavior changes, cover the expected result and relevant failure cases. For a bug fix, add a test that reproduces the bug.
- Keep local credentials in ignored environment files. Use placeholder values in a tracked `.env.example` when contributors need a configuration template.
- When introducing the first application code, document its install, run, format, and test commands in the README and add the relevant checks to CI.
