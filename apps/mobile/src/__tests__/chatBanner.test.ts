import { needsConnectionRefresh, incoming, destination, bannerPath } from '@/features/chat/chatBannerState';
import type { ChatNotification } from '@/services/chatApi';

const schedule = {
  id:'notice', relatedEntityType:'WORKOUT_SCHEDULE_PROPOSAL', relatedEntityId:'plan',
  coachingPeriodId:'period', eventType:'WORKOUT_SCHEDULE_PROPOSAL_PENDING',
  createdAt:new Date(5000).toISOString(), readAt:null,
} as ChatNotification;

it('queues a new schedule once, including a send during startup, and targets the exact proposal',()=>{
  const seen = new Set<string>();
  const cursor = {};
  const path = '/workout-schedule-proposals/plan';
  expect(destination(schedule)).toBe(path);
  expect(incoming([schedule],seen,'me','/personalize',false,cursor,4900)).toEqual(['notice']);
  expect(incoming([schedule],seen,'me','/personalize',true,cursor)).toEqual([]);
  expect(incoming([schedule],new Set(),'me','/',false,{},5100)).toEqual([]);
  expect(incoming([schedule],new Set(),'me',path,true)).toEqual([]);
  expect(incoming([schedule, {...schedule,id:'read',readAt:'now'}, {...schedule,id:'empty',relatedEntityId:null},
    {...schedule,id:'withdrawn',eventType:'WORKOUT_SCHEDULE_PROPOSAL_WITHDRAWN'},
    {...schedule,id:'coach',eventType:'WORKOUT_SCHEDULE_PROPOSAL_ACCEPTED'}],
    new Set(),'me','/personalize',true)).toEqual(['notice']);
});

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

it('keeps new connection notices during bootstrap, suppresses old ones and deduplicates hints',()=>{
  const started=Date.now(), seen=new Set<string>();
  const notice={id:'a',relatedEntityType:'COACHING_REQUEST',relatedEntityId:'request',eventType:'COACHING_REQUEST_PENDING',createdAt:new Date(started+1).toISOString()} as ChatNotification;
  const rows=[notice,{...notice,id:'old',createdAt:new Date(started-1).toISOString()}];
  expect(incoming(rows,seen,'me','/',false,{},started)).toEqual(['a']);
  expect(incoming(rows,seen,'me','/',true)).toEqual([]);
  expect(destination(notice)).toEqual('/messages?invitation=request&invitationType=coaching');
  expect(incoming([{...notice,id:'ok',eventType:'COACHING_REQUEST_ACTIVE'}],seen,'me','/',true)).toEqual(['ok']);
});

it('uses an unseen inbox transition as a fallback before the pending-list timer fires',()=>{
  const notice = {id:'a',relatedEntityType:'COACHING_REQUEST',relatedEntityId:'request',
    eventType:'COACHING_REQUEST_PENDING',createdAt:new Date(3000).toISOString()} as ChatNotification;
  const seen = new Set<string>();
  expect(needsConnectionRefresh([notice],seen,false,4000)).toBe(false);
  expect(needsConnectionRefresh([notice],seen,false,2000)).toBe(true);
  expect(needsConnectionRefresh([{...notice,eventType:'COACHING_REQUEST_ACTIVE'}],seen,true,4000)).toBe(true);
  expect(needsConnectionRefresh([{...notice,eventType:'COACHING_REQUEST_WITHDRAWN'}],seen,true,4000)).toBe(true);
  expect(needsConnectionRefresh(history,seen,true,0)).toBe(false);
  incoming([notice],seen,'student','/messages',true);
  expect(needsConnectionRefresh([notice],seen,true,2000)).toBe(false);
});
