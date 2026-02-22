#!/usr/bin/env node

const path = require('path');
const { RedditIntelDB } = require('../src/data/database');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'reddit-intel.db');

console.log(`Initializing database at: ${dbPath}`);
const database = new RedditIntelDB(dbPath);
database.init();
console.log('Database initialized successfully.');
console.log('Tables created: seen_posts, sentiment_data, outreach_log, compliance_actions');
database.close();
