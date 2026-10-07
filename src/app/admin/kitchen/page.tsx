import { requireStaff } from '@/server/session';
import { query } from '@/lib/db';
import { updateKitchenStatusAction } from '@/app/_actions/admin-kitchen';
import { formatNaira } from '@/lib/money';
import type { KitchenStatus } from '@/lib/order-state';

export const dynamic = 'force-dynamic';

const STATUSES = [
  'NEW',
  'CONTACTED',
  'MEASURING',
  'DESIGNING',
  'QUOTED',
  'NEGOTIATING',
  'APPROVED',
  'IN_PRODUCTION',
  'INSTALLATION',
  'COMPLETED',
  'CANCELLED',
] as const;

export default async function AdminKitchen() {
  await requireStaff();
  const rows = await query<{
    id: string;
    reference: string;
    contact_name: string;
    contact_phone: string;
    contact_email: string | null;
    layout: string;
    status: KitchenStatus;
    quote_kobo: string | null;
    created_at: Date;
    account_email: string | null;
  }>(
    `SELECT k.id, k.reference, k.contact_name, k.contact_phone, k.contact_email,
            k.layout, k.status, k.quote_kobo::text AS quote_kobo, k.created_at,
            u.email::text AS account_email
       FROM kitchen_requests k
       LEFT JOIN users u ON u.id = k.user_id
      ORDER BY k.created_at DESC
      LIMIT 200`,
  );

  return (
    <div className="uk-container uk-container--wide">
      <p className="uk-eyebrow">Admin</p>
      <h1>Kitchen requests</h1>
      <p className="uk-lede">
        Move enquiries through the measured-design workflow. Quotes and internal notes are recorded
        with the request and every change is audited.
      </p>
      <div className="uk-card" style={{ padding: '1rem', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 980 }}>
          <thead>
            <tr>
              <th align="left">Reference</th>
              <th align="left">Customer</th>
              <th align="left">Contact</th>
              <th align="left">Status</th>
              <th align="left">Quote</th>
              <th align="left">Created</th>
              <th align="left">Update</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.reference}</td>
                <td>{row.contact_name}</td>
                <td>
                  {row.contact_phone}
                  <br />
                  {row.contact_email ?? row.account_email ?? '—'}
                </td>
                <td>{row.status}</td>
                <td>{row.quote_kobo === null ? '—' : formatNaira(Number(row.quote_kobo))}</td>
                <td>{new Date(row.created_at).toLocaleString('en-NG')}</td>
                <td>
                  <form action={updateKitchenStatusAction} style={{ display: 'grid', gap: '.4rem' }}>
                    <input type="hidden" name="id" value={row.id} />
                    <select name="status" defaultValue={row.status}>
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                    <input
                      name="quoteNaira"
                      inputMode="decimal"
                      placeholder={row.quote_kobo === null ? 'Quote in ₦' : String(Number(row.quote_kobo) / 100)}
                      aria-label={`Quote for ${row.reference} in naira`}
                    />
                    <input name="note" maxLength={2000} placeholder="Internal note (optional)" />
                    <button type="submit">Save update</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
