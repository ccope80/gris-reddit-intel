const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder } = require('discord.js');

class ResponseModal {
  constructor({ redditClient, complianceEngine, postStore, db, logger }) {
    this.reddit = redditClient;
    this.compliance = complianceEngine;
    this.postStore = postStore;
    this.db = db;
    this.log = logger;
  }

  /**
   * Handle "Respond" button click — pre-check compliance, then show modal.
   * Button customId format: respond::<subreddit>::<redditId>
   */
  async handleRespondButton(interaction) {
    const parts = interaction.customId.split('::');
    const subreddit = parts[1];
    const redditId = parts[2];

    // Pre-check compliance (fail fast before showing modal)
    const preCheck = this.compliance.checkAction(subreddit, 'comment');
    if (!preCheck.allowed) {
      return interaction.reply({
        content: `**Compliance blocked:** ${preCheck.reason}`,
        ephemeral: true,
      });
    }

    // Look up post context
    const postData = this.postStore.getByRedditId(redditId);
    const postTitle = postData ? postData.title.slice(0, 80) : 'Reddit post';

    const modal = new ModalBuilder()
      .setCustomId(`reddit_reply::${subreddit}::${redditId}`)
      .setTitle(`Reply in r/${subreddit}`);

    const replyInput = new TextInputBuilder()
      .setCustomId('reply_text')
      .setLabel(`Responding to: "${postTitle}"`)
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(10000)
      .setPlaceholder('Write your response here. This will be posted as a comment on Reddit.');

    modal.addComponents(new ActionRowBuilder().addComponents(replyInput));
    return interaction.showModal(modal);
  }

  /**
   * Handle modal submission — authoritative compliance check, then post to Reddit.
   * Modal customId format: reddit_reply::<subreddit>::<redditId>
   */
  async handleModalSubmit(interaction) {
    const parts = interaction.customId.split('::');
    const subreddit = parts[1];
    const redditId = parts[2];
    const replyText = interaction.fields.getTextInputValue('reply_text');
    const userId = interaction.user.id;
    const userTag = interaction.user.tag;

    // Authoritative compliance check (budget may have changed since button click)
    const complianceResult = this.compliance.requestAction(subreddit, 'comment', userId);
    if (!complianceResult.allowed) {
      return interaction.reply({
        content: `**Compliance blocked:** ${complianceResult.reason}\n\nYour draft was **not** posted.`,
        ephemeral: true,
      });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      // Post comment to Reddit
      const submissionId = redditId.replace('t3_', '');
      const submission = this.reddit.getSubmission(submissionId);
      const comment = await submission.reply(replyText);

      // Log to outreach_log
      this.db.prepare(`
        INSERT INTO outreach_log
        (reddit_id, subreddit, action_type, reddit_comment_id, message_body, composed_by, composed_by_tag, compliance_budget)
        VALUES (?, ?, 'comment', ?, ?, ?, ?, ?)
      `).run(
        redditId,
        subreddit,
        comment.name,
        replyText,
        userId,
        userTag,
        JSON.stringify(complianceResult.budget)
      );

      // Confirmation embed
      const embed = new EmbedBuilder()
        .setColor(0x2ECC71)
        .setTitle('Comment Posted')
        .setDescription(`Your reply was posted to r/${subreddit}.`)
        .addFields(
          { name: 'Budget Remaining', value: `${complianceResult.budget?.comments_remaining ?? '?'} comments today`, inline: true },
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
      this.log.info(`[Response] Comment posted to r/${subreddit} by ${userTag} on ${redditId}`);
    } catch (err) {
      this.log.error(`[Response] Failed to post comment: ${err.message}`);
      await interaction.editReply({
        content: `**Failed to post comment:** ${err.message}\n\nYour draft was **not** posted. Please try again.`,
      });
    }
  }
}

module.exports = { ResponseModal };
