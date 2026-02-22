# gris-reddit-intel

A transparent, compliance-first Reddit monitoring tool for Star Citizen community engagement. Built for organizations that want to find and respond to "Looking For Org" (LFO) posts while strictly respecting subreddit rules, Reddit API guidelines, and community norms.

**Every Reddit interaction requires a human to compose and explicitly submit a response. No automated messages are ever posted.**

## How It Works

```mermaid
graph LR
    A[Reddit API] -->|Polling| B[Subreddit Monitor]
    B --> C[LFO Detector]
    B --> D[Sentiment Aggregator]
    C -->|LFO Post Found| E[Discord Relay]
    D -->|Categorized Data| F[(SQLite Database)]
    E -->|Rich Embed + Button| G[Discord Channel]
    G -->|Human Clicks 'Respond'| H[Response Modal]
    H -->|Human Writes Reply| I[Compliance Engine]
    I -->|Allowed| J[Reddit API: Post Comment]
    I -->|Blocked| K[Reject + Inform User]
    J --> F
```

### Data Flow

1. **Monitor** polls configured subreddits at independent, configurable intervals for new posts.
2. **LFO Detector** scans each post against keyword lists and flair filters to identify "Looking For Org" posts.
3. **Sentiment Aggregator** categorizes posts into market research buckets (complaints, feature requests, positive experiences) for trend analysis.
4. When an LFO post is detected, a **Discord Relay** sends a rich embed to a designated channel with post details and a "Respond" button.
5. A human reads the post, clicks "Respond," and writes their reply in a **Discord Modal**.
6. Before posting, the **Compliance Engine** checks per-subreddit rate limits (daily comment caps, weekly post caps, cooldown periods). If limits are exceeded, the reply is blocked and the user is informed.
7. If approved, the human-authored comment is posted to Reddit and logged.

## Human-in-the-Loop Architecture

This tool is designed around a strict human-in-the-loop principle:

- **Detection is automated** — the system finds relevant posts so humans don't have to manually scroll subreddits.
- **Response is always human** — every Reddit reply is composed by a person through a Discord modal interface.
- **Compliance is enforced** — even if a human wants to post, the compliance engine will block it if rate limits have been reached.
- **No templates or auto-fill** — the response modal provides context (subreddit, post title) but the reply text is entirely human-authored.
- **Full audit trail** — every action (allowed or blocked) is logged with the responder's identity, timestamp, and compliance budget snapshot.

## Per-Subreddit Compliance

Each subreddit has its own independent compliance configuration in `config.json`:

```json
{
  "subreddits": {
    "starcitizen_guilds": {
      "monitor_interval_minutes": 5,
      "compliance": {
        "max_comments_per_day": 10,
        "max_posts_per_week": 1,
        "cooldown_after_comment_hours": 2,
        "cooldown_after_post_hours": 168,
        "allowed_actions": ["comment"]
      }
    },
    "starcitizen": {
      "monitor_interval_minutes": 10,
      "compliance": {
        "max_comments_per_day": 5,
        "max_posts_per_week": 0,
        "cooldown_after_comment_hours": 4,
        "allowed_actions": ["comment"]
      }
    }
  }
}
```

### Compliance Gates

The compliance engine enforces **4 sequential gates** before any Reddit action is permitted:

| Gate | Description |
|---|---|
| **Action Whitelist** | Only action types listed in `allowed_actions` are permitted. If `"post"` is not listed, posts are blocked regardless of remaining budget. |
| **Daily Comment Limit** | Counts comments posted today. Blocks when `max_comments_per_day` is reached. Resets at midnight. |
| **Weekly Post Limit** | Counts posts in the last 7 days. Blocks when `max_posts_per_week` is reached. |
| **Cooldown Period** | Enforces a minimum time gap between actions of the same type. Blocks if the cooldown has not elapsed. |

If **any** gate fails, the action is blocked. There is no admin override — the only way to change limits is to edit `config.json` and restart the application.

Every compliance decision (allowed or blocked) is logged to the database with a full budget snapshot for audit purposes.

## Rate Limiting

Rate limiting is enforced at two independent levels:

### Reddit API Level
- The Reddit API allows 60 requests per minute per OAuth2 client.
- This application uses `snoowrap` with a `requestDelay` of 1100ms (~54 requests/minute), well under the limit.
- `snoowrap` automatically handles `X-Ratelimit-*` headers and pauses when approaching the limit.

### Per-Subreddit Level
- The compliance engine enforces community-specific limits (described above) that are significantly more restrictive than Reddit's API limits.
- These limits are designed to respect subreddit norms and prevent any appearance of spam.

## Data Handling

### What Is Stored
- **Public post metadata**: Reddit post ID, title, author username, subreddit, permalink, timestamp, flair. This is all publicly visible data from Reddit's API.
- **Detection results**: Whether a post matched LFO keywords/flair, and which keywords matched.
- **Sentiment categorization**: Which sentiment category a post was classified into, and which keywords triggered the classification.
- **Outreach log**: When a human-authored reply was posted, the response text, which Discord user composed it, and the compliance budget at time of posting.
- **Compliance decisions**: Every allowed/blocked decision with reason and timestamp.

### What Is NOT Stored
- No private user data beyond publicly visible Reddit usernames.
- No message content from private messages or chats.
- No user browsing behavior or tracking data.
- No data from users who have not posted publicly in monitored subreddits.

### Data Retention
All data is stored in a local SQLite database. No data is transmitted to third-party services (other than Reddit and Discord, which are integral to the application's function).

## Setup

### Prerequisites
- Node.js 18+ (tested on Node.js 22)
- A [Reddit "script" application](https://www.reddit.com/prefs/apps) with OAuth2 credentials
- A Discord bot with a token and a designated relay channel

### Installation

```bash
git clone https://github.com/YOUR_USERNAME/gris-reddit-intel.git
cd gris-reddit-intel
npm install
```

### Configuration

1. Copy the environment template and fill in your credentials:

```bash
cp .env.example .env
```

2. Edit `.env` with your Reddit and Discord credentials (see [Environment Variables](#environment-variables) below).

3. Edit `config.json` to configure which subreddits to monitor, keyword lists, and compliance limits.

4. Initialize the database:

```bash
npm run setup-db
```

5. Start the application:

```bash
npm start
```

### Running with PM2

```bash
pm2 start index.js --name gris-reddit-intel
pm2 save
```

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `REDDIT_CLIENT_ID` | Yes | OAuth2 client ID from your Reddit app |
| `REDDIT_CLIENT_SECRET` | Yes | OAuth2 client secret from your Reddit app |
| `REDDIT_USERNAME` | Yes | Reddit account username |
| `REDDIT_PASSWORD` | Yes | Reddit account password |
| `REDDIT_USER_AGENT` | Yes | User agent string (format: `nodejs:gris-reddit-intel:v1.0.0 (by /u/YOUR_USERNAME)`) |
| `DISCORD_TOKEN` | Yes | Discord bot token |
| `DISCORD_RELAY_CHANNEL_ID` | Yes | Discord channel ID where LFO alerts are posted |
| `DISCORD_GUILD_ID` | Yes | Discord server (guild) ID |
| `DB_PATH` | No | Path to SQLite database file (default: `./data/reddit-intel.db`) |
| `LOG_LEVEL` | No | Logging level: `error`, `warn`, `info`, `debug` (default: `info`) |

## Reddit API Scopes

This application requires the following OAuth2 scopes:

| Scope | Purpose |
|---|---|
| `read` | Read posts and comments from subreddits |
| `submit` | Post comments as replies to LFO posts (human-authored only) |
| `identity` | Verify the authenticated Reddit account |

No other scopes are requested. The application does not access private messages, user profiles, moderation tools, or any other privileged Reddit API endpoints.

## Testing

```bash
npm test
```

Tests cover:
- **Compliance engine** (13 tests): Action whitelist enforcement, daily/weekly limits, cooldown periods, independent subreddit budgets, decision logging, budget queries.
- **LFO detector** (8 tests): Keyword matching, flair matching, combined scoring, case insensitivity, confidence capping.
- **Data layer** (7 tests): Post deduplication, sentiment categorization, multi-bucket classification.

## Project Structure

```
gris-reddit-intel/
├── index.js                         # Entry point — initializes all modules
├── config.json                      # Per-subreddit monitoring and compliance rules
├── src/
│   ├── reddit/
│   │   ├── client.js                # Reddit API client (snoowrap + OAuth2)
│   │   ├── monitor.js               # Per-subreddit polling loop
│   │   ├── lfoDetector.js           # LFO post detection (keyword + flair matching)
│   │   ├── sentimentAggregator.js   # Post sentiment categorization
│   │   └── complianceEngine.js      # Per-subreddit rate limiting and enforcement
│   ├── discord/
│   │   ├── bot.js                   # Discord client initialization
│   │   ├── relayChannel.js          # LFO alert embeds sent to Discord
│   │   └── responseModal.js         # Human response modal + Reddit posting
│   ├── data/
│   │   ├── database.js              # SQLite schema and connection
│   │   ├── postStore.js             # Seen post tracking (deduplication)
│   │   └── sentimentStore.js        # Sentiment data storage and queries
│   └── utils/
│       ├── logger.js                # Structured logging (winston)
│       └── scheduler.js             # Monitor lifecycle management
├── scripts/
│   └── setup-db.js                  # Database initialization script
└── tests/
    ├── compliance.test.js           # Compliance engine tests
    ├── lfoDetector.test.js          # LFO detection tests
    └── monitor.test.js              # Data layer and sentiment tests
```

## License

MIT License. See [LICENSE](LICENSE) for details.
