class SentimentStore {
  constructor(db) {
    this.db = db;
  }

  recordSentiment(data) {
    this.db.prepare(`
      INSERT INTO sentiment_data
      (reddit_id, subreddit, category, score, matched_keywords, author, created_utc)
      VALUES (@reddit_id, @subreddit, @category, @score, @matched_keywords, @author, @created_utc)
    `).run({
      ...data,
      matched_keywords: JSON.stringify(data.matched_keywords),
    });
  }

  getByTimeWindow(subreddit, category, hoursBack = 24) {
    return this.db.prepare(`
      SELECT * FROM sentiment_data
      WHERE subreddit = ? AND category = ?
      AND recorded_at >= datetime('now', '-' || ? || ' hours')
      ORDER BY recorded_at DESC
    `).all(subreddit, category, hoursBack);
  }

  getAggregates(subreddit, hoursBack = 168) {
    return this.db.prepare(`
      SELECT category, COUNT(*) as count, AVG(score) as avg_score
      FROM sentiment_data
      WHERE subreddit = ?
      AND recorded_at >= datetime('now', '-' || ? || ' hours')
      GROUP BY category
      ORDER BY count DESC
    `).all(subreddit, hoursBack);
  }

  getAllAggregates(hoursBack = 168) {
    return this.db.prepare(`
      SELECT subreddit, category, COUNT(*) as count, AVG(score) as avg_score
      FROM sentiment_data
      WHERE recorded_at >= datetime('now', '-' || ? || ' hours')
      GROUP BY subreddit, category
      ORDER BY count DESC
    `).all(hoursBack);
  }
}

module.exports = { SentimentStore };
