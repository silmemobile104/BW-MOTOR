const THAI_NUMS = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
const THAI_POS = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];

function readIntegerSection(numStr) {
  let result = '';
  const len = numStr.length;
  for (let i = 0; i < len; i += 1) {
    const digit = parseInt(numStr[i], 10);
    const pos = len - i - 1;
    if (digit === 0) continue;
    if (pos === 0 && digit === 1 && len > 1) {
      result += 'เอ็ด';
    } else if (pos === 1 && digit === 2) {
      result += 'ยี่สิบ';
    } else if (pos === 1 && digit === 1) {
      result += 'สิบ';
    } else {
      result += THAI_NUMS[digit] + THAI_POS[pos];
    }
  }
  return result;
}

function readInteger(intNum) {
  if (intNum === 0) return 'ศูนย์';
  const str = String(intNum);
  const chunks = [];
  for (let i = str.length; i > 0; i -= 6) {
    chunks.unshift(str.slice(Math.max(0, i - 6), i));
  }
  let output = '';
  for (let idx = 0; idx < chunks.length; idx += 1) {
    const text = readIntegerSection(chunks[idx]);
    const isLast = idx === chunks.length - 1;
    if (text) {
      output += isLast ? text : `${text}ล้าน`;
    } else if (!isLast && output) {
      output += 'ล้าน';
    }
  }
  return output;
}

function numberToThaiBahtText(amount) {
  const num = Number(amount);
  if (Number.isNaN(num)) return 'ศูนย์บาทถ้วน';
  const negative = num < 0;
  const fixed = Math.abs(num).toFixed(2);
  const [intPartStr, decPartStr] = fixed.split('.');
  const intPart = parseInt(intPartStr, 10);
  const decPart = parseInt(decPartStr, 10);

  let text = '';
  if (intPart === 0 && decPart === 0) {
    return 'ศูนย์บาทถ้วน';
  }
  if (intPart > 0) {
    text += `${readInteger(intPart)}บาท`;
  }
  if (decPart === 0) {
    text += 'ถ้วน';
  } else {
    text += `${readInteger(decPart)}สตางค์`;
  }

  return negative ? `ลบ${text}` : text;
}

module.exports = { numberToThaiBahtText };
