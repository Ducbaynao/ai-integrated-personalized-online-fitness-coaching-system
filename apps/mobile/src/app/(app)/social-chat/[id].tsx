import { useLocalSearchParams } from 'expo-router';
import { SocialConversationScreen } from '@/features/chat/MessengerScreen';
export default function SocialChatRoute() { const { id } = useLocalSearchParams<{ id: string }>(); return <SocialConversationScreen id={id} />; }
