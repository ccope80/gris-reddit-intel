const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { ComplianceEngine } = require('../src/reddit/complianceEngine');

const testConfig = {
  subreddits: {
    test_sub: {
      compliance: {
        max_comments_per_day: 3,
        max_posts_per_week: 1,
        cooldown_after_comment_hours: 1,
        cooldown_after_post_hours: 168,
        allowed_actions: ['comment', 'post'],
      },
    },
    read_only_sub: {
      compliance: {
        max_comments_per_day: 0,
        max_posts_per_week: 0,
        cooldown_after_comment_hours: 0,
        cooldown_after_post_hours: 0,
        allowed_actions: [],
      },
    },
    comment_only_sub: {
      compliance: {
        max_comments_per_day: 5,
        max_posts_per_week: 0,
        cooldown_after_comment_hours: 0,
        cooldown_after_post_hours: 0,
        allowed_actions: ['comment'],
      },
    },
  },
};

const silentLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

function createTestDB() {
  const db = new Database(':memory:');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS outreach_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reddit_id TEXT NOT NULL,
      subreddit TEXT NOT NULL,
      action_type TEXT NOT NULL,
      reddit_comment_id TEXT,
      message_body TEXT NOT NULL,
      composed_by TEXT NOT NULL,
      composed_by_tag TEXT,
      sent_at TEXT NOT NULL DEFAULT (datetime('now')),
      compliance_budget TEXT
    );

    CREATE TABLE IF NOT EXISTS compliance_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subreddit TEXT NOT NULL,
      action_type TEXT NOT NULL,
      decision TEXT NOT NULL,
      reason TEXT,
      budget_snapshot TEXT,
      requested_by TEXT,
      decided_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  return db;
}

function insertOutreachAction(db, subreddit, actionType, sentAt) {
  db.prepare(`
    INSERT INTO outreach_log (reddit_id, subreddit, action_type, message_body, composed_by, sent_at)
    VALUES (?, ?, ?, 'test', 'user123', ?)
  `).run('t3_test', subreddit, actionType, sentAt || new Date().toISOString());
}

describe('ComplianceEngine', () => {
  let db;
  let engine;

  beforeEach(() => {
    db = createTestDB();
    engine = new ComplianceEngine({ db, config: testConfig, logger: silentLogger });
  });

  it('should block actions for unconfigured subreddits', () => {
    const result = engine.checkAction('unknown_sub', 'comment');
    assert.equal(result.allowed, false);
    assert.ok(result.reason.includes('No compliance config'));
  });

  it('should block actions not in allowed_actions', () => {
    const result = engine.checkAction('comment_only_sub', 'post');
    assert.equal(result.allowed, false);
    assert.ok(result.reason.includes('not permitted'));
  });

  it('should block all actions for read-only subreddits', () => {
    const commentResult = engine.checkAction('read_only_sub', 'comment');
    assert.equal(commentResult.allowed, false);

    const postResult = engine.checkAction('read_only_sub', 'post');
    assert.equal(postResult.allowed, false);
  });

  it('should allow a comment when under daily limit', () => {
    const result = engine.checkAction('test_sub', 'comment');
    assert.equal(result.allowed, true);
    assert.equal(result.budget.comments_remaining, 3);
  });

  it('should block a comment when daily limit reached', () => {
    // Insert 3 comments today
    for (let i = 0; i < 3; i++) {
      insertOutreachAction(db, 'test_sub', 'comment');
    }

    const result = engine.checkAction('test_sub', 'comment');
    assert.equal(result.allowed, false);
    assert.ok(result.reason.includes('Daily comment limit'));
    assert.equal(result.budget.comments_remaining, 0);
  });

  it('should allow a post when under weekly limit', () => {
    const result = engine.checkAction('test_sub', 'post');
    assert.equal(result.allowed, true);
    assert.equal(result.budget.posts_remaining, 1);
  });

  it('should block a post when weekly limit reached', () => {
    insertOutreachAction(db, 'test_sub', 'post');

    const result = engine.checkAction('test_sub', 'post');
    assert.equal(result.allowed, false);
    assert.ok(result.reason.includes('Weekly post limit'));
    assert.equal(result.budget.posts_remaining, 0);
  });

  it('should block during cooldown period', () => {
    // Insert a comment just now
    insertOutreachAction(db, 'test_sub', 'comment');

    const result = engine.checkAction('test_sub', 'comment');
    assert.equal(result.allowed, false);
    assert.ok(result.reason.includes('Cooldown active'));
  });

  it('should have independent budgets per subreddit', () => {
    // Exhaust test_sub comments
    for (let i = 0; i < 3; i++) {
      insertOutreachAction(db, 'test_sub', 'comment');
    }

    // test_sub should be blocked
    const blocked = engine.checkAction('test_sub', 'comment');
    assert.equal(blocked.allowed, false);

    // comment_only_sub should still be allowed
    const allowed = engine.checkAction('comment_only_sub', 'comment');
    assert.equal(allowed.allowed, true);
  });

  it('should record decisions via requestAction', () => {
    engine.requestAction('test_sub', 'comment', 'user456');

    const decisions = db.prepare('SELECT * FROM compliance_actions').all();
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].subreddit, 'test_sub');
    assert.equal(decisions[0].action_type, 'comment');
    assert.equal(decisions[0].decision, 'allowed');
    assert.equal(decisions[0].requested_by, 'user456');
  });

  it('should record blocked decisions', () => {
    engine.requestAction('read_only_sub', 'comment', 'user789');

    const decisions = db.prepare('SELECT * FROM compliance_actions').all();
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].decision, 'blocked');
  });

  it('should return budget summaries via getBudget', () => {
    const budget = engine.getBudget('test_sub');
    assert.ok(budget.comment);
    assert.ok(budget.post);
    assert.equal(budget.comment.allowed, true);
    assert.equal(budget.post.allowed, true);
  });

  it('should not count old comments against daily limit', () => {
    // Insert comments from yesterday
    const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    for (let i = 0; i < 5; i++) {
      insertOutreachAction(db, 'test_sub', 'comment', yesterday);
    }

    // Should still be allowed (those were yesterday)
    const result = engine.checkAction('test_sub', 'comment');
    assert.equal(result.allowed, true);
    assert.equal(result.budget.comments_today, 0);
  });
});
