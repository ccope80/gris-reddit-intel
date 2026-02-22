class PostStore {
  constructor(db) {
    this.db = db;
  }

  hasSeen(redditId) {
    const row = this.db.prepare('SELECT 1 FROM seen_posts WHERE reddit_id = ?').get(redditId);
    return !!row;
  }

  recordPost(data) {
    this.db.prepare(`
      INSERT OR IGNORE INTO seen_posts
      (reddit_id, subreddit, title, author, permalink, created_utc, is_lfo, match_type, confidence, matched_keywords)
      VALUES (@reddit_id, @subreddit, @title, @author, @permalink, @created_utc, @is_lfo, @match_type, @confidence, @matched_keywords)
    `).run(data);
  }

  getByRedditId(redditId) {
    return this.db.prepare('SELECT * FROM seen_posts WHERE reddit_id = ?').get(redditId);
  }

  getRecentLfoPosts(subreddit, limit = 10) {
    return this.db.prepare(
      'SELECT * FROM seen_posts WHERE subreddit = ? AND is_lfo = 1 ORDER BY detected_at DESC LIMIT ?'
    ).all(subreddit, limit);
  }

  getPostCount(subreddit) {
    return this.db.prepare('SELECT COUNT(*) as count FROM seen_posts WHERE subreddit = ?').get(subreddit).count;
  }
}

module.exports = { PostStore };
