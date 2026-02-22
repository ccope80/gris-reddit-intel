const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

class RedditIntelDB {
  constructor(dbPath) {
    this.dbPath = dbPath || process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'reddit-intel.db');
    this.db = null;
  }

  init() {
    // Ensure data directory exists
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');

    this._createSchema();
    return this;
  }

  _createSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS seen_posts (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        reddit_id       TEXT UNIQUE NOT NULL,
        subreddit       TEXT NOT NULL,
        title           TEXT NOT NULL,
        author          TEXT NOT NULL,
        permalink       TEXT NOT NULL,
        created_utc     INTEGER NOT NULL,
        detected_at     TEXT NOT NULL DEFAULT (datetime('now')),
        is_lfo          INTEGER NOT NULL DEFAULT 0,
        match_type      TEXT,
        confidence      REAL,
        matched_keywords TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_seen_posts_subreddit ON seen_posts(subreddit);
      CREATE INDEX IF NOT EXISTS idx_seen_posts_detected ON seen_posts(detected_at);
      CREATE INDEX IF NOT EXISTS idx_seen_posts_reddit_id ON seen_posts(reddit_id);

      CREATE TABLE IF NOT EXISTS sentiment_data (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        reddit_id       TEXT NOT NULL,
        subreddit       TEXT NOT NULL,
        category        TEXT NOT NULL,
        score           REAL NOT NULL DEFAULT 0.0,
        matched_keywords TEXT,
        author          TEXT,
        created_utc     INTEGER,
        recorded_at     TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_sentiment_subreddit ON sentiment_data(subreddit);
      CREATE INDEX IF NOT EXISTS idx_sentiment_category ON sentiment_data(category);
      CREATE INDEX IF NOT EXISTS idx_sentiment_recorded ON sentiment_data(recorded_at);

      CREATE TABLE IF NOT EXISTS outreach_log (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        reddit_id       TEXT NOT NULL,
        subreddit       TEXT NOT NULL,
        action_type     TEXT NOT NULL,
        reddit_comment_id TEXT,
        message_body    TEXT NOT NULL,
        composed_by     TEXT NOT NULL,
        composed_by_tag TEXT,
        sent_at         TEXT NOT NULL DEFAULT (datetime('now')),
        compliance_budget TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_outreach_subreddit ON outreach_log(subreddit);
      CREATE INDEX IF NOT EXISTS idx_outreach_sent ON outreach_log(sent_at);

      CREATE TABLE IF NOT EXISTS compliance_actions (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        subreddit       TEXT NOT NULL,
        action_type     TEXT NOT NULL,
        decision        TEXT NOT NULL,
        reason          TEXT,
        budget_snapshot TEXT,
        requested_by    TEXT,
        decided_at      TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_compliance_subreddit ON compliance_actions(subreddit);
      CREATE INDEX IF NOT EXISTS idx_compliance_decided ON compliance_actions(decided_at);
    `);
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

module.exports = { RedditIntelDB };
