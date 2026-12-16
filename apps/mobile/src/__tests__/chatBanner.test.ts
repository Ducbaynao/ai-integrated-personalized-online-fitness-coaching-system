import { incoming, destination, bannerPath } from '@/features/chat/chatBannerState';
import type { ChatNotification } from '@/services/chatApi';

it('seeds old notices and consumes each incoming id once across focus, reads and reconnects', () => {
  const seen = new Set<string>();
  const row = {id:'old', eventType:'CHAT_MESSAGE', chat:{conversationId:'b',channel:'SOCIAL',senderId:'peer',unread:true}} as ChatNotification;
  expect(incoming([row], seen, 'me', '', false)).toEqual([]);
  const batch = [row, {...row,id:'new'}, {...row,id:'read',readAt:'now'}, {...row,id:'self',chat:{...row.chat!,senderId:'me'}},
    {...row,id:'active',chat:{...row.chat!,conversationId:'a'}}, {...row,id:'removed',chat:null}, {...row,id:'proposal',eventType:'WORKOUT_SCHEDULE_PROPOSAL'}];
  expect(incoming(batch, seen, 'me', '/social-chat/a', true)).toEqual(['new']);
  expect(incoming(batch, seen, 'me', '', true)).toEqual([]);
  expect(destination({...row,chat:{...row.chat!,channel:'COACHING'}})).toBe('/chat/b');
});

const history=Array.from({length:21},(_,i)=>({id:'old'+(i+1),eventType:'CHAT_MESSAGE',readAt:null,createdAt:new Date(Date.now()-(i+1)*60000).toISOString(),chat:{channel:'COACHING',unread:true,senderId:'peer',conversationId:'thread'}})) as ChatNotification[];
it('reading an unrelated notification should not replay older messages',()=>{
 const seen=new Set<string>(); const cursor={};
 expect(incoming(history.slice(0,20),seen,'self','/',false,cursor)).toEqual([]);
 expect(incoming(history.slice(1),seen,'self','/',true,cursor)).toEqual([]);
});
it('already displaying thread via period lookup on /chat/new should suppress its own banner',()=>{
 expect(incoming(history.slice(0,1),new Set(),'self',bannerPath('/chat/new','','thread'),true)).toEqual([]);
});
