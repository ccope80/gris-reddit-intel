const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

class RelayChannel {
  constructor({ client, channelId, logger }) {
    this.client = client;
    this.channelId = channelId;
    this.log = logger;
  }

  async relayLfoDetection(detection) {
    const channel = await this.client.channels.fetch(this.channelId);
    if (!channel?.isTextBased()) {
      this.log.warn(`[Relay] Channel ${this.channelId} not found or not text-based`);
      return;
    }

    const { post, matchType, confidence, keywords, subreddit } = detection;

    // Snippet: first 300 chars of selftext
    const snippet = post.selftext
      ? (post.selftext.length > 300 ? post.selftext.slice(0, 300) + '...' : post.selftext)
      : '(no text body)';

    const embed = new EmbedBuilder()
      .setTitle(post.title.slice(0, 256))
      .setURL(`https://reddit.com${post.permalink}`)
      .setColor(confidence >= 0.7 ? 0x2ECC71 : 0xF39C12)
      .setDescription(snippet)
      .addFields(
        { name: 'Subreddit', value: `r/${subreddit}`, inline: true },
        { name: 'Author', value: `u/${post.author?.name || post.author}`, inline: true },
        { name: 'Match', value: `${matchType} (${(confidence * 100).toFixed(0)}%)`, inline: true },
        { name: 'Keywords', value: keywords.length > 0 ? keywords.join(', ') : '(flair only)', inline: false },
      )
      .setFooter({ text: 'gris-reddit-intel' })
      .setTimestamp(new Date(post.created_utc * 1000));

    const respondButton = new ButtonBuilder()
      .setCustomId(`respond::${subreddit}::${post.name}`)
      .setLabel('Respond')
      .setStyle(ButtonStyle.Primary);

    const viewButton = new ButtonBuilder()
      .setLabel('View on Reddit')
      .setStyle(ButtonStyle.Link)
      .setURL(`https://reddit.com${post.permalink}`);

    const row = new ActionRowBuilder().addComponents(respondButton, viewButton);

    await channel.send({ embeds: [embed], components: [row] });
    this.log.info(`[Relay] LFO alert sent: r/${subreddit} — "${post.title.slice(0, 60)}"`);
  }
}

module.exports = { RelayChannel };
