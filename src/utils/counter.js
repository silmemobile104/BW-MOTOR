const Counter = require('../models/Counter');

/**
 * Generate atomic monthly document number in format PREFIX-YYMM-XXXX
 * where YY is the 2-digit Thai Buddhist Era year (e.g. 2026 -> 2569 -> 69)
 * Example: APR-6912-0001, PRP-6912-0001, STL-6912-0001, DEL-6912-0001
 */
async function generateDocNo(prefix, date = new Date()) {
  const d = new Date(date);
  const thaiYear2 = String((d.getFullYear() + 543) % 100).padStart(2, '0');
  const month2 = String(d.getMonth() + 1).padStart(2, '0');
  const yymm = `${thaiYear2}${month2}`;
  const key = `${prefix}-${yymm}`;

  const counter = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  const seqStr = String(counter.seq).padStart(4, '0');
  return `${prefix}-${yymm}-${seqStr}`;
}

module.exports = { generateDocNo };
