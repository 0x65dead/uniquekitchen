/**
 * Partial masking for identifiers shown back to their owner.
 *
 * The account page prints the address the customer signed in with, which is
 * how they confirm they are looking at the right account. Printing all of it
 * is unnecessary to serve that purpose: the page is read in markets, on buses
 * and over a shoulder, and it ends up in screenshots sent to support. Enough
 * of the local part to recognise, plus the domain — which is the part people
 * actually use to tell two of their own addresses apart — is the whole job.
 *
 * This is presentation, never a security control. The full address is one
 * query away for anybody holding the session, and nothing here should be
 * mistaken for redaction of data the viewer is not entitled to.
 */

/** The character used for every hidden position. Not an ASCII asterisk: the
 *  bullet sits on the text baseline and does not read as a footnote marker. */
const DOT = '•';

/**
 * `adebayo.okonkwo@gmail.com` → `ade••••@gmail.com`.
 *
 * Rules, in the order they matter:
 *  - Anything that is not an address with a local part and a domain is
 *    returned unchanged. A caller handed a malformed value should see the
 *    malformed value, not a confident-looking mask of it.
 *  - At most three leading characters are kept, and never more than half a
 *    short local part — `al@x.com` masks to `a•@x.com` rather than showing
 *    the whole thing back.
 *  - The run of bullets is capped, so a 60-character local part does not
 *    produce a line that wraps three times on a phone.
 */
export function maskEmail(email: string): string {
  const value = email.trim();
  const at = value.lastIndexOf('@');
  // No local part, no domain, or an `@` at either end: not something to mask.
  if (at <= 0 || at === value.length - 1) return value;

  const local = value.slice(0, at);
  const domain = value.slice(at);

  const keep = Math.max(1, Math.min(3, Math.floor(local.length / 2)));
  const hidden = Math.min(4, Math.max(1, local.length - keep));

  return `${local.slice(0, keep)}${DOT.repeat(hidden)}${domain}`;
}

/**
 * `+234 803 555 0114` → `+••• ••• ••• 0114`, keeping the
 * last four digits, the leading `+` and the original spacing.
 *
 * The last four are what a courier reads back over the phone, so they are the
 * part worth showing. Non-digits are left alone: masking the separators as
 * well turns a recognisable Nigerian number into an unreadable block.
 */
export function maskPhone(phone: string): string {
  const value = phone.trim();
  const digits = value.replace(/\D/g, '');
  if (digits.length <= 4) return value;

  let remaining = digits.length - 4;
  return [...value]
    .map((character) => {
      if (!/\d/.test(character) || remaining <= 0) return character;
      remaining -= 1;
      return DOT;
    })
    .join('');
}
