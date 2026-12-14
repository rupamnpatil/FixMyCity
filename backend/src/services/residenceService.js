const { isObjectIdOrHexString } = require('mongoose');
const Authority = require('../models/Authority');

async function readResidence(input) {
  if (input == null) return { value: null };
  if (typeof input !== 'object' || Array.isArray(input) || typeof input.address !== 'string') {
    return { error: 'Enter your permanent residence address.' };
  }
  const address = input.address.trim();
  if (!address || address.length > 250) return { error: 'Enter a permanent residence address of up to 250 characters.' };

  const wardId = input.wardId ?? null;
  if (wardId !== null && (typeof wardId !== 'string' || !isObjectIdOrHexString(wardId) || !(await Authority.exists({ _id: wardId, wardId: null })))) {
    return { error: 'Choose an available ward or leave the ward blank.' };
  }
  if (input.emailAlerts !== undefined && typeof input.emailAlerts !== 'boolean') {
    return { error: 'Choose whether to receive email alerts.' };
  }
  return { value: { address, wardId, emailAlerts: Boolean(wardId && input.emailAlerts !== false) } };
}

module.exports = { readResidence };
