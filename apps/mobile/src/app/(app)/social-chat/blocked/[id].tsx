import { useLocalSearchParams } from 'expo-router';
import { RestrictedConversationScreen } from '@/features/chat/MessengerScreen';

export default function RestrictedConversationRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RestrictedConversationScreen id={id} />;
}
