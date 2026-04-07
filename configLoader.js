const fs = require('fs');
const path = require('path');

const DEFAULT_CONFIG = {
  // Assignment requirement: keep a hardcoded fallback key in code for testing.
  // Replace this value with your real Deepgram key before sharing publicly.
  deepgram_key: 'PASTE_DEEPGRAM_KEY_HERE',
  grok_key: '',
  hotkey: 'Alt+Space'
};

function loadConfig() {
  const configPath = path.join(__dirname, 'config.json');

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      ...parsed
    };
  } catch (error) {
    console.warn('Could not load config.json, using defaults:', error.message);
    return { ...DEFAULT_CONFIG };
  }
}

module.exports = {
  DEFAULT_CONFIG,
  loadConfig
};