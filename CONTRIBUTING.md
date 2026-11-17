# Contributing

Thanks for helping improve this template.

This project is released as-is. We read issues and pull requests when we can, but we can't promise a reply, a review, or a merge.

## Before you open a pull request

- Keep the project dependency-free: no frameworks, build steps, or npm packages.
- Keep event-specific values in `event.config.js`, not in `index.html`.
- Pass every untrusted value through `esc()` before it reaches the page, and every URL through `httpUrl()` or `imgUrl()`.
- Add or update tests for any logic you change, then run `node --test`.
- Don't commit real attendee data, tokens, or images you don't have the rights to use.

To report a security problem, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
