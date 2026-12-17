const { COST_RESTRICTED_ROLES } = require('../config/constants');

function isCostRestricted(role) {
  return COST_RESTRICTED_ROLES.includes(role);
}

const COST_FIELD_NAMES = new Set([
  'costSummary',
  'purchaseCost',
  'reconPartsCost',
  'reconLaborCost',
  'accessoryCost',
  'otherCost',
  'totalCost',
  'avgCost',
  'unitCost',
  'costingSnapshot',
  'netProfit',
  'bundledAccessoryCost',
  'requestedBuyPrice',
  'maxBuyPrice',
  'marketComparePrice',
  'costBasis',
  'externalLaborCost',
  'externalLaborItems',
  'vehicleCostSummary',
]);

function deepStripCosts(obj) {
  if (obj === null || obj === undefined) return obj;
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map((item) => deepStripCosts(item));

  if (typeof obj === 'object') {
    const plain = typeof obj.toObject === 'function' ? obj.toObject() : obj;
    // Keep ObjectId strings intact
    if (plain._bsontype === 'ObjectId' || plain._bsontype === 'ObjectID') {
      return String(plain);
    }
    const result = {};
    for (const [k, v] of Object.entries(plain)) {
      if (COST_FIELD_NAMES.has(k)) continue;
      result[k] = deepStripCosts(v);
    }
    return result;
  }

  return obj;
}

/**
 * Enforce strict RBAC data masking:
 * INSPECTION, INVENTORY, and SALES must never receive cost/profit fields.
 */
function sanitizeForRole(data, role) {
  if (!isCostRestricted(role)) {
    return data;
  }
  return deepStripCosts(data);
}

module.exports = { isCostRestricted, sanitizeForRole };
