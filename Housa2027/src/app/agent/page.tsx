import { Feed } from '@/features/agent/Feed';
import { getMe, getPlaces, getRequests, getZips } from '@/features/agent/server';
import { db } from '@/lib/data';

export const metadata = { title: 'Requests' };

// Screen 3a: the agent's request feed, at stage 1.
export default function Page() {
  return <Feed me={getMe()} rules={db.fairShare} requests={getRequests()} places={getPlaces()} zips={getZips()} />;
}
