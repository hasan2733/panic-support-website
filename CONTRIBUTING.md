# Contributing to Panic Support Website

Thank you for your interest in contributing to this project! Every thoughtful improvement helps make this panic support companion clearer, calmer, and more reliable.

We expect everyone who participates to follow our [Code of Conduct](CODE_OF_CONDUCT.md). Please take a moment to read it.

## Local Development

1. Fork this repository and clone your fork locally.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Configure your Firebase environment variables if you are testing authentication and Firestore persistence locally.
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Before opening a pull request, verify the tests and the production build pass:
   ```bash
   npm test
   npm run build
   ```

   Automated checks run on every pull request and push to `main` — the
   `Typecheck and build` CI workflow installs dependencies, typechecks
   with `tsc -b`, runs the Vitest suite with `npm test`, then builds with
   Vite. CI must pass before your pull
   request can be merged; this is a maintainer policy, not yet a
   branch-protection required check. Pull requests opened before CI was
   added get the check on their next push, so please update your branch
   if no CI run appears.

## How to Submit a Pull Request

1. Create a focused branch from `main` (e.g., `fix/episode-validation` or `docs/contributing-guide`).
2. Keep changes small and focused on one issue or improvement at a time.
3. Run `npm test` and `npm run build` (and any relevant checks) to make sure the tests pass and TypeScript and Vite build cleanly.
4. Open a Pull Request against `main` with a clear summary of what changed and why, and reference the related issue (e.g., `Closes #1`).

## GitHub Actions Pinning

Actions in `.github/workflows/` are pinned to full commit SHAs, each with a version comment (for example `# v4.4.0`). To update one, look up the commit of the new release tag (`gh api repos/<owner>/<action>/git/ref/tags/<tag>`, resolving annotated tags to their commit), replace the SHA, and update the comment. Dependabot can also keep pinned SHAs up to date once it is enabled for the `github-actions` ecosystem.

## Reporting Bugs and Suggesting Features

Not sure how to fix something yourself? Opening an issue is just as useful as opening a pull request. Please use the [Issues](https://github.com/hasan2733/panic-support-website/issues) tab for both:

- **Bug reports** — describe what happened, what you expected instead, and the browser and device you were using. A screenshot helps if the problem is visual.
- **Feature suggestions** — describe the problem you would like the app to help with and roughly how you imagine it working.

If an issue already covers your topic, add a comment there instead of opening a duplicate. Small issues labeled `good first issue` are a good place to start if you would like to contribute code.

## Important Note

This application provides self-help grounding tools and CBT-inspired tracking logs, **not medical advice or emergency care**. Please keep UI copy calm, non-judgmental, and supportive, and avoid adding diagnostic claims or clinical recommendations.
