import type * as Agent from '@/services/agentQa';

const actor='11111111-1111-4111-8111-111111111111';
const raw=()=> 'CHATQA1:'+JSON.stringify({actor,expires:Date.now()+50000,bearer:'fake.test.only'});
const original=global.fetch;
const previous=process.env.EXPO_PUBLIC_CHATGIHIHI_QA;
const previousHost=process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST;
const network=jest.fn();
let qa:typeof Agent;

beforeEach(()=>{
  global.fetch=network.mockReset();
  process.env.EXPO_PUBLIC_CHATGIHIHI_QA='usb-v1';
  jest.isolateModules(()=>{qa=jest.requireActual('@/services/agentQa');});
  qa.bindQa(qa.parseTicket(raw()));
});
afterEach(()=>{
  if(previousHost===undefined)delete process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST;
  else process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST=previousHost;
  global.fetch=original;
  if(previous===undefined)delete process.env.EXPO_PUBLIC_CHATGIHIHI_QA;
  else process.env.EXPO_PUBLIC_CHATGIHIHI_QA=previous;
  jest.useRealTimers();
});

it('uses the dedicated Wi-Fi Spring port and separates tickets from USB',async()=>{
  process.env.EXPO_PUBLIC_CHATGIHIHI_QA='wifi-v1';
  process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST='192.168.1.9';
  jest.isolateModules(()=>{qa=jest.requireActual('@/services/agentQa');});
  network.mockResolvedValueOnce({ok:true,status:204});
  await qa.verifyQa(qa.parseTicket(raw()));
  expect(network.mock.calls[0][0]).toBe('http://192.168.1.9:18080/qa/session');
  expect(qa.qaStore).toBe('chatgihihi.qa.wifi.v1.192.168.1.9');
});

it.each(['', '8.8.8.8', '192.168.1.300', '10.0.0.1:8080'])('rejects invalid QA Wi-Fi host %s',async host=>{
  process.env.EXPO_PUBLIC_CHATGIHIHI_QA='wifi-v1';
  process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST=host;
  jest.isolateModules(()=>{qa=jest.requireActual('@/services/agentQa');});
  await expect(qa.verifyQa(qa.parseTicket(raw()))).rejects.toMatchObject({status:401});
  expect(network).not.toHaveBeenCalled();
});

it('defaults off, rejects stale credentials, business writes and foreign subjects',async()=>{
  delete process.env.EXPO_PUBLIC_CHATGIHIHI_QA;
  jest.isolateModules(()=>expect(jest.requireActual('@/services/agentQa').agentQa).toBe(false));
  expect(()=>qa.parseTicket('CHATQA1:'+JSON.stringify({actor,expires:1,bearer:'fake.test.only'}))).toThrow();
  await expect(qa.qaRequest('/ai/workflows/accept',{method:'POST'})).rejects.toMatchObject({status:403});
  await expect(qa.qaRequest('/ai/conversations',{method:'POST',body:{actorRole:'STUDENT',subjectId:actor}})).rejects.toMatchObject({status:403});
  expect(network).not.toHaveBeenCalled();
});

it('uses Spring only for session, history, cancel and logout without cookie auth',async()=>{
  network.mockResolvedValue({ok:true,status:204});
  const t=qa.parseTicket(raw());
  await qa.verifyQa(t);
  await qa.qaRequest('/ai/conversations?limit=20');
  await qa.qaRequest('/ai/conversations/'+actor+'/turns/'+actor+'/cancel',{method:'POST'});
  await qa.revokeQa(t);
  expect(network.mock.calls.map(([url])=>url)).toEqual(['/qa/session','/api/v1/ai/conversations?limit=20','/api/v1/ai/conversations/'+actor+'/turns/'+actor+'/cancel','/qa/session/logout'].map(p=>'http://127.0.0.1:18080'+p));
  expect(network.mock.calls.every(([,opts])=>opts.credentials==='omit')).toBe(true);
});

it('does not retry, expose server errors or reuse responses across sessions',async()=>{
  const expired=jest.fn();
  qa.bindQa(qa.parseTicket(raw()),expired);
  for(const status of [403,401]){
    network.mockResolvedValueOnce({ok:false,status});
    await expect(qa.qaRequest('/ai/conversations')).rejects.toMatchObject({status});
  }
  expect(expired).toHaveBeenCalledTimes(1);
  network.mockRejectedValueOnce(new Error());
  await expect(qa.qaRequest('/ai/conversations')).rejects.toMatchObject({status:0});
  network.mockResolvedValueOnce({ok:true,status:204});
  const late=qa.qaRequest('/ai/conversations');
  qa.bindQa(qa.parseTicket(raw()));
  await expect(late).rejects.toMatchObject({name:'AbortError'});
  expect(network).toHaveBeenCalledTimes(4);
});

it('aborts a stalled request after 15 seconds',async()=>{
  jest.useFakeTimers();
  network.mockImplementationOnce((_,options)=>new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error()))));
  const stalled=qa.qaRequest('/ai/conversations');
  jest.advanceTimersByTime(15001);
  await expect(stalled).rejects.toMatchObject({status:504});
});

it('polls an isolated C job without resubmitting a turn',async()=>{
  const previousAlt=process.env.EXPO_PUBLIC_CHATGIHIHI_ALT;
  try {
    process.env.EXPO_PUBLIC_CHATGIHIHI_QA='wifi-v1';
    process.env.EXPO_PUBLIC_CHATGIHIHI_WIFI_HOST='192.168.1.9';
    process.env.EXPO_PUBLIC_CHATGIHIHI_ALT='300';
    jest.isolateModules(()=>{qa=jest.requireActual('@/services/agentQa');});
    qa.bindQa(qa.parseTicket(raw()));
    const reply={status:'SUCCEEDED'};
    for(const value of [{version:2},{id:actor,state:'RUNNING',version:2},{id:actor,state:'DONE',version:3,answer:reply}]){
      network.mockResolvedValueOnce({ok:true,status:200,json:async()=>value});
    }
    expect(await qa.qaRequest('/ai/conversations/'+actor+'/turns',{method:'POST',body:{message:'Đồng ý',turnId:actor,operationKey:actor}})).toEqual(reply);
    expect(network.mock.calls.map(([url,opts])=>[url,opts.method])).toEqual([
      ['http://192.168.1.9:18380/api/v1/ai/qa-plans/'+actor+'/jobs','GET'],
      ['http://192.168.1.9:18380/api/v1/ai/qa-plans/'+actor+'/jobs','POST'],
      ['http://192.168.1.9:18380/api/v1/ai/qa-plans/'+actor+'/jobs/'+actor,'GET'],
    ]);
    expect(JSON.parse(network.mock.calls[1][1].body).version).toBe(2);
  } finally {
    if(previousAlt===undefined)delete process.env.EXPO_PUBLIC_CHATGIHIHI_ALT;
    else process.env.EXPO_PUBLIC_CHATGIHIHI_ALT=previousAlt;
  }
});
