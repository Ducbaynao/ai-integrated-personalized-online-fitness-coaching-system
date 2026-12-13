import { ApiError } from '@/types/auth';

// Replaced by Expo only in the dedicated development bundle.
const mode = process.env.EXPO_PUBLIC_CHATGIHIHI_QA;
export const agentQa = __DEV__ && (mode === 'usb-v1' || mode === 'wifi-v1');
const wifiHost = process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST ?? '';
const validHost = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(wifiHost)
  && wifiHost.split('.').length === 4
  && wifiHost.split('.').every(part => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
const host = mode === 'wifi-v1' ? (validHost ? wifiHost : '') : '127.0.0.1';
const alternate = mode === 'wifi-v1' && process.env.EXPO_PUBLIC_CHATGIHIHI_ALT === '200';
export const qaStore = mode === 'wifi-v1' ? 'chatgihihi.qa.wifi.v1.' + host + (alternate ? '.alt' : '') : 'chatgihihi.qa.usb.v1';
const origin = 'http://' + host + (alternate ? ':18280' : ':18080');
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
  const permitted=method==='GET' && new RegExp('^(?:'+plan+'|/planner/(?:templates[?]includeDated=true|active-selection|months/[0-9]{4}-[0-9]{2}))$').test(path)
    || method==='PUT' && new RegExp('^'+template+'$').test(path)
    || method==='POST' && new RegExp('^(?:'+plan+'/save|'+template+'/apply-range)$').test(path);
  if(!permitted&&!(method==='GET'&&read.test(path))&&!(method==='POST'&&post.test(path)))throw new ApiError(403,'QA');
  if(!permitted&&method==='POST'){
    const data=(path.endsWith('/cancel') ? options.body ?? {} : options.body) as Record<string,unknown>|undefined;
    const allowed=path==='/ai/conversations'?['actorRole','title']:path.endsWith('/cancel')?[]:['message','operationKey','turnId'];
    if(!data || Object.keys(data).some(k=>!allowed.includes(k)) ||
       (path==='/ai/conversations' && data.actorRole!=='STUDENT')) throw new ApiError(403,'QA');
  }
  try{
    const result=await call<T>(ticket,'/api/v1'+path,options);
    if(ticket!==current)throw aborted();
    return result;
  }catch(error){
    if(ticket===current && error instanceof ApiError && error.status===401)expired();
    throw error;
  }
}
