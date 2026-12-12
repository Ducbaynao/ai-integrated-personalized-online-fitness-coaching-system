import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ChatSharePicker } from '@/features/chat/ChatSharePicker';
import { SharedSnapshotView, snapshotSummary } from '@/features/chat/SharedSnapshotView';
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
const press=async(label:string)=>act(async()=>{const node=tree.root.findAllByProps({label})[0] ?? tree.root.find(n=>n.props.accessibilityRole==='button' && n.props.accessibilityLabel?.startsWith(label) && !!n.props.onPress);node.props.onPress();});
beforeEach(()=>{jest.clearAllMocks();cache=new QueryClient({defaultOptions:{queries:{retry:false}}});(monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([template]);(contentApi.preview as jest.Mock).mockResolvedValue({snapshot,version:'source-token'});(contentApi.share as jest.Mock).mockResolvedValue({messageId:'saved'});});
afterEach(()=>{act(()=>tree?.unmount());cache.clear();});
async function mount(){await act(async()=>{tree=renderer.create(<QueryClientProvider client={cache}><ChatSharePicker target={target} recipient="Bạn tập" kind="PLAN" timezone="Asia/Ho_Chi_Minh" done={done} onSending={sending}/></QueryClientProvider>);});await act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});}
it('selects a library template without date-range inputs and previews all 30 cells',async()=>{
 await mount();expect(monthlyPlannerApi.templates).toHaveBeenCalled();
 expect(JSON.stringify(tree.toJSON())).not.toMatch(/Người nhận|dinh dưỡng riêng|Giáo án đã lưu trong Kho/);
 expect(tree.root.findAllByProps({accessibilityLabel:'Đến ngày'})).toHaveLength(0);
 expect(tree.root.findAllByProps({accessibilityLabel:'Ngày bắt đầu hoặc ngày đo'})).toHaveLength(0);
 await press(template.name);
 expect(contentApi.preview).toHaveBeenCalledWith(expect.any(Object),{kind:'PLAN',timezone:'Asia/Ho_Chi_Minh',templateId:'template',templateVersion:2});
 const days=tree.root.findAll(n=>typeof n.props.onPress==='function'&&/^shared-template-day-\d+$/.test(n.props.testID??''));
 expect(new Set(days.map(n=>n.props.testID)).size).toBe(30);
 await act(async()=>tree.root.findAllByProps({testID:'shared-template-day-30'}).find(n=>n.props.onPress)!.props.onPress());
 expect(JSON.stringify(tree.toJSON())).toContain('Cá và rau');
 const footer = tree.root.findByProps({testID:'share-actions'});
 expect(footer.findByProps({label:'Gửi lịch'})).toBeDefined();
 expect(footer.findByProps({label:'Chọn giáo án khác'})).toBeDefined();
 expect(tree.root.findByProps({testID:'share-scroll'}).findAllByProps({testID:'share-actions'})).toHaveLength(0);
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

it('includes dated templates and renders the exclusive year-crossing range without legacy cells',async()=>{
 const dated:PlannerTemplate={...template,id:'dated',name:'Khoảng ngày',templateKind:'DATED_RANGE',startDate:'2026-12-28',endExclusive:'2027-01-04',timezone:'Asia/Ho_Chi_Minh',days:{'2027-01-03':template.days['30']}};
 (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([template,dated]);
 await mount();
 expect(monthlyPlannerApi.templates).toHaveBeenCalledWith(expect.any(Object),{includeDated:true});
 (contentApi.preview as jest.Mock).mockResolvedValue({snapshot:{...snapshot,template:dated},version:'dated-token'});
 await press(dated.name);
 expect(snapshotSummary({...snapshot,template:dated})).toBe('Khoảng ngày · 28/12/2026 – 03/01/2027');
 expect(JSON.stringify(tree.toJSON())).not.toMatch(/Asia\/Ho_Chi_Minh|Chọn ngày để xem|Ngày xám|04\/01\/2027/);
 expect(JSON.stringify(tree.toJSON())).not.toContain('Chia sẻ toàn bộ 30 ngày');
 expect(tree.root.findAllByProps({testID:'shared-template-day-30'})).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'shared-template-day-2026-12-28'}).length).toBeGreaterThan(0);
 const next=tree.root.findAllByProps({testID:'shared-template-next-month'}).find(n=>n.props.onPress)!;
 await act(async()=>next.props.onPress());
 const end=tree.root.findAllByProps({testID:'shared-template-day-2027-01-03'}).find(n=>n.props.onPress)!;
 await act(async()=>end.props.onPress());
 expect(JSON.stringify(tree.toJSON())).toContain('Cá và rau');
 expect(tree.root.findAllByProps({testID:'shared-template-day-2027-01-04'}).filter(n=>n.props.onPress&&!n.props.disabled)).toHaveLength(0);
 await press('Gửi lịch');
 expect(contentApi.share).toHaveBeenCalledWith(expect.any(Object),expect.objectContaining({templateId:'dated'}),'dated-token',expect.any(String));
});
it.each([0,408,429,503])('freezes identity on uncertain status %s',async status=>{
 await mount();await press(template.name);
 (contentApi.share as jest.Mock).mockRejectedValueOnce(new ApiError(status,'temporary'));
 await press('Gửi lịch');const first=(contentApi.share as jest.Mock).mock.calls[0];
 expect(tree.root.findAllByProps({label:'Chọn giáo án khác'})).toHaveLength(0);
 await press('Thử gửi lại');expect((contentApi.share as jest.Mock).mock.calls[1].slice(1)).toEqual(first.slice(1));
});
it('refreshes the complete library on choosing another template without sending or dismissing',async()=>{
 await mount();await press(template.name);
 const other={...template,id:'other',name:'Giáo án mới',version:7};
 (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([template,other]);
 await press('Chọn giáo án khác');await act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});
 await press(other.name);
 expect(contentApi.preview).toHaveBeenLastCalledWith(expect.any(Object),expect.objectContaining({templateId:'other',templateVersion:7}));
 expect(contentApi.share).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();
});

it('distinguishes an empty shareable library from a failed read and offers the existing library route',async()=>{
 (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([]);await mount();
 expect(tree.root.findAllByProps({label:'Mở Kho giáo án'}).length).toBeGreaterThan(0);
 act(()=>tree.unmount());cache.clear();
 (monthlyPlannerApi.templates as jest.Mock).mockRejectedValue(new ApiError(503,'offline'));await mount();
 expect(tree.root.findAllByProps({label:'Mở Kho giáo án'})).toHaveLength(0);
 expect(tree.root.findAllByProps({label:'Tải lại kho giáo án'}).length).toBeGreaterThan(0);
});
it('conceals the preview and stops sending on authority denial',async()=>{
 await mount();await press(template.name);
 (contentApi.share as jest.Mock).mockRejectedValue(new ApiError(403,'denied'));await press('Gửi lịch');
 expect(tree.root.findAllByProps({testID:'shared-template-calendar'})).toHaveLength(0);
 expect(tree.root.findAllByProps({label:'Thử gửi lại'})).toHaveLength(0);
 expect(done).not.toHaveBeenCalled();
});
