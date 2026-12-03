const emailFormat = /^(?=.{3,254}$)[A-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+[A-Z]{2,63}$/i;

function distance(left, right) {
  const row = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (left[i - 1] === right[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[right.length];
}

export function validateRegistrationEmail(input) {
  const email = typeof input === 'string' ? input.trim() : '';
  if (!emailFormat.test(email)) return { valid: false, message: 'Enter a complete email address, such as name@gmail.com.' };

  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).toLowerCase();
  if (domain === 'gmail.com') return { valid: true, email: `${local}@gmail.com` };
  if (distance(domain, 'gmail.com') <= 2) {
    return { valid: false, message: `Did you mean ${local}@gmail.com? Please enter a valid Gmail address.` };
  }
  return { valid: false, message: 'This email domain is not supported. Please use a Gmail address.' };
}

export function gmailIdentityKey(email) {
  const [local = '', domain = ''] = String(email || '').trim().toLowerCase().split('@');
  if (domain !== 'gmail.com') return '';
  return `${local.split('+')[0].replaceAll('.', '')}@gmail.com`;
}
