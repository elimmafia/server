import assert from 'node:assert/strict';
import { Room } from './game.js';
import type { Role } from './types.js';
function setup(roles: Role[]) {
  const room = new Room('TEST', () => {});
  const tokens = roles.map((_, i) => `token-${i}-xxxxxxxxxxxxxxxx`);
  tokens.forEach((t,i) => room.join(t, `P${i}`, `s${i}`));
  const settings = Object.fromEntries(['mafia','spy','police','doctor','politician','gangster'].map(r => [r, roles.filter(x=>x===r).length]));
  room.updateSettings(tokens[0], settings);
  room.start(tokens[0]);
  room.players.forEach((p,i)=>p.role=roles[i]);
  const r = room as any;
  const id = (i:number) => room.players[i].id;
  const v = (i:number) => room.viewFor(tokens[i]);
  const host = () => room.hostNext(tokens[0]);
  const intro = () => tokens.forEach(t => room.nightNext(t));
  const step = (role:string) => { while(r.nightStep!==role) room.hostSkipNightStep(tokens[0]); };
  const choose = (i:number,j:number) => room.nightPick(tokens[i],id(j));
  const next = (i:number) => room.nightNext(tokens[i]);
  /** 능력이 없는 생존자 전원이 '다음'을 한 번 누름 */
  const dummies = () => {
    const at = `${room.day}-${r.stepIndex}-${room.phase}`;
    const list = tokens.map((t,i)=>({t,i,v:room.viewFor(t).night})).filter(x=>x.v && x.v.status!=='pick' && x.v.status!=='dead' && x.v.canNext);
    for (const x of list) {
      if (`${room.day}-${r.stepIndex}-${room.phase}` !== at) return;
      room.nightNext(x.t);
    }
  };
  return {room,r,tokens,id,v,host,intro,step,choose,next,dummies};
}
{
  const g=setup(['mafia','mafia','doctor','doctor','police','police','citizen','citizen','citizen','citizen']);
  assert.equal(g.room.phase,'intro');
  assert.throws(()=>g.choose(0,6));
  assert.equal(g.v(2).players[3].role,'doctor');
  assert.equal(g.v(6).players.filter(p=>p.role).length,1);
  for(let i=0;i<9;i++) g.next(i);
  assert.equal(g.room.phase,'intro');
  g.next(9); assert.equal(g.room.phase,'day'); assert.equal(g.room.day,2);
  assert.throws(()=>g.room.hostNext(g.tokens[1]));
  assert.equal(g.room.endsAt,null);
  g.host(); g.host(); g.host(); // no votes -> night
  assert.equal(g.room.phase,'night');
  g.choose(0,6); g.choose(1,7);
  assert.throws(()=>g.next(0),'능력 사용자는 다음 버튼 없음');
  assert.equal(g.v(0).night!.done,false,'동료와 대상이 다르면 미완료');
  g.choose(1,6);
  assert.equal(g.v(0).night!.done,true,'모두 같은 대상을 누르면 바로 완료');
  assert.throws(()=>g.choose(1,7),'완료 후에는 변경 불가');
  assert.equal(g.v(2).night!.step,'mafia','능력 사용자만 끝나서는 넘어가지 않음');
  // 시민은 다음을 한 번만
  assert.equal(g.v(6).night!.canNext,true,'시민도 밤에 다음 버튼이 있음');
  g.next(6);
  assert.equal(g.v(6).night!.done,true);assert.equal(g.v(6).night!.canNext,false);
  assert.throws(()=>g.next(6),'두 번 누를 수 없음');
  g.dummies();
  assert.equal(g.v(2).night!.step,'doctor');
  g.choose(2,6); g.choose(3,6); g.dummies();
  g.choose(4,0); g.choose(5,0); g.dummies();
  assert.equal(g.room.players[6].alive,true,'heal saves');
  assert.ok(g.v(4).popup?.text.includes('마피아입니다'));
  assert.equal(g.v(6).popup,null);
  g.host(); g.host(); g.host();
  g.room.hostSkipNightStep(g.tokens[0]);
  assert.throws(()=>g.choose(2,6),'consecutive heal blocked');
  g.choose(2,2); g.choose(3,2); g.dummies();
  g.room.hostSkipNightStep(g.tokens[0]);
  g.host();g.host();g.host();g.room.hostSkipNightStep(g.tokens[0]);
  assert.throws(()=>g.choose(2,2),'consecutive self heal blocked');
  g.choose(2,6); // A B A allowed
}
{
  const g=setup(['mafia','spy','doctor','gangster','police','citizen','citizen']);
  g.intro();g.host();g.host();g.host();
  // 역할: 0 마피아, 1 스파이, 2 의사, 3 깡패, 4 경찰, 5·6 시민
  // 밤에는 결과가 하나도 보이지 않음 (팝업/기록 모두 아침에 한 번에)
  g.choose(1,0);g.dummies();
  assert.equal(g.v(1).popup,null,'밤에는 팝업 없음');assert.equal(g.v(0).popup,null);
  assert.equal(g.v(1).players[0].role,undefined,'접선은 아침부터 적용');
  assert.equal(g.v(1).night!.status,'wait','접선한 날 밤 마피아 차례에는 아직 참여 안 함');
  g.choose(0,5);g.dummies();
  g.choose(2,2);g.dummies();
  g.choose(4,0);g.dummies();
  assert.equal(g.v(4).popup,null,'경찰도 밤에는 팝업 없음');
  assert.ok(!g.v(2).log.some(l=>l.text.includes('치료했습니다')),'행동 기록도 아침에');
  g.choose(3,4);g.dummies();
  // 아침: 결과 공개
  assert.equal(g.room.phase,'day');
  assert.equal(g.v(4).popup!.text,'🚓 [P0]님은 마피아입니다.');
  assert.ok(g.v(1).popup!.text.includes('마피아는 [P0]님'),'스파이에게 마피아 명단');
  assert.equal(g.v(1).players[0].role,'mafia','스파이는 마피아를 앎');
  assert.equal(g.v(0).popup!.text,'🕵 스파이가 접선에 성공했습니다.');
  assert.equal(g.v(0).players[1].role,undefined,'마피아에게 스파이 정체는 숨김');
  assert.ok(!JSON.stringify(g.v(0).log).includes('P1'),'마피아 기록에 스파이 이름 없음');
  assert.equal(g.v(2).popup,null,'의사는 팝업 없이 기록만');
  assert.ok(g.v(0).log.some(l=>l.kind==='private'&&l.text.includes('[P5]님을 처치 대상으로')));
  assert.ok(g.v(2).log.some(l=>l.kind==='private'&&l.text==='💉 [P2]님을 치료했습니다.'));
  assert.ok(g.v(3).log.some(l=>l.kind==='private'&&l.text==='😠 [P4]님을 협박했습니다.'));
  assert.ok(!g.v(5).log.some(l=>l.text.includes('협박했습니다')),'다른 사람에게는 안 보임');
  assert.equal(g.room.players[5].alive,false);
  assert.equal(g.v(4).threatened,true);
  g.host();g.room.vote(g.tokens[4],g.id(0));g.room.vote(g.tokens[6],g.id(0));
  assert.equal(g.v(0).voteResult,null);assert.equal(g.v(0).myVote,undefined);
  g.host();assert.equal(g.v(0).voteResult!.counts[g.id(0)],1);
  g.host();assert.equal(g.v(1).night!.status,'contacted');assert.equal(g.v(1).night!.canNext,true);g.dummies();
  assert.equal(g.v(0).popup,null,'다음 밤에는 지난 팝업이 다시 안 뜸');
  // 마피아 차례: 스파이는 이름 없이 보이고, 결정은 마피아가 함
  g.choose(1,6);
  assert.deepEqual(g.v(0).night!.team.map(m=>[m.name,m.pick]),[['스파이',g.id(6)]]);
  assert.ok(!g.v(0).night!.team.some(m=>m.id===g.id(1)));
  g.choose(0,6);
  assert.equal(g.v(1).night!.done,true,'마피아가 고르면 스파이 선택과 달라도 완료');
  g.dummies();
  g.choose(2,6);g.dummies(); // 의사가 살림
  assert.equal(g.v(4).night!.status,'blocked');assert.throws(()=>g.choose(4,0));g.dummies();
  // 깡패 사망: 깡패 차례는 그대로 보이지만 능력은 실행되지 않고, 사망자는 누르지 않는다
  g.room.players[3].alive=false;
  assert.equal(g.v(3).night!.status,'dead');
  assert.equal(g.v(3).night!.canNext,false);
  assert.equal(g.v(6).night!.step,'gangster');
  assert.equal(g.v(6).night!.status,'wait');
  assert.throws(()=>g.choose(3,6));assert.throws(()=>g.next(3));
  g.dummies();
  assert.equal(g.room.phase,'day','사망자를 기다리지 않고 넘어감');
  assert.equal(g.r.threatened.size,0,'죽은 깡패의 능력은 실행되지 않음');assert.equal(g.v(4).threatened,false);
  g.room.players[0].alive=false;assert.equal(g.r.checkWin(),false,'contacted spy counts');
  g.room.players[1].alive=false;assert.equal(g.r.checkWin(),true);
}
{
  // 마피아는 스파이 정체를 모르므로 접선한 스파이를 골라도 거절하지 않음 (거절하면 정체가 드러남)
  const g=setup(['mafia','spy','police','citizen','citizen','citizen','citizen']);g.intro();g.host();g.host();g.host();
  g.choose(1,0);g.dummies();while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  g.host();g.host();g.host();g.dummies(); // 다음 밤, 접선한 스파이는 스파이 차례에 다음만
  assert.equal(g.v(1).night!.step,'mafia');assert.equal(g.v(1).night!.status,'pick');
  assert.doesNotThrow(()=>g.choose(0,1));
  assert.throws(()=>g.choose(1,0),'스파이는 마피아를 고를 수 없음');
  g.dummies();while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  assert.equal(g.room.players[1].alive,false);
}
{
  // 깡패에게 지목된 마피아: 그날 밤 빠지고 남은 마피아가 혼자 결정
  const g=setup(['mafia','mafia','gangster','citizen','citizen','citizen','citizen','citizen']);g.intro();g.host();g.host();g.host();
  g.dummies();g.choose(0,3);g.choose(1,3);g.dummies();g.choose(2,1);g.dummies(); // 깡패가 P1(마피아) 지목
  assert.equal(g.v(1).threatened,true);
  g.host();g.host();g.host();
  assert.equal(g.v(1).night!.status,'blocked','지목된 마피아는 능력 불가');
  assert.deepEqual(g.v(0).night!.team,[],'남은 마피아 혼자');
  g.choose(0,4);assert.equal(g.v(0).night!.done,true);g.dummies();g.choose(2,5);g.dummies();
  assert.equal(g.room.players[4].alive,false,'혼자 고른 대상이 처치됨');
}
{
  // 마피아가 한 명뿐인데 깡패에게 지목되면 그날 밤은 아무도 죽지 않음
  const g=setup(['mafia','gangster','citizen','citizen','citizen','citizen','citizen']);g.intro();g.host();g.host();g.host();
  g.choose(0,2);g.dummies();g.choose(1,0);g.dummies();
  g.host();g.host();g.host();
  assert.equal(g.v(0).night!.status,'blocked');g.dummies();g.choose(1,3);g.dummies();
  assert.equal(g.room.players.filter(p=>!p.alive).length,1,'둘째 밤에는 아무도 안 죽음');
  assert.ok(g.room.viewFor(g.tokens[2]).log.some(l=>l.text.includes('아무도 죽지 않았습니다')));
}
{
  // 마피아1 + 접선한 스파이1: 마피아가 깡패에게 지목되면 그날 밤 아무도 안 죽음 (스파이는 정하지 못함)
  const g=setup(['mafia','spy','gangster','citizen','citizen','citizen','citizen','citizen','citizen']);g.intro();g.host();g.host();g.host();
  g.choose(1,0);g.dummies();g.choose(0,3);g.dummies();g.choose(2,0);g.dummies(); // 접선 + 깡패가 마피아 지목
  assert.equal(g.r.spyContacted.size,1);assert.equal(g.v(0).threatened,true);
  g.host();g.host();g.host();g.dummies(); // 다음 밤: 스파이 차례(접선함)
  assert.equal(g.v(0).night!.step,'mafia');
  assert.equal(g.v(0).night!.status,'blocked');
  assert.equal(g.v(1).night!.status,'wait','정할 마피아가 없으면 스파이는 다음만');
  assert.throws(()=>g.choose(1,4));
  const dead=g.room.players.filter(p=>!p.alive).length;
  g.dummies();g.choose(2,5);g.dummies();
  assert.equal(g.room.players.filter(p=>!p.alive).length,dead,'아무도 안 죽음');
  // 마피아가 죽고 스파이만 남아도 스파이는 처치하지 못함
  g.room.players[0].alive=false;g.host();g.host();g.host();g.dummies();
  assert.equal(g.v(1).night!.step,'mafia');assert.equal(g.v(1).night!.status,'wait');
}
{
  // 마피아 2 + 스파이: 스파이 선택은 추천일 뿐, 마피아가 고른 사람이 죽음
  const g=setup(['mafia','mafia','spy','citizen','citizen','citizen','citizen','citizen']);g.intro();g.host();g.host();g.host();
  g.choose(2,0);g.dummies();g.choose(0,3);g.choose(1,3);g.dummies();g.host();g.host();g.host();g.dummies();
  g.choose(2,4);assert.equal(g.v(2).night!.done,false,'스파이 선택만으로는 안 끝남');
  g.choose(0,5);g.choose(1,5);assert.equal(g.v(2).night!.done,true);g.dummies();
  assert.equal(g.room.players[5].alive,false);assert.equal(g.room.players[4].alive,true);
}
{
  // 스파이가 마피아가 아닌 사람을 조사하면 직업을 알려줌
  const g=setup(['mafia','spy','police','citizen','citizen']);g.intro();g.host();g.host();g.host();
  g.choose(1,2);g.dummies();while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  assert.equal(g.v(1).popup!.text,'🕵 [P2]님의 직업은 [경찰]입니다.');
  assert.equal(g.r.spyContacted.size,0);
}
{
  const g=setup(['mafia','spy','citizen','citizen','citizen']);
  g.room.players[0].alive=false;assert.equal(g.r.checkWin(),true);assert.equal(g.room.winner,'citizen');
}
{
  const g=setup(['mafia','politician','police','citizen','citizen']);g.intro();g.host();
  g.room.vote(g.tokens[0],g.id(1));g.room.vote(g.tokens[2],g.id(1));
  g.host();assert.equal(g.v(0).voteResult!.reason,'notEnough');g.host();
  while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  g.host();for(const i of [0,2,3])g.room.vote(g.tokens[i],g.id(1));
  g.host();g.host();g.host();for(const i of [0,2,3,4])g.room.finalVote(g.tokens[i],true);
  assert.equal(g.room.phase,'final','all submitted still awaits host');g.host();
  assert.equal(g.room.players[1].alive,true,'politician immune');
}
// 300 complete games through public manual progression methods.
const results: Record<string,number>={};
for(let run=0;run<300;run++) {
  const g=setup(['mafia','spy','doctor','police','gangster','citizen','citizen','citizen']);g.intro();
  let guard=0;
  while(g.room.phase!=='ended' && guard++<1500) {
    if(g.room.phase==='night') {
      const active=g.tokens.map((t,i)=>({t,i,v:g.v(i)})).filter(x=>x.v.night!.status==='pick');
      const target=g.room.players.find(p=>p.alive && active.every(x=> {
        const n=x.v.night!;
        return n.step==='doctor' ? p.id!==n.blockedTarget : n.step==='mafia' ? !g.r.isMafiaSide(p) : p.role!==n.step;
      }));
      if(active.length && !target) {g.room.hostSkipNightStep(g.tokens[0]);continue;}
      g.dummies();
      const at=`${g.room.day}-${g.r.stepIndex}-${g.room.phase}`;
      for(const x of active){
        if(`${g.room.day}-${g.r.stepIndex}-${g.room.phase}`!==at)break; // 마피아가 정하면 스파이 선택 전에 끝날 수 있음
        g.room.nightPick(x.t,target!.id);
      }
      // 모든 생존자가 한 번(대상 선택 또는 다음) 누르면 차례가 끝난다
    } else {
      if(g.room.phase==='vote') {
        const living=g.room.players.filter(p=>p.alive);
        const target=living[Math.floor(Math.random()*living.length)].id;
        for(const t of g.tokens)if(g.room.viewFor(t).canVote)g.room.vote(t,target);
      }
      if(g.room.phase==='final')for(const t of g.tokens)if(g.room.viewFor(t).canVote)g.room.finalVote(t,true);
      g.host();
    }
    for(const t of g.tokens) {
      const v=g.room.viewFor(t);
      assert.ok(!JSON.stringify(v).includes('token-'));
      assert.ok(v.log.every(l=>!('to' in l)));
      if(v.night?.status==='wait') assert.deepEqual(v.night.team,[]);
    }
  }
  assert.equal(g.room.phase,'ended');results[g.room.winner!]=(results[g.room.winner!]??0)+1;
}
console.log('✅ manual-flow rule tests and 300 simulations passed',results);
