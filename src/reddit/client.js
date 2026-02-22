const Snoowrap = require('snoowrap');

function createRedditClient() {
  const client = new Snoowrap({
    userAgent: process.env.REDDIT_USER_AGENT,
    clientId: process.env.REDDIT_CLIENT_ID,
    clientSecret: process.env.REDDIT_CLIENT_SECRET,
    username: process.env.REDDIT_USERNAME,
    password: process.env.REDDIT_PASSWORD,
  });

  client.config({
    requestDelay: 1100,                // ~54 req/min (under Reddit's 60/min)
    continueAfterRatelimitError: true,  // Auto-wait on rate limit instead of throwing
    retryErrorCodes: [502, 503, 504, 522],
    maxRetryAttempts: 3,
  });

  return client;
}

module.exports = { createRedditClient };
