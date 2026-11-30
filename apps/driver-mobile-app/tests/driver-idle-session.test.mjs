import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const out=await build({entryPoints:[fileURLToPath(new URL('../src/driver-idle-session.ts',import.meta.url))],bundle:true,write:false,platform:'node',format:'esm'});
const {startDriverIdleSession,driverIdleSessionKey,DRIVER_IDLE_TIMEOUT_MS:T}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
class Events {listeners=new Map();addEventListener(k,f){this.listeners.set(k,f)}removeEventListener(k){this.listeners.delete(k)}emit(k,trusted=true){this.listeners.get(k)?.({isTrusted:trusted})}}
function fixture(shared=new Map()){
 let time=1000,expired=0,next=0;const timers=new Map(),win=new Events(),doc=new Events();
 const options={key:'driver:session',storage:{getItem:k=>shared.get(k)??null,setItem:(k,v)=>shared.set(k,v)},window:win,document:doc,onExpire:()=>expired++,now:()=>time,schedule:(f,ms)=>{timers.set(++next,{f,at:time+ms});return next},cancel:id=>timers.delete(id)};
 const start=()=>startDriverIdleSession(options);
 return {start,win,doc,shared,options,get expired(){return expired},advance(ms,run=true){time+=ms;if(run){for(const [id,t]of [...timers])if(t.at<=time){timers.delete(id);t.f()}}}};
}
test('thirty minutes without activity signs out exactly once; GPS/token refresh do not extend it',()=>{const f=fixture();f.start();f.advance(T-1);assert.equal(f.expired,0);f.advance(1);assert.equal(f.expired,1);f.doc.emit('visibilitychange');f.win.emit('pointerdown');assert.equal(f.expired,1)});
test('touch, typing and scrolling extend inactivity; synthetic activity does not',()=>{for(const event of ['pointerdown','keydown','wheel','touchstart','touchmove']){const f=fixture();f.start();f.advance(T-1000);f.win.emit(event);f.advance(1000);assert.equal(f.expired,0);f.advance(T-1000);assert.equal(f.expired,1)}const f=fixture();f.start();f.advance(T-1);f.win.emit('pointerdown',false);f.advance(1);assert.equal(f.expired,1)});
test('reload keeps deadline and a suspended tab expires before its first touch',()=>{const f=fixture();const stop=f.start();f.advance(T-100);stop();f.start();f.advance(100);assert.equal(f.expired,1);const g=fixture();g.start();g.advance(T+100,false);g.win.emit('pointerdown');assert.equal(g.expired,1)});
test('resume checks actual elapsed time and another tab shares activity',()=>{const f=fixture();f.start();f.advance(T-100);f.shared.set(f.options.key,String(T));f.win.emit('storage');f.advance(100);assert.equal(f.expired,0);f.advance(T);assert.equal(f.expired,1);for(const event of ['focus','pageshow','visibilitychange']){const g=fixture();g.start();g.advance(T+1,false);(event==='visibilitychange'?g.doc:g.win).emit(event);assert.equal(g.expired,1)}});
test('cleanup removes listeners/timer and blocked storage still expires',()=>{const f=fixture();f.start()();f.advance(T+1);assert.equal(f.expired,0);assert.equal(f.win.listeners.size,0);const g=fixture();g.options.storage={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};g.start();g.advance(T);assert.equal(g.expired,1)});
test('token refresh retains idle identity while a fresh login starts a new session',()=>{const session=(id,exp=1)=>({user:{id:'driver'},access_token:'x.'+Buffer.from(JSON.stringify({session_id:id,exp})).toString('base64url')+'.x'});assert.equal(driverIdleSessionKey(session('one',1)),driverIdleSessionKey(session('one',2)));assert.notEqual(driverIdleSessionKey(session('one')),driverIdleSessionKey(session('two')))});
