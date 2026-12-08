function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * External finance flat-rate monthly installment calculator
 * Supports bundling accessories into financed principal
 */
function calculateFinance({
  vehiclePrice = 0,
  bundledAccessoriesTotal = 0,
  discountAmount = 0,
  downPayment = 0,
  tradeInValue = 0,
  flatRateMonthly = 0,
  termMonths = 36,
  fee = 0,
}) {
  const grossPrice = Math.max(0, Number(vehiclePrice) + Number(bundledAccessoriesTotal));
  const netPrice = Math.max(0, grossPrice - Number(discountAmount));
  const totalDownCredit = Math.max(0, Number(downPayment) + Number(tradeInValue));
  const financeAmount = Math.max(0, netPrice - totalDownCredit);
  const terms = Math.max(1, Number(termMonths) || 1);
  const rate = Math.max(0, Number(flatRateMonthly) || 0);

  const totalInterest = round2(financeAmount * (rate / 100) * terms);
  const totalPayableFinance = round2(financeAmount + totalInterest);
  const monthlyPayment = financeAmount > 0 ? Math.ceil(totalPayableFinance / terms) : 0;

  return {
    grossPrice: round2(grossPrice),
    netPrice: round2(netPrice),
    totalDownCredit: round2(totalDownCredit),
    financeAmount: round2(financeAmount),
    totalInterest,
    totalPayableFinance,
    monthlyPayment,
    fee: round2(fee),
  };
}

/**
 * Thai VAT 7% Calculator
 * Modes:
 * - INCLUSIVE: input amount already includes 7% VAT
 * - EXCLUSIVE: input amount is pre-VAT, add 7%
 * - USED_MARGIN: Thai second-hand margin VAT scheme (VAT 7/107 of margin above costBasis)
 * - NO_VAT: exempt / no VAT
 */
function calculateVAT({ amount = 0, vatMode = 'INCLUSIVE', costBasis = 0 }) {
  const val = Math.max(0, Number(amount) || 0);
  const cost = Math.max(0, Number(costBasis) || 0);

  switch (vatMode) {
    case 'INCLUSIVE': {
      const subtotal = round2(val / 1.07);
      const vatAmount = round2(val - subtotal);
      return { subtotal, vatAmount, grandTotal: round2(val) };
    }
    case 'EXCLUSIVE': {
      const subtotal = round2(val);
      const vatAmount = round2(subtotal * 0.07);
      const grandTotal = round2(subtotal + vatAmount);
      return { subtotal, vatAmount, grandTotal };
    }
    case 'USED_MARGIN': {
      const margin = Math.max(0, val - cost);
      const vatAmount = round2((margin * 7) / 107);
      const subtotal = round2(val - vatAmount);
      return { subtotal, vatAmount, grandTotal: round2(val), margin: round2(margin) };
    }
    case 'NO_VAT':
    default: {
      return { subtotal: round2(val), vatAmount: 0, grandTotal: round2(val) };
    }
  }
}

module.exports = { round2, calculateFinance, calculateVAT };
