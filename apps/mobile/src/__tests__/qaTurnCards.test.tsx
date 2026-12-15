import React from 'react';
import renderer from 'react-test-renderer';
import { QaPendingStatus, QaTurnCards, useQaCards, type QaCards } from '@/features/chatbot/QaPlanner';
import { qaRequest } from '@/services/agentQa';

jest.mock('@/services/agentQa',()=>({qaRequest:jest.fn(),qaJobsEnabled:true,observeQaJob:()=>()=>{}}));
jest.mock('expo-router',()=>({useRouter:()=>({})}));
jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'test'}})}));
const data:QaCards={cards:[{turnId:'created',draftId:'a',revision:1,presentation:'PLAN_READY'}],
 drafts:{a:{id:'a',phase:'DRAFT_READY',name:'Tăng cơ',start:'2026-12-14',revision:1,showCard:false,
 days:{'2026-12-14':{title:'Buổi 1',workoutTime:'19:00',exercises:[],meals:[]}}}}};
const callbacks={confirm:jest.fn(),edit:jest.fn(),onChanged:jest.fn()};

beforeEach(()=>jest.clearAllMocks());

it('keeps the plan card on its creation turn and renders no card on a knowledge turn without extra network requests',async()=>{
 let view!:renderer.ReactTestRenderer;
 await renderer.act(async()=>{view=renderer.create(<>
  <QaTurnCards chat="chat" turnId="created" data={data} {...callbacks}/>
  <QaTurnCards chat="chat" turnId="knowledge" data={data} {...callbacks}/>
 </>);});
 expect(view.root.findAll(node=>typeof node.type==='string' && node.props.accessibilityLabel==='Xem giáo án')).toHaveLength(1);
 expect(qaRequest).not.toHaveBeenCalled();
 expect(JSON.stringify(view.toJSON())).toContain('14/12/2026');
 renderer.act(()=>view.unmount());
});

it('shows a superseded card read-only, and cannot save or edit through its old revision',async()=>{
 let view!:renderer.ReactTestRenderer;
 const changed={...data,drafts:{a:{...data.drafts.a,revision:2}}};
 await renderer.act(async()=>{view=renderer.create(<QaTurnCards chat="chat" turnId="created" data={changed} {...callbacks}/>);});
 expect(view.root.findAllByProps({accessibilityLabel:'Lưu vào kho'})).toHaveLength(0);
 expect(view.root.findAllByProps({accessibilityLabel:'Chỉnh sửa'})).toHaveLength(0);
 expect(view.root.findAll(node=>typeof node.type==='string' && node.props.accessibilityLabel==='Xem giáo án')).toHaveLength(1);
 renderer.act(()=>view.unmount());
});

it('loads cards in one batch, retains them during processing, and isolates a new conversation',async()=>{
 (qaRequest as jest.Mock).mockResolvedValue(data);
 let current:ReturnType<typeof useQaCards>|undefined;
 function Harness({chat,enabled=true}:{chat:string;enabled?:boolean}){
   current=useQaCards(chat,'same-turns',enabled);return null;
 }
 let view!:renderer.ReactTestRenderer;
 await renderer.act(async()=>{view=renderer.create(<Harness chat="one"/>);});
 expect(qaRequest).toHaveBeenCalledTimes(1);
 expect(current?.data.cards).toHaveLength(1);
 await renderer.act(async()=>{view.update(<Harness chat="one" enabled={false}/>);});
 expect(current?.data.cards).toHaveLength(1);
 await renderer.act(async()=>{view.update(<Harness chat="two" enabled={false}/>);});
 expect(current?.data.cards).toHaveLength(0);
 renderer.act(()=>view.unmount());
});

it('keeps an immutable card snapshot when a new pending action has the same revision',async()=>{
 let view!:renderer.ReactTestRenderer;
 const snapshot={...data.drafts.a};
 const pending={...data,cards:[{...data.cards[0],snapshot}],drafts:{a:{...data.drafts.a,pending:{kind:'ADD_MEALS'}}}};
 await renderer.act(async()=>{view=renderer.create(<QaTurnCards chat="chat" turnId="created" data={pending} {...callbacks}/>);});
 expect(JSON.stringify(view.toJSON())).not.toContain('Đề xuất tại lượt này');
 renderer.act(()=>view.unmount());
});

it('renders the current resize separately and locks older views of the same revision',async()=>{
 const active={...data.drafts.a,pending:{kind:'RESIZE_PLAN',targetDays:90,prompt:'Giữ 7 ngày. Thêm 83 ngày.'}};
 const cards={drafts:{a:active},activeDraftId:'a',cards:[...data.cards,{...data.cards[0],turnId:'view'}]};
 let view!:renderer.ReactTestRenderer;
 await renderer.act(async()=>{view=renderer.create(<>
  <QaTurnCards chat="chat" turnId="created" data={cards} {...callbacks}/>
  <QaPendingStatus data={cards} view={jest.fn()} cancel={jest.fn()} proceed={jest.fn()}/>
 </>);});
 expect(JSON.stringify(view.toJSON())).toContain('Thêm 83 ngày');
 expect(view.root.findAllByProps({accessibilityLabel:'Lưu vào kho'})).toHaveLength(0);
 expect(qaRequest).not.toHaveBeenCalled();
 renderer.act(()=>view.unmount());
});
