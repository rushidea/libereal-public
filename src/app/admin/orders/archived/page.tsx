import { redirect } from 'next/navigation';

export default function ArchivedOrdersRedirectPage() {
  redirect('/admin/orders?tab=archived');
}
