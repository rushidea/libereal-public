import { isValidGb32100TaxId } from '@/lib/order-invoice';

const protectedField = /password|passwd|secret|token|cookie|session|mfa|webauthn|passkey|authenticator|authorization|credential|privatekey|apikey|accesskey|signingkey|encryptionkey|bankaccount|accountnumber|iban|routingnumber|cardnumber|cvv|cvc|paymentgateway|paymentproviderconfig|checkoutrequestfingerprint/i;
const protectedChineseField = /密码|密碼|口令|密钥|密鑰|私钥|私鑰|令牌|登入凭据|登录凭据|登录憑據|会话凭据|會話憑據|多因素认证|多因素認證|支付网关|支付閘道|银行(?:账[号户]|帐[号户]|卡[号號])|銀行(?:賬[號戶]|帳[號戶]|卡[号號])|信用卡[号號]/;

function isProtectedField(key: string) {
  return protectedField.test(key.replace(/[^a-z0-9]/gi, ''))
    || protectedChineseField.test(key.replace(/[^\p{L}\p{N}]/gu, ''))
    || /^(?:pwd|pin|passworddigest|authorizationheader|xsrftoken|csrf|xpayercert|publickey|cardpan)$/i.test(key)
    || key === '__proto__';
}

const assignmentLabel = [
  'password(?:[_. -]?(?:hash|digest))?', 'passwd', 'pwd', '[\\w.-]*secret(?:[_. -]?key)?',
  '[\\w.-]*token(?:[_. -]?(?:sha256|hash|digest))?', '[\\w.-]*(?:api|access|private|signing|encryption)[_. -]?key',
  '(?:set[_. -]?)?cookie', 'session(?:[_. -]?(?:id|key|cookie|token))?', 'mfa(?:[_. -]?(?:code|secret|key))?',
  'webauthn(?:[_. -]?(?:key|credential(?:id)?|assertion))?', 'passkey', 'credential(?:[_. -]?id)?', 'authorization',
  'bank[_. -]?account(?:[_. -]?number)?', 'account[_. -]?number', 'iban', 'routing[_. -]?number',
  'card[_. -]?number', 'cvv', 'cvc',
  '密码(?:哈希)?', '密碼(?:雜湊)?', '口令', '私[钥鑰]', '(?:系统|系統)?密[钥鑰]', '登录凭据', '令牌',
  '银行[账帐][号户]', '銀行[賬帳][號戶]', '银行卡[号號]', '銀行卡[号號]', '信用卡[号號]',
].join('|');

const assignedSecret = new RegExp(
  '(?<![\\w])["\']?(?:' + assignmentLabel + ')["\']?\\s*[:：=]\\s*(?!\\[REDACTED\\])(?:"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|[^\\s&,;<>\\]}，；。]+)',
  'gi',
);

const numericRun = /(?<![a-z0-9０-９])[0-9０-９]+(?:[ \t\u00a0\u2009\u202f-]+[0-9０-９]+)*(?![a-z0-9０-９])/gi;
const leadingDate = /^(\d{4}-\d{2}-\d{2})[ \t]+/;
const trailingDate = /[ \t]+(\d{4}-\d{2}-\d{2})$/;
const hidden = '[REDACTED]';

function isCardNumber(digits: string) {
  if (digits.length >= 16 && digits.length <= 19) return true;
  if (!/^3[47]\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    const digit = Number(digits[i]);
    const amount = (digits.length - 1 - i) % 2 ? digit * 2 : digit;
    sum += amount > 9 ? amount - 9 : amount;
  }
  return sum % 10 === 0;
}

function dateLength(match: RegExpMatchArray | null) {
  if (!match) return 0;
  const date = new Date(match[1] + 'T00:00:00Z').toJSON()?.slice(0, 10);
  return date === match[1] ? match[0].length : 0;
}

function redactNumericRun(value: string) {
  if (value.length < 15) return value;
  const normalized = value.normalize('NFKC');
  const digits = normalized.replace(/\D/g, '');
  if (normalized.length === 18 && normalized === digits && isValidGb32100TaxId(digits)) return value;
  const longGroupedRun = digits.length > 19 && digits.length < normalized.length;
  if (!isCardNumber(digits) && !longGroupedRun) return value;

  const start = dateLength(normalized.match(leadingDate));
  const end = normalized.length - dateLength(normalized.match(trailingDate));
  const withoutDates = normalized.slice(start, end).replace(/\D/g, '');
  if ((start > 0 || end < normalized.length) && isCardNumber(withoutDates)) {
    return value.slice(0, start) + hidden + value.slice(end);
  }
  // Hide the whole run so a short group cannot leave part of a neighboring card exposed.
  return hidden;
}

function isIban(value: string) {
  const compact = value.replaceAll(' ', '');
  if (compact.length < 15 || compact.length > 34) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const letter of rearranged) {
    const code = letter.charCodeAt(0);
    remainder = code >= 65 ? (remainder * 100 + code - 55) % 97 : (remainder * 10 + code - 48) % 97;
  }
  return remainder === 1;
}

function redactText(text: string, known: ReadonlySet<string>): string {
  let result = text
    .replace(numericRun, redactNumericRun)
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi, hidden)
    .replace(/\b(?:set-cookie|cookie)\s*:\s*[^\r\n]+/gi, hidden)
    .replace(/\b(?:bearer|basic)\s+[a-z0-9._~+/=-]{4,}/gi, hidden)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+:[^\s/@]*@/gi, '$1' + hidden + '@')
    .replace(assignedSecret, hidden)
    .replace(/\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g, hidden)
    .replace(/\$(?:2[aby]\$\d{2}\$[./A-Za-z0-9]{53}|argon2(?:id|i|d)\$[^\s,;"'<>]+|scrypt\$[^\s,;"'<>]+)/g, hidden)
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|(?:sk|rk)_(?:test|live)_[A-Za-z0-9]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/g, hidden)
    .replace(/\b[A-Z]{2}\d{2}[ ]?(?:[A-Z0-9]{4}[ ]?){2,7}[A-Z0-9]{1,4}\b/g, value => isIban(value) ? hidden : value);
  for (const credential of known) {
    if (result === credential) return hidden;
    if (credential.length >= 4 && result.includes(credential)) result = result.replaceAll(credential, hidden);
  }
  return result;
}

function serializedContainer(value: string): object | null {
  if (!/^\s*[{[]/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Remove system credentials from the graph before it can reach a Harness response or receipt. */
export function redactBrainV2(value: unknown, credentialValues: readonly (string | null | undefined)[] = []): unknown {
  const known = new Set(credentialValues.filter((entry): entry is string => Boolean(entry)));
  const ancestors = new WeakSet<object>();

  function visit(input: unknown, discover: boolean, protectedValue = false): [unknown, boolean] {
    if (typeof input === 'string') {
      if (discover && protectedValue && input) known.add(input);
      const parsed = serializedContainer(input);
      if (parsed) {
        const [output, changed] = visit(parsed, discover, protectedValue);
        return changed ? [JSON.stringify(output), true] : [input, false];
      }
      if (discover) return [input, false];
      const sanitized = redactText(input, known);
      return [sanitized, sanitized !== input];
    }
    if (typeof input === 'bigint' || typeof input === 'number' && Number.isInteger(input)) {
      const decimal = input.toString().replace(/^-/, '');
      if (discover && protectedValue) known.add(input.toString());
      if (!discover && (isCardNumber(decimal) || typeof input === 'number' && Math.abs(input) === 1e19)) return [hidden, true];
      return typeof input === 'bigint' ? [input.toString(), true] : [input, false];
    }
    if (input instanceof Date) return [input.toISOString(), true];
    if (!input || typeof input !== 'object') return [input, false];
    if (ancestors.has(input) || ArrayBuffer.isView(input)) return [null, true];

    ancestors.add(input);
    let changed = false;
    if (Array.isArray(input)) {
      const output = input.map(item => {
        const [sanitized, itemChanged] = visit(item, discover, protectedValue);
        changed ||= itemChanged;
        return sanitized;
      });
      ancestors.delete(input);
      return [output, changed];
    }
    const entries: [string, unknown][] = [];
    for (const [key, field] of Object.entries(input)) {
      const sensitive = isProtectedField(key);
      if (sensitive && !discover) {
        changed = true;
        continue;
      }
      const [sanitized, fieldChanged] = visit(field, discover, protectedValue || sensitive);
      const cleanKey = discover ? key : redactText(key, known);
      if (cleanKey !== key) {
        changed = true;
        continue;
      }
      changed ||= fieldChanged;
      entries.push([key, sanitized]);
    }
    ancestors.delete(input);
    return [Object.fromEntries(entries), changed];
  }

  visit(value, true);
  return visit(value, false)[0];
}

export type BrainV2PrivacyCategory =
  | 'catalog' | 'customer_contact' | 'customer_institution' | 'commercial_pricing'
  | 'inventory' | 'inquiry_feedback' | 'supplier_contact' | 'supplier_quote'
  | 'order_payment' | 'procurement' | 'fulfillment' | 'finance' | 'after_sales' | 'promotion';

export function brainV2Privacy(sensitivity: 'public' | 'business_sensitive', ...privacyCategories: BrainV2PrivacyCategory[]) {
  return { sensitivity, privacyCategories };
}
