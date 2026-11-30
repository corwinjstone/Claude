import { notFound } from 'next/navigation';
import { RequestDetail } from '@/features/agent/RequestDetail';
import { getMe, getRequests } from '@/features/agent/server';
import { db } from '@/lib/data';

export const metadata = { title: 'Request' };
export const dynamicParams = false;
export function generateStaticParams() {
  return getRequests().map((r) => ({ id: r.id }));
}

// Screens 3b and 3c: one request, the attribution gate and the bid form.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = getRequests().find((x) => x.id === id);
  if (!r) notFound();
  return <RequestDetail me={getMe()} rules={db.fairShare} r={r} />;
}
