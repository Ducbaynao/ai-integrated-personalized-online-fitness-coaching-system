import { ApiError } from '@/types/auth';

// Replaced by Expo only in the dedicated development bundle.
const mode = process.env.EXPO_PUBLIC_CHATGIHIHI_QA;
export const agentQa = __DEV__ && (mode === 'usb-v1' || mode === 'wifi-v1');
const wifiHost: string = process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST ?? '';
const validHost = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(wifiHost)
  && wifiHost.split('.').length === 4
  && wifiHost.split('.').every(part => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
const host = mode === 'wifi-v1' ? (validHost ? wifiHost : '') : '127.0.0.1';
export const liveQa = agentQa && mode === 'wifi-v1' && (process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '500' || process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '900' || process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1200' || process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1500' || process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1800');
export const qaJobsEnabled = liveQa || agentQa && mode === 'wifi-v1' && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '300';
const alternate = mode === 'wifi-v1' && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '200';
export const qaStore = mode === 'wifi-v1' ? 'chatgihihi.qa.wifi.v1.' + host + (liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1800' ? '.live-f' : liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1500' ? '.live-semantic' : liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1200' ? '.live-pending' : liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '900' ? '.live-confirmation' : liveQa ? '.live' : qaJobsEnabled ? '.blocks' : alternate ? '.alt' : '') : 'chatgihihi.qa.usb.v1';
const origin = 'http://' + host + (liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1800' ? ':19880' : liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1500' ? ':19580' : liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '1200' ? ':19280' : liveQa && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '900' ? ':18980' : liveQa ? ':18580' : qaJobsEnabled ? ':18380' : alternate ? ':18280' : ':18080');
const id = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const read = new RegExp('^/ai/conversations(?:/'+id+')?(?:\\?(?:cursor=[^&#]*&?)?(?:limit=\\d+)?)?$');
const post = new RegExp('^/ai/conversations(?:/'+id+'/turns(?:/'+id+'/cancel)?)?$');

export type Ticket = { actor:string; expires:number; bearer:string };
export function parseTicket(raw:string):Ticket {
  if (!agentQa || raw.length>1800 || !raw.startsWith('CHATQA1:')) throw new ApiError(401,'QA');
  const {actor,expires,bearer}=JSON.parse(raw.slice(8));
  if (typeof actor!=='string' || !new RegExp('^'+id+'$').test(actor) ||
      !Number.isSafeInteger(expires) || expires<=Date.now() || expires>Date.now()+610000 ||
      typeof bearer!=='string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(bearer)) throw new ApiError(401,'QA');
  return {actor,expires,bearer};
}
type Options = {method?:string;body?:unknown;signal?:AbortSignal|null;shouldContinue?:()=>boolean};
let current:Ticket|undefined;
let expired:()=>void = ()=>{};
export function bindQa(ticket:Ticket|undefined, onExpired:()=>void=()=>{}) {
  versions.clear();
  current=ticket;
  expired=onExpired;
}
function aborted(){return Object.assign(new Error('Cancelled'),{name:'AbortError'});}
async function call<T>(ticket:Ticket, path:string, options:Options):Promise<T>{
  if(!agentQa || !host || ticket.expires<=Date.now()) throw new ApiError(401,'QA');
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  const timer=setTimeout(cancel,15000);
  options.signal?.addEventListener('abort',cancel);
  try{
    if(options.signal?.aborted || options.shouldContinue?.()===false)throw aborted();
    const response=await fetch(origin+path,{
      method:options.method??'GET',signal:controller.signal,credentials:'omit',redirect:'error',
      headers:{Authorization:'Bearer '+ticket.bearer,'Content-Type':'application/json'},
      body:options.body===undefined?undefined:JSON.stringify(options.body),
    });
    if(!response.ok)throw new ApiError(response.status,'QA');
    const result=response.status===204?undefined:await response.json();
    if(options.signal?.aborted || options.shouldContinue?.()===false)throw aborted();
    return result as T;
  }catch(error){
    if(error instanceof ApiError)throw error;
    if(options.signal?.aborted || options.shouldContinue?.()===false)throw aborted();
    throw new ApiError(controller.signal.aborted?504:0,'QA');
  }finally{
    clearTimeout(timer);
    options.signal?.removeEventListener('abort',cancel);
  }
}
export const verifyQa=(ticket:Ticket)=>call<void>(ticket,'/qa/session',{});
export const revokeQa=(ticket:Ticket)=>call<void>(ticket,'/qa/session/logout',{method:'POST'});
export async function qaRequest<T>(path:string,options:Options={}):Promise<T>{
  const ticket=current;
  if(!ticket || !agentQa)throw new ApiError(401,'QA');
  const method=options.method??'GET';
  const plan = '/ai/qa-plans/'+id;
  const template='/planner/templates/'+id;
  const permitted=method==='GET' && new RegExp('^(?:'+plan+'(?:/cards)?|/planner/(?:templates[?]includeDated=true|active-selection|months/[0-9]{4}-[0-9]{2}))$').test(path)
    || method==='PUT' && new RegExp('^'+template+'$').test(path)
    || method==='POST' && new RegExp('^(?:'+plan+'/(?:save|select)|'+template+'/apply-range)$').test(path);
  if(!permitted&&!(method==='GET'&&read.test(path))&&!(method==='POST'&&post.test(path)))throw new ApiError(403,'QA');
  if(!permitted&&method==='POST'){
    const data=(path.endsWith('/cancel') ? options.body ?? {} : options.body) as Record<string,unknown>|undefined;
    const allowed=path==='/ai/conversations'?['actorRole','title']:path.endsWith('/cancel')?[]:['message','operationKey','turnId'];
    if(!data || Object.keys(data).some(k=>!allowed.includes(k)) ||
       (path==='/ai/conversations' && data.actorRole!=='STUDENT')) throw new ApiError(403,'QA');
  }
  try{
    if(qaJobsEnabled && method==='POST' && path.includes('/turns')){
      const [, , ,chat,,turn] = path.split('/');
      const base='/api/v1/ai/qa-plans/'+chat+'/jobs';
      if(path.endsWith('/cancel'))return call<T>(ticket,base+'/'+turn+'/cancel',options);
      const body=options.body as {turnId:string};
      const version=versions.get(chat)??(await qaJob(chat))?.version??0;
      if(current!==ticket)throw aborted();
      const job=await call<Job>(ticket,base,{...options,body:{...body,version}});
      return await followJob<T>(ticket,chat,job,options);
    }
    const result=await call<T>(ticket,'/api/v1'+path,options);
    if(qaJobsEnabled && path.startsWith('/ai/qa-plans/') && (path.endsWith('/save') || path.endsWith('/select')) && current===ticket)
      versions.delete(path.split('/')[3]);
    if(ticket!==current)throw aborted();
    return result;
  }catch(error){
    if(ticket===current && error instanceof ApiError && error.status===401)expired();
    throw error;
  }
}

export type Job={id?:string;state?:string;reason?:string;published?:boolean;version:number;progress?:number;answer?:unknown};
export class QaJobError extends ApiError {
 readonly job:Pick<Job,'id'|'state'|'reason'|'published'>;
 constructor(status:number,job:Job){
  super(status,'QA_JOB');
  Object.setPrototypeOf(this,QaJobError.prototype);
  this.job={id:job.id,state:job.state,reason:job.reason,published:job.published};
 }
}
export function qaJobMessage(job:Pick<Job,'state'|'reason'|'published'>):string{
 if(job.state==='CANCELLED')return 'Đã hủy yêu cầu. Giáo án trước đó vẫn được giữ.';
 if(job.reason?.startsWith('FOOD')&&job.published===false)return 'Chưa tạo được thực đơn. Lượt này chưa lưu thay đổi nào. Nếu đã có bản nháp, bạn vẫn có thể xem lại bản đó.';
 if(job.reason==='CATALOG_SHORT')return 'Chưa đủ bài phù hợp trong danh mục. Bạn có thể chọn tập không dụng cụ hoặc đổi nơi tập.';
 if(job.reason==='ALLERGY_REVIEW')return 'Cần kiểm tra dị ứng và thành phần trước khi tạo thực đơn. Giáo án hiện tại vẫn được giữ nguyên.';
 if(job.reason==='QUOTA'||job.reason==='CAPACITY')return 'Phiên thử nghiệm không còn đủ hạn mức cho yêu cầu này.';
 if(job.reason==='SESSION'||job.reason==='EXPIRED')return 'Phiên thử nghiệm đã hết hiệu lực. Hãy kiểm tra giáo án hiện có.';
 if(job.reason==='MANUAL_CONFLICT'||job.reason==='STALE_OR_INVALID')return 'Giáo án đã thay đổi. Hãy xem lại bản hiện tại trước khi tiếp tục.';
 if(job.state==='FAILED'&&job.published===false)return 'Yêu cầu chưa hoàn tất. Giáo án trước đó được giữ nguyên. Bạn có thể sửa yêu cầu hoặc chủ động thử lại.';
 return 'Chưa xác định kết quả cuối cùng. Hãy kiểm tra lại lượt đang xử lý trước khi gửi lại.';
}
const versions=new Map<string,number>();
const listeners=new Set<(chat:string,job:Job)=>void>();
export function observeQaJob(listener:(chat:string,job:Job)=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export async function qaJob(chat:string, operation?:string, signal?:AbortSignal){
  const ticket=current;
  if(!ticket||!qaJobsEnabled||![chat,...(operation?[operation]:[])].every(v=>new RegExp('^'+id+'$').test(v)))return;
  const job=await call<Job>(ticket,'/api/v1/ai/qa-plans/'+chat+'/jobs'+(operation?'/'+operation:''),{signal});
  if(ticket!==current)throw aborted();
  versions.set(chat,job.version);
  return job;
}
async function followJob<T>(ticket:Ticket,chat:string,initial:Job,options:Options):Promise<T>{
  const until=Date.now()+(liveQa?910000:120000);
  let job=initial;
  while(Date.now()<until){
    if(current!==ticket||options.signal?.aborted||options.shouldContinue?.()===false)throw aborted();
    listeners.forEach(fn=>fn(chat,job));
    if(job.state==='DONE'&&job.answer){
      versions.set(chat,job.version);
      return job.answer as T;
    }
    if(!job.id||!['QUEUED','RUNNING'].includes(job.state??''))throw new QaJobError(409,job);
    await new Promise(resolve=>setTimeout(resolve,650));
    if(current!==ticket)throw aborted();
    const next=await qaJob(chat,job.id,options.signal??undefined);
    if(!next)throw aborted();
    job=next;
  }
  throw new QaJobError(504,job);
}
