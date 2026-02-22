/**
 * Per-subreddit compliance engine.
 * Enforces configurable rate limits on all Reddit interactions.
 *
 * 4 sequential gates — if any fails, the action is blocked:
 *   1. Action whitelist (allowed_actions)
 *   2. Daily comment limit
 *   3. Weekly post limit
 *   4. Cooldown period since last action
 *
 * No admin bypass. Only recourse is editing config.json + restart.
 * Every decision is logged to the compliance_actions table for full audit trail.
 */

class ComplianceEngine {
  constructor({ db, config, logger }) {
    this.db = db;
    this.config = config;
    this.log = logger;
  }

  /**
   * Check if an action is allowed. Pure query — no side effects.
   * @param {string} subreddit
   * @param {string} actionType - 'comment' or 'post'
   * @returns {{ allowed: boolean, reason: string|null, budget: object|null }}
   */
  checkAction(subreddit, actionType) {
    const subConfig = this.config.subreddits[subreddit]?.compliance;
    if (!subConfig) {
      return { allowed: false, reason: `No compliance config for r/${subreddit}`, budget: null };
    }

    // Gate 1: Action type whitelist
    if (!subConfig.allowed_actions.includes(actionType)) {
      return {
        allowed: false,
        reason: `Action '${actionType}' not permitted in r/${subreddit}`,
        budget: null,
      };
    }

    const budget = {};

    // Gate 2: Daily comment limit
    if (actionType === 'comment') {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todayISO = todayStart.toISOString();

      const commentCount = this.db.prepare(`
        SELECT COUNT(*) as count FROM outreach_log
        WHERE subreddit = ? AND action_type = 'comment' AND sent_at >= ?
      `).get(subreddit, todayISO).count;

      budget.comments_today = commentCount;
      budget.comments_limit = subConfig.max_comments_per_day;
      budget.comments_remaining = Math.max(0, subConfig.max_comments_per_day - commentCount);

      if (commentCount >= subConfig.max_comments_per_day) {
        return {
          allowed: false,
          reason: `Daily comment limit reached (${commentCount}/${subConfig.max_comments_per_day}) for r/${subreddit}`,
          budget,
        };
      }
    }

    // Gate 3: Weekly post limit
    if (actionType === 'post') {
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const postCount = this.db.prepare(`
        SELECT COUNT(*) as count FROM outreach_log
        WHERE subreddit = ? AND action_type = 'post' AND sent_at >= ?
      `).get(subreddit, weekAgo).count;

      budget.posts_this_week = postCount;
      budget.posts_limit = subConfig.max_posts_per_week;
      budget.posts_remaining = Math.max(0, subConfig.max_posts_per_week - postCount);

      if (postCount >= subConfig.max_posts_per_week) {
        return {
          allowed: false,
          reason: `Weekly post limit reached (${postCount}/${subConfig.max_posts_per_week}) for r/${subreddit}`,
          budget,
        };
      }
    }

    // Gate 4: Cooldown period
    const cooldownKey = actionType === 'comment' ? 'cooldown_after_comment_hours' : 'cooldown_after_post_hours';
    const cooldownHours = subConfig[cooldownKey] || 0;

    if (cooldownHours > 0) {
      const lastAction = this.db.prepare(`
        SELECT sent_at FROM outreach_log
        WHERE subreddit = ? AND action_type = ?
        ORDER BY sent_at DESC LIMIT 1
      `).get(subreddit, actionType);

      if (lastAction) {
        const lastTime = new Date(lastAction.sent_at);
        const cooldownEnd = new Date(lastTime.getTime() + cooldownHours * 60 * 60 * 1000);
        const now = new Date();

        if (now < cooldownEnd) {
          const remainingMs = cooldownEnd - now;
          const remainingMin = Math.ceil(remainingMs / 60000);
          budget.cooldown_remaining_minutes = remainingMin;

          return {
            allowed: false,
            reason: `Cooldown active: ${remainingMin}min remaining (${cooldownHours}h cooldown) for r/${subreddit}`,
            budget,
          };
        }
      }
    }

    return { allowed: true, reason: null, budget };
  }

  /**
   * Record a compliance decision to the audit log.
   */
  recordDecision(subreddit, actionType, decision, reason, requestedBy, budget) {
    this.db.prepare(`
      INSERT INTO compliance_actions
      (subreddit, action_type, decision, reason, budget_snapshot, requested_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(subreddit, actionType, decision, reason, JSON.stringify(budget), requestedBy);
  }

  /**
   * Request permission to perform an action.
   * Checks compliance, records the decision, returns result.
   * If allowed, the caller is responsible for actually performing the action.
   */
  requestAction(subreddit, actionType, requestedBy) {
    const result = this.checkAction(subreddit, actionType);
    const decision = result.allowed ? 'allowed' : 'blocked';

    this.recordDecision(subreddit, actionType, decision, result.reason, requestedBy, result.budget);
    this.log.info(`[Compliance] r/${subreddit} ${actionType}: ${decision.toUpperCase()} — ${result.reason || 'within limits'}`);

    return result;
  }

  /**
   * Get remaining action budget for a subreddit.
   */
  getBudget(subreddit) {
    const result = { comment: null, post: null };
    const subConfig = this.config.subreddits[subreddit]?.compliance;
    if (!subConfig) return result;

    if (subConfig.allowed_actions.includes('comment')) {
      result.comment = this.checkAction(subreddit, 'comment');
    }
    if (subConfig.allowed_actions.includes('post')) {
      result.post = this.checkAction(subreddit, 'post');
    }
    return result;
  }

  /**
   * Get a summary of all subreddit budgets.
   */
  getAllBudgets() {
    const budgets = {};
    for (const subreddit of Object.keys(this.config.subreddits)) {
      budgets[subreddit] = this.getBudget(subreddit);
    }
    return budgets;
  }
}

module.exports = { ComplianceEngine };
