import { Redirect } from 'expo-router';

/** Legacy inbox URL shares the canonical five-tab presentation. Detail/new routes stay distinct. */
export default function ChatInboxRoute() {
  return <Redirect href="/messages" />;
}
