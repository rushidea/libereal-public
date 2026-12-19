import { redirect } from 'next/navigation';

export default function ArchivedInquiriesRedirectPage() {
  redirect('/admin/inquiries?tab=archived');
}
