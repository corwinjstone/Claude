import { Profile } from '@/features/agent/Profile';
import { getProfile } from '@/features/agent/server';

export const metadata = { title: 'My profile' };

// The agent's public profile: what sellers see when they compare offers.
export default function Page() {
  return <Profile p={getProfile()} />;
}
