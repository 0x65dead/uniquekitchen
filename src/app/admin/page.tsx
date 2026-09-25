import { redirect } from 'next/navigation';

/** The desk has one surface so far. When it has more, this becomes a landing. */
export default function AdminIndex() {
  redirect('/admin/orders');
}
