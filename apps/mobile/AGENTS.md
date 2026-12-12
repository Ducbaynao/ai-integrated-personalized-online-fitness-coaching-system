# Expo HAS CHANGED

## GymStar Metro QA

- Use this worktree's `apps/mobile` as the tool working directory. Read the [Metro handoff](../../docs/07-development/metro-qa.md). Check the requested branch, local API URLs, LAN address and port. Set public endpoints in ignored `.env.local` per worktree. Never copy secrets or guess the API from a previous session.
- Run `npm run metro:status` as a standalone command. Reuse only a matching project with the intended bundle. On timeout retry status and verify the listener. Never start on an occupied or unverified port.
- If free, run `npm run metro:start` directly in a long-lived foreground terminal. Retain the session. Verify status independently from another command. Do not combine this with PowerShell environment assignments, directory changes, process management or redirection.
- When a stop is requested, use `npm run metro:stop` separately for a managed session, then verify status. For a manual session use Ctrl+C in its verified terminal. Never stop other worktrees. CI mode disables automatic reload. Restart the intended session after source or environment changes.
- Respect execution review decisions. Report the exact failure and current runtime state if blocked. Do not change Windows or Codex security settings.

Read the exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing any code.

For UI or visual QA, follow [project UI skill](../../.agent/skills/digital-fitness-ui/SKILL.md) → [canonical GymStar reference](../../docs/06-ui-ux/references/gymstar-prototype-reference.md) before selecting a visual source. HTML coverage is partial; business authority and the Expo requirement above remain unchanged.
