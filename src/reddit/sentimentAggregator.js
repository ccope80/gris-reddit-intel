/**
 * Keyword-based sentiment categorizer.
 * Categorizes posts into sentiment buckets for market research.
 * Not ML — simple keyword matching for auditability.
 */

function analyze(post, subreddit, categoriesConfig) {
  const combined = `${post.title || ''} ${post.selftext || ''}`.toLowerCase();
  const results = [];

  for (const [category, config] of Object.entries(categoriesConfig)) {
    const matched = config.keywords.filter(kw => combined.includes(kw.toLowerCase()));

    if (matched.length > 0) {
      const score = Math.min(1.0, (matched.length / config.keywords.length) * config.weight * 2);
      results.push({
        reddit_id: post.name,
        subreddit,
        category,
        score,
        matched_keywords: matched,
        author: post.author?.name || post.author,
        created_utc: post.created_utc,
      });
    }
  }

  return results;
}

module.exports = { analyze };
