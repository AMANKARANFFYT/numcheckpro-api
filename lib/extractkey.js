'use strict';
module.exports = function extractKey(req, url) {
  const h = req.headers['x-api-key'];
  if (h) return String(h).trim();
  const a = req.headers['authorization'];
  if (a && /^bearer\s+/i.test(a)) return String(a).replace(/^bearer\s+/i, '').trim();
  const q = url.searchParams.get('key') || url.searchParams.get('api_key') || url.searchParams.get('apikey');
  return q ? q.trim() : '';
};
