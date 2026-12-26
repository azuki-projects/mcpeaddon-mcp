'use strict';

const express = require('express');
const router = express.Router();
const { dbManager } = require('../db');
const { publicUser } = require('../middleware/auth');
const { sanitizeText } = require('../utils/ids');
const { EDITIONS } = require('../config/constants');

router.get('/me', async (req, res) => {
  res.json({
    success: true,
    user: publicUser(req.user),
    auth_enabled: false,
    storage: dbManager.getStatus()
  });
});

router.put('/settings', async (req, res, next) => {
  try {
    const body = req.body || {};
    const set = { updatedAt: new Date().toISOString() };
    if (body.displayName !== undefined) {
      set.displayName = sanitizeText(body.displayName, 60) || req.user.displayName;
    }
    const nextSettings = { ...(req.user.settings || {}) };
    if (body.defaultEdition && EDITIONS[body.defaultEdition]) {
      nextSettings.defaultEdition = body.defaultEdition;
    }
    if (typeof body.defaultVersion === 'string') {
      nextSettings.defaultVersion = sanitizeText(body.defaultVersion, 24);
    }
    if (typeof body.showGrid === 'boolean') nextSettings.showGrid = body.showGrid;
    if (typeof body.autoValidate === 'boolean') nextSettings.autoValidate = body.autoValidate;
    set.settings = nextSettings;
    await dbManager.collection('users').updateOne({ id: req.user.id }, { $set: set });
    const updated = await dbManager.collection('users').findOne({ id: req.user.id });
    res.json({ success: true, user: publicUser(updated) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
