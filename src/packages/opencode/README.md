# @acontext/opencode

Acontext skill memory plugin for [OpenCode](https://opencode.ai/) — auto-capture conversations, distill reusable skills, and sync them for native loading.

## Quick Start

### 1. Install via `opencode.json`

Add the plugin to your project's `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["@acontext/opencode"]
}
```

### 2. Set environment variables

Get an API key from [dash.acontext.io](https://dash.acontext.io/) and export it:

```bash
export ACONTEXT_API_KEY="<your-api-key>"
export ACONTEXT_USER_IDENTIFIER="<your-identifier>"
```

Or run `acontext login` to configure `~/.acontext/credentials.json` automatically.

### 3. Start OpenCode

```bash
opencode
```

The plugin loads automatically. Conversations are captured, skills are distilled, and synced to `.opencode/skills/` for native loading.

## How It Works

```
Session 1: User talks to agent
  └→ Messages stored to Acontext session (via chat.message hook)
  └→ CORE extracts structured tasks
  └→ Learning Space distills skills as Markdown

Session 2: User returns
  └→ Skills synced to .opencode/skills/ (native loading)
  └→ OpenCode auto-loads skill files from its skill directory
  └→ New messages captured
  └→ Skills updated (auto-learn)
```

The plugin hooks into OpenCode's lifecycle:

- **On plugin load** — Syncs learned skills to `.opencode/skills/`
- **On `session.created`** — Creates an Acontext session for capture
- **On `chat.message`** — Stores each message incrementally
- **On `session.idle`** — Tracks turns and triggers auto-learn when threshold is reached
- **Custom tools** — 5 tools the agent can call mid-session

## Configuration

All settings are via environment variables:

| Env Var | Default | Description |
|---------|---------|-------------|
| `ACONTEXT_API_KEY` | — | **Required.** Acontext API key |
| `ACONTEXT_BASE_URL` | `https://api.acontext.app/api/v1` | API base URL |
| `ACONTEXT_USER_IDENTIFIER` | `"opencode"` | User identifier for session scoping |
| `ACONTEXT_LEARNING_SPACE_ID` | auto-created | Explicit Learning Space ID |
| `ACONTEXT_SKILLS_DIR` | `.opencode/skills` | Directory where skills are synced |
| `ACONTEXT_AUTO_CAPTURE` | `true` | Store messages after each agent turn |
| `ACONTEXT_AUTO_LEARN` | `true` | Trigger skill distillation after sessions |
| `ACONTEXT_MIN_TURNS_FOR_LEARN` | `4` | Minimum turns before triggering auto-learn |

For self-hosted Acontext, set `ACONTEXT_BASE_URL` to your local API endpoint (e.g. `http://localhost:8029/api/v1`).

## Tools

The plugin registers these tools that the agent can call:

| Tool | Description |
|------|-------------|
| `acontext_search_skills` | Search through skill files by keyword |
| `acontext_get_skill` | Read the content of a specific skill file |
| `acontext_session_history` | Get task summaries from recent past sessions |
| `acontext_stats` | Show memory statistics (sessions, skills, configuration) |
| `acontext_learn_now` | Trigger skill learning from the current session |

## Plugin Options

You can pass options when configuring the plugin:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": [
    ["@acontext/opencode", {}]
  ]
}
```

## Development

```bash
cd src/packages/opencode
npm install
npm test
```

## License

Apache-2.0
