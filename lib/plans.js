'use strict';

const PLANS = {
  free: { name: 'free', daily: 100, perMinute: 20, bulkMax: 5, pro: false },
  pro: { name: 'pro', daily: 5000, perMinute: 120, bulkMax: 20, pro: true },
};

module.exports = { PLANS };
