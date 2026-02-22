/**
 * Subreddit monitor — polls configured subreddits on independent intervals.
 * Uses setTimeout chaining (not setInterval) with jitter for resilience.
 */

class SubredditMonitor {
  constructor({ subreddit, config, redditClient, postStore, lfoDetector, sentimentAggregator, sentimentConfig, onLfoDetected, logger }) {
    this.subreddit = subreddit;
    this.config = config;
    this.reddit = redditClient;
    this.postStore = postStore;
    this.lfoDetector = lfoDetector;
    this.sentiment = sentimentAggregator;
    this.sentimentConfig = sentimentConfig;
    this.onLfoDetected = onLfoDetected;
    this.log = logger;
    this._timer = null;
    this._running = false;
    this._stopped = false;
  }

  start() {
    this._stopped = false;
    // Stagger startup: random 5-15s delay
    const delayMs = 5000 + Math.random() * 10000;
    this._timer = setTimeout(() => this._pollLoop(), delayMs);
    this.log.info(`[Monitor:r/${this.subreddit}] Started. First poll in ${Math.round(delayMs / 1000)}s`);
  }

  stop() {
    this._stopped = true;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this.log.info(`[Monitor:r/${this.subreddit}] Stopped`);
  }

  async _pollLoop() {
    if (this._stopped || this._running) return;
    this._running = true;

    try {
      await this._poll();
    } catch (err) {
      this.log.error(`[Monitor:r/${this.subreddit}] Poll error: ${err.message}`);
    } finally {
      this._running = false;
    }

    if (this._stopped) return;

    // Reschedule with jitter (+-15% of interval)
    const baseMs = this.config.monitor_interval_minutes * 60 * 1000;
    const jitter = baseMs * 0.15 * (Math.random() * 2 - 1);
    this._timer = setTimeout(() => this._pollLoop(), baseMs + jitter);
  }

  async _poll() {
    const posts = await this.reddit.getSubreddit(this.subreddit).getNew({ limit: 25 });
    const isFirstRun = this.postStore.getPostCount(this.subreddit) === 0;
    const cutoffUtc = isFirstRun
      ? (Date.now() / 1000) - (this.config.monitor_interval_minutes * 2 * 60)
      : 0;

    let newCount = 0;
    let lfoCount = 0;

    for (const post of posts) {
      const fullname = post.name; // t3_xxxxx
      if (this.postStore.hasSeen(fullname)) continue;

      // Run LFO detection
      const lfoResult = this.lfoDetector.analyze(post, this.config);

      // Store the post
      this.postStore.recordPost({
        reddit_id: fullname,
        subreddit: this.subreddit,
        title: post.title,
        author: post.author?.name || String(post.author),
        permalink: `https://reddit.com${post.permalink}`,
        created_utc: post.created_utc,
        is_lfo: lfoResult.isLfo ? 1 : 0,
        match_type: lfoResult.matchType,
        confidence: lfoResult.confidence,
        matched_keywords: JSON.stringify(lfoResult.keywords),
      });

      newCount++;

      // Relay LFO to Discord (skip old posts on first run)
      if (lfoResult.isLfo && post.created_utc >= cutoffUtc) {
        lfoCount++;
        try {
          await this.onLfoDetected({
            post,
            ...lfoResult,
            subreddit: this.subreddit,
          });
        } catch (err) {
          this.log.error(`[Monitor:r/${this.subreddit}] LFO relay error: ${err.message}`);
        }
      }

      // Sentiment analysis (if enabled)
      if (this.config.sentiment_enabled && this.sentimentConfig) {
        try {
          this.sentiment.analyzeSentiment(post, this.subreddit, this.sentimentConfig);
        } catch (err) {
          this.log.error(`[Monitor:r/${this.subreddit}] Sentiment error: ${err.message}`);
        }
      }
    }

    if (newCount > 0) {
      this.log.info(`[Monitor:r/${this.subreddit}] Processed ${newCount} new posts (${lfoCount} LFO)`);
    }
  }
}

module.exports = { SubredditMonitor };
