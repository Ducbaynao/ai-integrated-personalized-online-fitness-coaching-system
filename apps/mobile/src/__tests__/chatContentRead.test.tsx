import React from 'react';
import renderer,{act} from 'react-test-renderer';
import {ChatContentCard} from '@/features/chat/ChatContentCard';
import {contentApi} from '@/services/chatContentApi';
import {saveMedia,releaseLocal} from '@/features/chat/chatMediaFiles';
import {ApiError} from '@/services/apiClient';
jest.mock('expo-router',()=>({useFocusEffect:(fn:()=>void)=>jest.requireActual('react').useEffect(fn,[fn])}));
jest.mock('@/services/chatContentApi',()=>({contentApi:{detail:jest.fn(),bytes:jest.fn(),revoke:jest.fn(),media:jest.fn()}}));
jest.mock('@/features/chat/chatMediaFiles',()=>({localCopy:jest.fn(()=>'file:///cache/read.png'),releaseLocal:jest.fn(),playLocal:jest.fn(),saveMedia:jest.fn()}));
let tree:renderer.ReactTestRenderer;let live=true;
const target={channel:'SOCIAL' as const,thread:'t',live:()=>live};
const d={kind:'PHOTO',mime:'image/png',sharedAt:'2026-12-03T03:00:00Z',durationMs:null,snapshot:null};
const button=(name:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===name&&typeof n.props.onPress==='function')[0];
async function press(name:string){await act(async()=>{button(name).props.onPress();});}
beforeEach(()=>{jest.clearAllMocks();live=true;(contentApi.detail as jest.Mock).mockResolvedValue(d);(contentApi.bytes as jest.Mock).mockResolvedValue(new Uint8Array([1,2]));});
afterEach(()=>{act(()=>tree?.unmount());});
function mount(){act(()=>{tree=renderer.create(<ChatContentCard target={target} id="m" kind="PHOTO" mine={false} onChange={jest.fn()}/>);});}
it('opens on demand and retries a failed binary read without creating another send',async()=>{
 mount();expect(contentApi.bytes).not.toHaveBeenCalled();
 (contentApi.bytes as jest.Mock).mockRejectedValueOnce(new ApiError(503,'unavailable'));
 await press('Mở ảnh đã nhận');expect(JSON.stringify(tree.toJSON())).toContain('tạm thời');
 await press('Thử tải lại');expect(JSON.stringify(tree.toJSON())).toContain('Ảnh trong cuộc trò chuyện');
 expect(contentApi.media).not.toHaveBeenCalled();
});
it('downloads a new authorized copy with response MIME, leaving viewer resource owned by its lifecycle',async()=>{
 mount();await press('Mở ảnh đã nhận');await press('Tải ảnh');
 expect(contentApi.detail).toHaveBeenCalledTimes(2);expect(contentApi.bytes).toHaveBeenCalledTimes(2);
 expect(saveMedia).toHaveBeenCalledWith(new Uint8Array([1,2]),'image/png','m',expect.any(Function));
 expect(releaseLocal).not.toHaveBeenCalled();expect(contentApi.media).not.toHaveBeenCalled();
});
it('does not save a binary resolved after the viewer closes',async()=>{
 mount();await press('Mở ảnh đã nhận');
 let finish!:(bytes:Uint8Array)=>void;(contentApi.bytes as jest.Mock).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 await press('Tải ảnh');await press('Đóng Ảnh');
 await act(async()=>{finish(new Uint8Array([3]));});
 expect(saveMedia).not.toHaveBeenCalled();expect(releaseLocal).toHaveBeenCalled();
});

it('an old failed save cannot overwrite a reopened viewer or keep the new viewer busy',async()=>{
 mount();await press('Mở ảnh đã nhận');
 let fail!:(error:Error)=>void;(contentApi.bytes as jest.Mock).mockImplementationOnce(()=>new Promise((_resolve,reject)=>{fail=reject;}));
 await press('Tải ảnh');await press('Đóng Ảnh');await press('Mở ảnh đã nhận');
 await act(async()=>{fail(new Error('old network response'));});
 expect(JSON.stringify(tree.toJSON())).not.toContain('Chưa tải xuống được');
 expect(button('Tải ảnh').props.disabled).not.toBe(true);
});

it('keeps a sent library plan compact and opens its calendar only on tap',async()=>{
 (contentApi.detail as jest.Mock).mockResolvedValue({kind:'PLAN',mime:null,sharedAt:d.sharedAt,durationMs:null,snapshot:{kind:'PLAN',timezone:'Asia/Ho_Chi_Minh',sections:[],version:3,template:{id:'library-template',name:'Giáo án 30 ngày',version:1,days:{}}}});
 await act(async()=>{tree=renderer.create(<ChatContentCard target={target} id="plan-message" kind="PLAN" mine={false} onChange={jest.fn()}/>);});
 expect(tree.root.findAllByProps({testID:'shared-template-calendar'})).toHaveLength(0);
 await press('Xem lịch');
 expect(tree.root.findAllByProps({testID:'shared-template-calendar'}).filter(node=>typeof node.type!=='function')).toHaveLength(1);
 expect(JSON.stringify(tree.toJSON())).not.toContain('Kế hoạch · 30 ngày');
 expect(JSON.stringify(tree.toJSON())).not.toContain('Chia sẻ lúc');
 await press('Đóng Giáo án được chia sẻ');
 expect(tree.root.findAllByProps({testID:'shared-template-calendar'})).toHaveLength(0);
 expect(button('Xem lịch')).toBeDefined();
 expect(contentApi.bytes).not.toHaveBeenCalled();
});
