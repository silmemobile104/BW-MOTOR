const Vehicle = require('../models/Vehicle');
const VehiclePrep = require('../models/VehiclePrep');
const SalesDeal = require('../models/SalesDeal');
const { round2 } = require('../utils/finance');

/**
 * HARD LOCK #1: Automatic Unit Costing
 * Recalculates a vehicle's costSummary from all linked VehiclePreps (parts + external labor)
 * and updates totalCost + refreshes any active SalesDeal costingSnapshot.
 */
async function recalculateVehicleCost(vehicleId) {
  const vehicle = await Vehicle.findById(vehicleId);
  if (!vehicle) return null;

  const preps = await VehiclePrep.find({ vehicleId });

  let reconPartsCost = 0;
  let reconLaborCost = 0;
  let accessoryCost = 0;

  for (const prep of preps) {
    const partsSum = (prep.issuedParts || []).reduce(
      (sum, item) => sum + Number(item.totalCost || item.qty * item.unitCost || 0),
      0
    );
    const labor = Number(prep.externalLaborCost || 0);

    if (prep.prepType === 'ACCESSORY_INSTALL') {
      accessoryCost += partsSum;
      reconLaborCost += labor;
    } else {
      reconPartsCost += partsSum;
      reconLaborCost += labor;
    }
  }

  vehicle.costSummary.reconPartsCost = round2(reconPartsCost);
  vehicle.costSummary.reconLaborCost = round2(reconLaborCost);
  vehicle.costSummary.accessoryCost = round2(accessoryCost);
  vehicle.costSummary.totalCost = round2(
    Number(vehicle.costSummary.purchaseCost || 0) +
      vehicle.costSummary.reconPartsCost +
      vehicle.costSummary.reconLaborCost +
      vehicle.costSummary.accessoryCost +
      Number(vehicle.costSummary.otherCost || 0)
  );

  await vehicle.save();

  // Keep active SalesDeal costingSnapshot in sync
  const activeDeals = await SalesDeal.find({
    vehicleId: vehicle._id,
    status: { $ne: 'CANCELLED' },
  });

  for (const deal of activeDeals) {
    await refreshDealCostingSnapshot(deal, vehicle);
    await deal.save();
  }

  return vehicle;
}

async function refreshDealCostingSnapshot(deal, vehicleDoc = null) {
  const vehicle = vehicleDoc || (await Vehicle.findById(deal.vehicleId));
  const c = vehicle?.costSummary || {};

  // Check if any bundled accessories were already issued in a linked ACCESSORY_INSTALL prep
  // so their cost is NEVER double-counted in both vehicle.costSummary.accessoryCost and bundledAccessoryCost
  const issuedQtyByProduct = new Map();
  if (deal._id && (deal.bundledAccessories || []).length > 0) {
    const accPreps = await VehiclePrep.find({
      vehicleId: vehicle?._id || deal.vehicleId,
      prepType: 'ACCESSORY_INSTALL',
      $or: [{ salesDealId: deal._id }, { salesDealId: null }, { salesDealId: { $exists: false } }],
    })
      .select('issuedParts')
      .lean();
    for (const prep of accPreps) {
      for (const ip of prep.issuedParts || []) {
        const pid = String(ip.productId);
        issuedQtyByProduct.set(pid, (issuedQtyByProduct.get(pid) || 0) + Number(ip.qty || 0));
      }
    }
  }

  const bundledRevenue = (deal.bundledAccessories || []).reduce(
    (sum, a) => sum + Number(a.qty || 0) * Number(a.unitPrice || 0),
    0
  );
  const bundledAccessoryCost = (deal.bundledAccessories || []).reduce((sum, a) => {
    const pid = String(a.productId);
    const alreadyIssued = issuedQtyByProduct.get(pid) || 0;
    const unissuedQty = Math.max(0, Number(a.qty || 0) - alreadyIssued);
    if (alreadyIssued > 0) {
      issuedQtyByProduct.set(pid, Math.max(0, alreadyIssued - Number(a.qty || 0)));
    }
    return sum + unissuedQty * Number(a.unitCost || 0);
  }, 0);

  const totalRevenue = round2(
    Number(deal.vehiclePrice || 0) + bundledRevenue - Number(deal.discountAmount || 0)
  );
  const vehicleTotalCost = round2(
    Number(c.purchaseCost || 0) +
      Number(c.reconPartsCost || 0) +
      Number(c.reconLaborCost || 0) +
      Number(c.accessoryCost || 0) +
      Number(c.otherCost || 0)
  );
  const totalCost = round2(vehicleTotalCost + bundledAccessoryCost);
  const netProfit = round2(totalRevenue - totalCost);

  deal.costingSnapshot = {
    purchaseCost: round2(c.purchaseCost || 0),
    reconPartsCost: round2(c.reconPartsCost || 0),
    reconLaborCost: round2(c.reconLaborCost || 0),
    accessoryCost: round2(c.accessoryCost || 0),
    otherCost: round2(c.otherCost || 0),
    bundledAccessoryCost: round2(bundledAccessoryCost),
    totalCost,
    totalRevenue,
    netProfit,
  };

  return deal.costingSnapshot;
}

module.exports = { recalculateVehicleCost, refreshDealCostingSnapshot };
