/**
 * LFO (Looking For Org) post detector.
 * Pure function module — no state, no side effects.
 * Matches posts against configurable keyword lists and flair filters.
 */

function analyze(post, subredditConfig) {
  const result = { isLfo: false, matchType: null, confidence: 0, keywords: [] };

  const title = (post.title || '').toLowerCase();
  const selftext = (post.selftext || '').toLowerCase();
  const flair = (post.link_flair_text || '').toLowerCase();
  const combined = `${title} ${selftext}`;

  // 1. Keyword matching
  const matchedKeywords = [];
  for (const kw of (subredditConfig.lfo_keywords || [])) {
    if (combined.includes(kw.toLowerCase())) {
      matchedKeywords.push(kw);
    }
  }

  // 2. Flair matching
  let flairMatch = false;
  for (const flairFilter of (subredditConfig.lfo_flair_filter || [])) {
    if (flair.includes(flairFilter.toLowerCase())) {
      flairMatch = true;
      break;
    }
  }

  // 3. Determine match type and confidence
  if (matchedKeywords.length > 0 && flairMatch) {
    result.isLfo = true;
    result.matchType = 'both';
    result.confidence = Math.min(1.0, 0.6 + matchedKeywords.length * 0.15);
  } else if (flairMatch) {
    result.isLfo = true;
    result.matchType = 'flair';
    result.confidence = 0.7;
  } else if (matchedKeywords.length > 0) {
    result.isLfo = true;
    result.matchType = 'keyword';
    result.confidence = Math.min(0.9, 0.3 + matchedKeywords.length * 0.2);
  }

  // 4. Title keyword bonus (title matches are a stronger signal)
  if (result.isLfo) {
    const titleKeywords = matchedKeywords.filter(kw => title.includes(kw.toLowerCase()));
    if (titleKeywords.length > 0) {
      result.confidence = Math.min(1.0, result.confidence + 0.1);
    }
  }

  result.keywords = matchedKeywords;
  return result;
}

module.exports = { analyze };
