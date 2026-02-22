require('dotenv').config();

const { createLogger } = require('./src/utils/logger');
const logger = createLogger();

// Global error handlers
process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled promise rejection: ${reason}`);
});
process.on('uncaughtException', (err) => {
  logger.error(`Uncaught exception: ${err.message}`);
  process.exit(1);
});

const { createRedditClient } = require('./src/reddit/client');
const { createDiscordClient } = require('./src/discord/bot');
const { RedditIntelDB } = require('./src/data/database');
const { PostStore } = require('./src/data/postStore');
const { SentimentStore } = require('./src/data/sentimentStore');
const { SubredditMonitor } = require('./src/reddit/monitor');
const { ComplianceEngine } = require('./src/reddit/complianceEngine');
const { RelayChannel } = require('./src/discord/relayChannel');
const { ResponseModal } = require('./src/discord/responseModal');
const { Scheduler } = require('./src/utils/scheduler');
const lfoDetector = require('./src/reddit/lfoDetector');
const sentimentAggregator = require('./src/reddit/sentimentAggregator');
const config = require('./config.json');

// 1. Database
const database = new RedditIntelDB();
database.init();
logger.info('Database initialized');

// 2. Stores
const postStore = new PostStore(database.db);
const sentimentStore = new SentimentStore(database.db);

// 3. Reddit client
const reddit = createRedditClient();
logger.info('Reddit client initialized');

// 4. Discord client
const client = createDiscordClient();

// 5. Compliance engine
const compliance = new ComplianceEngine({ db: database.db, config, logger });

// Module instances (initialized on ready)
let relay;
let responseModal;
const scheduler = new Scheduler();

client.once('ready', () => {
  logger.info(`Discord bot logged in as ${client.user.tag}`);

  // 6. Discord relay
  relay = new RelayChannel({
    client,
    channelId: process.env.DISCORD_RELAY_CHANNEL_ID,
    logger,
  });

  // 7. Response modal handler
  responseModal = new ResponseModal({
    redditClient: reddit,
    complianceEngine: compliance,
    postStore,
    db: database.db,
    logger,
  });

  // 8. Start subreddit monitors
  for (const [subreddit, subConfig] of Object.entries(config.subreddits)) {
    const monitor = new SubredditMonitor({
      subreddit,
      config: subConfig,
      redditClient: reddit,
      postStore,
      lfoDetector,
      sentimentAggregator: {
        analyzeSentiment: (post, sub, sentimentConfig) => {
          const results = sentimentAggregator.analyze(post, sub, sentimentConfig);
          for (const r of results) {
            sentimentStore.recordSentiment(r);
          }
        },
      },
      sentimentConfig: config.sentiment_categories,
      onLfoDetected: (detection) => relay.relayLfoDetection(detection),
      logger,
    });
    scheduler.addMonitor(subreddit, monitor);
  }

  scheduler.startAll();
  logger.info(`Monitoring ${Object.keys(config.subreddits).length} subreddit(s)`);
});

// 9. Interaction routing
client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isButton()) {
      if (interaction.customId.startsWith('respond::')) {
        await responseModal.handleRespondButton(interaction);
        return;
      }
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId.startsWith('reddit_reply::')) {
        await responseModal.handleModalSubmit(interaction);
        return;
      }
    }
  } catch (err) {
    logger.error(`Interaction error: ${err.message}`);
    const msg = { content: `An error occurred: ${err.message}`, ephemeral: true };
    try {
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(msg);
      } else {
        await interaction.reply(msg);
      }
    } catch (_) {
      // Interaction expired
    }
  }
});

// 10. Graceful shutdown
function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down...`);
  scheduler.stopAll();
  database.close();
  client.destroy();
  logger.info('Shutdown complete');
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// 11. Login
client.login(process.env.DISCORD_TOKEN);
