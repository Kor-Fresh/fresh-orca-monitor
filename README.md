# Bot Monitor

English · [한국어](docs/README.ko.md) · [简体中文](docs/README.zh-CN.md)

See which bots are working, check their latest replies and follow handoffs without switching chats. Group cards by team and filter by status.

Open the Bot Monitor tab in Orca to see how many bots are in each state.

![Orca’s Bot Monitor tab showing status counts above the team org chart and activity log headings](docs/images/orca-workspace.png)

![Team activity and status with replies collapsed on every bot card](docs/images/overview.png)

**Example** — The team overview and assignment examples use sample data. A release coordinator bot asks one bot to check that input persists after saving and another to check that all buttons are visible on narrow screens. Both checks are in progress. Follow the arrows to see which card received each task.

![Two arrows from the release coordinator bot assign checks for input retention after saving and button visibility on narrow screens to separate bots. Both checks are in progress, with messages expanded on all three cards.](docs/images/workflow.png)

## Install and open

Use Orca Desktop 1.4.326 or later on Windows with the local Orca CLI. If needed, enable **Settings → Plugins → Turn on plugins**.

Open a specific release on [GitHub Releases](https://github.com/Kor-Fresh/fresh-orca-monitor/releases). Replace `v0.10.0` with its full tag. You can also use that release’s page URL in place of `Kor-Fresh/fresh-orca-monitor@v0.10.0`.

```sh
orca plugin install Kor-Fresh/fresh-orca-monitor@v0.10.0
```

On a new `trusted-worker` installation, `approval_required` is a normal prompt before Orca writes plugin files to the installation location. The worker runs with your user privileges. Review the publisher, version, permissions and source code. Only if you trust the release, rerun the exact command the CLI just displayed with `--approve`. Never share fingerprints or approval values, or hard-code an approval value.

Find **Bot Monitor** in the output below. Check that its `status` is `running` or `idle` and copy its `pluginKey`.

```sh
orca plugin list --json
```

With a desktop workspace open, replace `PLUGIN_KEY` with that value to open the right sidebar.

```sh
orca plugin open PLUGIN_KEY
```

## Update checks

When automatic checks are enabled, the plugin uses the public GitHub API to check the latest stable release, tag, commit and manifest of `Kor-Fresh/fresh-orca-monitor`. It never installs updates automatically.

Review the release and its permissions. If you choose to update, copy and run the panel’s `orca plugin install` command, which pins the commit with `--ref`. Your decision is separate from Orca’s permission check. The CLI may retain approval for the same source with no additional permissions.

## Privacy and detection limits

- **Access.** `agent:read` and `workspace:read` cover the current workspace and its agents. The local CLI also reads bots, agents, chat previews and up to 300 full inbox records across the local host.
- **Visibility.** Cards show up to three distinct reply previews. Collapsing a card hides its messages but reads continue. Masking can miss sensitive text. Check the panel before sharing your screen.
- **Storage.** The plugin saves teams, card order and leader selection locally. Each workspace remembers the selected bot, open bot details, search text, filters, expanded sections and scroll positions. Optional assignment records contain metadata only. Message bodies and manual mapping drafts are excluded.
- **Detection.** A first request to a Run may stay unlinked until a matching reply or send receipt identifies the recipient. Ambiguous sessions and short or delayed tasks can leave activity unconfirmed.
