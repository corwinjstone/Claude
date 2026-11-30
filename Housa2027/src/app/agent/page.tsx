import { Feed } from '@/features/agent/Feed';
import { getMe, getRequests } from '@/features/agent/server';
import { db } from '@/lib/data';

export const metadata = { title: 'Requests' };

// Screen 3a: the agent's request feed, at stage 1.
export default function Page() {
  return <Feed me={getMe()} rules={db.fairShare} requests={getRequests()} />;
}
