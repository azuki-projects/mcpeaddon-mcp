'use strict';

function redactSecrets(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, 'mongodb://[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(password|secret|token|uri)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[REDACTED]');
}

function log(level, message, meta) {
  const timestamp = new Date().toISOString();
  const safeMsg = redactSecrets(String(message));
  const payload = meta ? ` ${redactSecrets(JSON.stringify(meta))}` : '';
  const line = `[${timestamp}] [${level.toUpperCase()}] ${safeMsg}${payload}`;
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

module.exports = {
  redactSecrets,
  info: (msg, meta) => log('info', msg, meta),
  warn: (msg, meta) => log('warn', msg, meta),
  error: (msg, meta) => log('error', msg, meta)
};
