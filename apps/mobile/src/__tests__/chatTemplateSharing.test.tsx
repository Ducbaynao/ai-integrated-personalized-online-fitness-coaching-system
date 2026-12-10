import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ChatSharePicker } from '@/features/chat/ChatSharePicker';
import { SharedSnapshotView } from '@/features/chat/SharedSnapshotView';
import { contentApi, type Snapshot } from '@/services/chatContentApi';
import { monthlyPlannerApi, type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { ApiError } from '@/services/apiClient';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'owner'}})}));
jest.mock('@/services/monthlyPlannerApi',()=>({monthlyPlannerApi:{templates:jest.fn()}}));
jest.mock('@/services/chatContentApi',()=>({contentApi:{preview:jest.fn(),share:jest.fn()}}));
const template:PlannerTemplate={id:'template',name:'Giáo án trong kho',version:2,days:{'30':{title:'Ngày cuối',workoutTime:'',exercises:[],meals:[{name:'Bữa tối',food:'Cá và rau',time:'19:00',kcal:'600'}]}}};
const snapshot:Snapshot={kind:'PLAN',timezone:'Asia/Ho_Chi_Minh',version:3,sections:[],template};
const target={channel:'SOCIAL' as const,thread:'thread',live:()=>true};
let tree:renderer.ReactTestRenderer;let cache:QueryClient;const done=jest.fn();const sending=jest.fn();
const press=async(label:string)=>act(async()=>{tree.root.findByProps({label}).props.onPress();});
beforeEach(()=>{jest.clearAllMocks();cache=new QueryClient({defaultOptions:{queries:{retry:false}}});(monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([template]);(contentApi.preview as jest.Mock).mockResolvedValue({snapshot,version:'source-token'});(contentApi.share as jest.Mock).mockResolvedValue({messageId:'saved'});});
afterEach(()=>{act(()=>tree?.unmount());cache.clear();});
async function mount(){await act(async()=>{tree=renderer.create(<QueryClientProvider client={cache}><ChatSharePicker target={target} recipient="Bạn tập" kind="PLAN" timezone="Asia/Ho_Chi_Minh" done={done} onSending={sending}/></QueryClientProvider>);});await act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});}
it('selects a library template without date-range inputs and previews all 30 cells',async()=>{
 await mount();expect(monthlyPlannerApi.templates).toHaveBeenCalled();
 expect(tree.root.findAllByProps({accessibilityLabel:'Đến ngày'})).toHaveLength(0);
 expect(tree.root.findAllByProps({accessibilityLabel:'Ngày bắt đầu hoặc ngày đo'})).toHaveLength(0);
 await press(template.name);
 expect(contentApi.preview).toHaveBeenCalledWith(expect.any(Object),{kind:'PLAN',timezone:'Asia/Ho_Chi_Minh',templateId:'template',templateVersion:2});
 const days=tree.root.findAll(n=>typeof n.props.onPress==='function'&&/^shared-template-day-\d+$/.test(n.props.testID??''));
 expect(new Set(days.map(n=>n.props.testID)).size).toBe(30);
 await act(async()=>tree.root.findAllByProps({testID:'shared-template-day-30'}).find(n=>n.props.onPress)!.props.onPress());
 expect(JSON.stringify(tree.toJSON())).toContain('Cá và rau');
 await press('Gửi lịch');expect(contentApi.share).toHaveBeenCalledWith(expect.any(Object),expect.objectContaining({templateId:'template'}),'source-token',expect.any(String));expect(done).toHaveBeenCalledTimes(1);
});
it('retries an uncertain send with the same frozen source and command key',async()=>{
 await mount();await press(template.name);(contentApi.share as jest.Mock).mockRejectedValueOnce(new Error('response lost'));
 await press('Gửi lịch');const first=(contentApi.share as jest.Mock).mock.calls[0];
 expect(tree.root.findAllByProps({label:'Chọn giáo án khác'})).toHaveLength(0);
 await press('Thử gửi lại');expect((contentApi.share as jest.Mock).mock.calls[1].slice(1)).toEqual(first.slice(1));
});
it('discards a stale preview and reloads the library on source conflict',async()=>{
 await mount();await press(template.name);(contentApi.share as jest.Mock).mockRejectedValueOnce(new ApiError(409,'source changed'));
 await press('Gửi lịch');expect(tree.root.findAllByProps({label:'Gửi lịch'})).toHaveLength(0);expect(done).not.toHaveBeenCalled();
 expect(monthlyPlannerApi.templates).toHaveBeenCalledTimes(2);
});
it('renders a saved template snapshot without reading the owner library',()=>{
 act(()=>{tree=renderer.create(<SharedSnapshotView snapshot={snapshot}/>);});
 expect(tree.root.findAllByProps({testID:'shared-template-day-30'}).length).toBeGreaterThan(0);
 expect(monthlyPlannerApi.templates).not.toHaveBeenCalled();
});

it('returns to the library repeatedly without closing the share flow or losing the recipient', async () => {
 await mount();
 for (let i = 0; i < 4; i++) {
  await press(template.name);
  await press('Chọn giáo án khác');
  expect(tree.root.findAllByProps({label:template.name}).length).toBeGreaterThan(0);
  expect(done).not.toHaveBeenCalled();
 }
 await press(template.name); await press('Gửi lịch'); expect(done).toHaveBeenCalledTimes(1);
});
it.each([false, true])('preserves list/preview through 60 seconds of background refresh (preview=%s)', async preview => {
 await mount(); if (preview) await press(template.name);
 jest.useFakeTimers();
 try {
  const timer = setInterval(() => { void cache.invalidateQueries({queryKey:['chat-share-templates']}); }, 15000);
  for (let i=0;i<4;i++) await act(async()=>{await jest.advanceTimersByTimeAsync(15000);});
  clearInterval(timer);
  expect(tree.root.findAllByProps({label:preview?'Gửi lịch':template.name}).length).toBeGreaterThan(0);
  expect(done).not.toHaveBeenCalled();
 } finally { jest.useRealTimers(); }
});

it.each([0, 408, 429, 503])('keeps the frozen payload and command when a send outcome is uncertain (%i)', async status => {
 await mount(); await press(template.name);
 (contentApi.share as jest.Mock).mockRejectedValueOnce(new ApiError(status,'temporary'));
 await press('Gửi lịch'); const first=(contentApi.share as jest.Mock).mock.calls[0];
 expect(tree.root.findAllByProps({label:'Chọn giáo án khác'})).toHaveLength(0);
 await press('Thử gửi lại'); expect((contentApi.share as jest.Mock).mock.calls[1].slice(1)).toEqual(first.slice(1));
});
