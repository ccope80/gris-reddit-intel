const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { PostStore } = require('../src/data/postStore');
const { analyze } = require('../src/reddit/lfoDetector');
const { analyze: analyzeSentiment } = require('../src/reddit/sentimentAggregator');

const silentLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

function createTestDB() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE IF NOT EXISTS seen_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reddit_id TEXT UNIQUE NOT NULL,
      subreddit TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      permalink TEXT NOT NULL,
      created_utc INTEGER NOT NULL,
      detected_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_lfo INTEGER NOT NULL DEFAULT 0,
      match_type TEXT,
      confidence REAL,
      matched_keywords TEXT
    );

    CREATE TABLE IF NOT EXISTS sentiment_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reddit_id TEXT NOT NULL,
      subreddit TEXT NOT NULL,
      category TEXT NOT NULL,
      score REAL NOT NULL DEFAULT 0.0,
      matched_keywords TEXT,
      author TEXT,
      created_utc INTEGER,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
}

function makePost(overrides = {}) {
  return {
    name: overrides.name || 't3_test123',
    title: overrides.title || 'Test post',
    selftext: overrides.selftext || '',
    link_flair_text: overrides.link_flair_text || null,
    author: { name: 'testuser' },
    permalink: '/r/test/comments/test123/',
    created_utc: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

describe('PostStore deduplication', () => {
  let db;
  let postStore;

  beforeEach(() => {
    db = createTestDB();
    postStore = new PostStore(db);
  });

  it('should not have seen a new post', () => {
    assert.equal(postStore.hasSeen('t3_new'), false);
  });

  it('should mark a post as seen after recording', () => {
    postStore.recordPost({
      reddit_id: 't3_abc',
      subreddit: 'starcitizen',
      title: 'Test',
      author: 'user1',
      permalink: 'https://reddit.com/r/test/abc',
      created_utc: Math.floor(Date.now() / 1000),
      is_lfo: 0,
      match_type: null,
      confidence: 0,
      matched_keywords: '[]',
    });

    assert.equal(postStore.hasSeen('t3_abc'), true);
  });

  it('should not throw on duplicate insert (INSERT OR IGNORE)', () => {
    const data = {
      reddit_id: 't3_dup',
      subreddit: 'starcitizen',
      title: 'Duplicate',
      author: 'user1',
      permalink: 'https://reddit.com/r/test/dup',
      created_utc: Math.floor(Date.now() / 1000),
      is_lfo: 0,
      match_type: null,
      confidence: 0,
      matched_keywords: '[]',
    };

    postStore.recordPost(data);
    postStore.recordPost(data); // Should not throw
    assert.equal(postStore.hasSeen('t3_dup'), true);
  });

  it('should retrieve post by reddit_id', () => {
    postStore.recordPost({
      reddit_id: 't3_lookup',
      subreddit: 'starcitizen',
      title: 'Lookup Test',
      author: 'user2',
      permalink: 'https://reddit.com/r/test/lookup',
      created_utc: 1700000000,
      is_lfo: 1,
      match_type: 'keyword',
      confidence: 0.8,
      matched_keywords: '["looking for org"]',
    });

    const post = postStore.getByRedditId('t3_lookup');
    assert.ok(post);
    assert.equal(post.title, 'Lookup Test');
    assert.equal(post.is_lfo, 1);
  });
});

describe('Sentiment analysis', () => {
  const categoriesConfig = {
    org_complaints: {
      keywords: ['toxic org', 'dead org', 'org drama'],
      weight: 1.0,
    },
    positive_experience: {
      keywords: ['love this game', 'amazing moment', 'having fun'],
      weight: 0.5,
    },
  };

  it('should categorize a post with complaint keywords', () => {
    const post = makePost({ selftext: 'My old org was a toxic org with constant org drama' });
    const results = analyzeSentiment(post, 'starcitizen', categoriesConfig);

    assert.ok(results.length > 0);
    const complaint = results.find(r => r.category === 'org_complaints');
    assert.ok(complaint);
    assert.ok(complaint.score > 0);
    assert.ok(complaint.matched_keywords.includes('toxic org'));
    assert.ok(complaint.matched_keywords.includes('org drama'));
  });

  it('should return empty array for unrelated posts', () => {
    const post = makePost({ title: 'Check out this mining route' });
    const results = analyzeSentiment(post, 'starcitizen', categoriesConfig);
    assert.equal(results.length, 0);
  });

  it('should categorize into multiple buckets', () => {
    const post = makePost({
      selftext: 'After leaving a toxic org I am having fun again. Love this game!',
    });
    const results = analyzeSentiment(post, 'starcitizen', categoriesConfig);
    assert.ok(results.length >= 2);

    const categories = results.map(r => r.category);
    assert.ok(categories.includes('org_complaints'));
    assert.ok(categories.includes('positive_experience'));
  });
});
