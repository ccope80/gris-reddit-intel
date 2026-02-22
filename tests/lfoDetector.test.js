const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../src/reddit/lfoDetector');

const defaultConfig = {
  lfo_keywords: ['looking for org', 'LFO', 'need an org', 'solo player looking'],
  lfo_flair_filter: ['LFO', 'Looking for Org'],
};

function makePost(overrides = {}) {
  return {
    title: overrides.title || 'Test post',
    selftext: overrides.selftext || '',
    link_flair_text: overrides.link_flair_text || null,
    name: overrides.name || 't3_test123',
    author: { name: 'testuser' },
    permalink: '/r/test/comments/test123/test_post/',
    created_utc: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

describe('LFO Detector', () => {
  it('should return isLfo=false when no keywords or flair match', () => {
    const post = makePost({ title: 'Just a normal post about mining' });
    const result = analyze(post, defaultConfig);
    assert.equal(result.isLfo, false);
    assert.equal(result.matchType, null);
    assert.equal(result.confidence, 0);
    assert.deepEqual(result.keywords, []);
  });

  it('should detect a single keyword in the title', () => {
    const post = makePost({ title: 'Looking for org to join' });
    const result = analyze(post, defaultConfig);
    assert.equal(result.isLfo, true);
    assert.equal(result.matchType, 'keyword');
    assert.ok(result.confidence >= 0.5); // 0.3 base + 0.2 per keyword + 0.1 title bonus
    assert.ok(result.keywords.includes('looking for org'));
  });

  it('should detect multiple keywords and increase confidence', () => {
    const post = makePost({ title: 'LFO - solo player looking for org' });
    const result = analyze(post, defaultConfig);
    assert.equal(result.isLfo, true);
    assert.equal(result.matchType, 'keyword');
    assert.ok(result.keywords.length >= 2);
    // Multiple keywords should increase confidence
    assert.ok(result.confidence > 0.5);
  });

  it('should detect flair-only match', () => {
    const post = makePost({ title: 'New player here', link_flair_text: 'LFO' });
    const result = analyze(post, defaultConfig);
    assert.equal(result.isLfo, true);
    assert.equal(result.matchType, 'flair');
    assert.equal(result.confidence, 0.7);
  });

  it('should detect combined keyword + flair with higher confidence', () => {
    const post = makePost({
      title: 'Looking for org',
      link_flair_text: 'Looking for Org',
    });
    const result = analyze(post, defaultConfig);
    assert.equal(result.isLfo, true);
    assert.equal(result.matchType, 'both');
    assert.ok(result.confidence >= 0.75); // 0.6 base + keyword bonus + title bonus
  });

  it('should be case insensitive', () => {
    const post = makePost({ title: 'LOOKING FOR ORG please help' });
    const result = analyze(post, defaultConfig);
    assert.equal(result.isLfo, true);
    assert.ok(result.keywords.includes('looking for org'));
  });

  it('should match keywords in selftext (body)', () => {
    const post = makePost({
      title: 'New player questions',
      selftext: 'Hi everyone, I am a solo player looking for people to play with.',
    });
    const result = analyze(post, defaultConfig);
    assert.equal(result.isLfo, true);
    assert.ok(result.keywords.includes('solo player looking'));
  });

  it('should cap confidence at 1.0', () => {
    const config = {
      lfo_keywords: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      lfo_flair_filter: ['test'],
    };
    const post = makePost({
      title: 'a b c d e f g',
      link_flair_text: 'test',
    });
    const result = analyze(post, config);
    assert.equal(result.isLfo, true);
    assert.ok(result.confidence <= 1.0);
  });
});
