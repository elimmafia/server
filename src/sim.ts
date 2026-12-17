import assert from 'node:assert/strict';
import { Room } from './game.js';
import type { Role } from './types.js';

// 테스트용 가짜 타이머: 실제로 기다리지 않고 fire()로 바로 실행
const pending = new Map<object, () => void>();
globalThis.setTimeout = ((fn: () => void) => { const id = { unref() {} }; pending.set(id, fn); return id; }) as any;
globalThis.clearTimeout = ((id: object) => { pending.delete(id); }) as any;
const fire = () => { const fns = [...pending.values()]; pending.clear(); fns.forEach((f) => f()); };
/** 이 방에 걸린 타이머만 바로 실행 (시간이 다 된 것처럼) */
const fireRoom = (r: any) => { const fn = pending.get(r.timer); assert.ok(fn, `타이머 없음 (${r.phase})`); pending.delete(r.timer); fn!(); };
function setup(roles: Role[]) {
  const room = new Room('TEST', () => {});
  const tokens = roles.map((_, i) => `token-${i}-xxxxxxxxxxxxxxxx`);
  tokens.forEach((t,i) => room.join(t, `P${i}`, `s${i}`));
  const settings = Object.fromEntries(['mafia','spy','police','doctor','politician','gangster','soldier','reporter','jester'].map(r => [r, roles.filter(x=>x===r).length]));
  room.updateSettings(tokens[0], settings);
  room.start(tokens[0]);
  room.players.forEach((p,i)=>p.role=roles[i]);
  const r = room as any;
  const id = (i:number) => room.players[i].id;
  const v = (i:number) => room.viewFor(tokens[i]);
  /** 낮 이후 단계는 모두 시간으로 넘어가므로, 테스트에서는 지금 단계의 시간이 다 된 것처럼 처리 */
  const host = () => fireRoom(r);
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
  return {room,r,tokens,id,v,host,step,choose,next,dummies};
}
{
  const g = setup(['mafia','mafia','citizen','citizen','citizen']);
  const host = g.tokens[0];
  g.room.backToLobby(host);
  g.room.updateSettings(host, { jester: 2, police: 2, doctor: 1 });
  assert.equal(g.v(0).settings.jester, 1);
  assert.throws(() => g.room.start(host), /직업 수/);
  g.room.updateSettings(host, { police: 0, doctor: 0 });
  const draws = ['jester', 'citizen'];
  g.r.drawJesterSlot = () => draws.shift();
  g.room.start(host);
  const j = g.room.players.findIndex(p => p.role === 'jester');
  assert.ok(j >= 0);
  assert.equal(g.v(j).night!.status, 'wait');
  for (const [i] of g.tokens.entries()) {
    assert.equal(g.v(i).settings.jester, 1);
    if (i !== j) assert.equal(g.v(i).players[j].role, undefined);
  }
  // 2대3에서 광대 처형으로 2대2가 되더라도 광대 단독 승리.
  g.room.hostSkipNightStep(host);
  g.host();
  for (const token of g.tokens) g.room.vote(token, g.id(j));
  g.host(); g.host(); g.host();
  for (const [i, token] of g.tokens.entries()) if (i !== j) g.room.finalVote(token, true);
  g.host(); g.host();
  assert.equal(g.v(0).winner, 'jester');
  g.room.start(host);
  assert.equal(draws.length, 0);
  assert.equal(g.v(0).winner, null);
  assert.equal(g.v(0).settings.jester, 1);
  assert.equal(g.room.players.filter(p => p.role === 'citizen').length, 3);
  assert.ok(g.room.players.every(p => p.role !== 'jester'));
  g.room.destroy();
}
{
  // 협박 당일에는 일반 처형으로 판정하고 다음 날에는 광대 능력이 돌아온다.
  for (const scenario of ['continue', 'mafia', 'recovered']) {
    const g = setup(['mafia','jester','gangster','citizen',scenario === 'mafia' ? 'mafia' : 'citizen']);
    g.choose(2,1); g.dummies();
    g.room.hostSkipNightStep(g.tokens[0]);
    assert.equal(g.v(1).threatened, true);
    if (scenario === 'recovered') {
      g.host(); g.host(); g.host(); // 지목 없이 다음 밤
      g.choose(2,3); g.dummies();
      g.room.hostSkipNightStep(g.tokens[0]);
      assert.equal(g.v(1).threatened, false);
    }
    g.host();
    for (const i of [0,2,4]) g.room.vote(g.tokens[i], g.id(1));
    g.host(); g.host(); g.host();
    for (const i of [0,2,4]) g.room.finalVote(g.tokens[i], true);
    g.host(); g.host();
    assert.equal(g.v(1).me.alive, false);
    assert.equal(g.v(1).winner, scenario === 'recovered' ? 'jester' : scenario === 'mafia' ? 'mafia' : null);
    assert.equal(g.v(1).phase, scenario === 'continue' ? 'night' : 'ended');
    g.room.destroy();
  }
}
{
  const g = setup(['mafia','jester','citizen','citizen','citizen']);
  g.room.hostSkipNightStep(g.tokens[0]);
  g.host();
  for (const token of g.tokens) g.room.vote(token, g.id(1));
  g.host(); g.host(); g.host();
  g.room.finalVote(g.tokens[0], false);
  g.host(); g.host();
  assert.equal(g.v(1).phase, 'night', '부결되면 광대 승리 없이 계속 진행');
  g.choose(0,1); g.dummies();
  assert.equal(g.v(1).me.alive, false);
  assert.equal(g.v(1).phase, 'day');
  assert.equal(g.v(1).winner, null);
  g.room.destroy();
}
{
  const g=setup(['mafia','mafia','doctor','doctor','police','police','citizen','citizen','citizen','citizen']);
  // 첫날 확인 턴 없이 바로 첫 밤부터 능력 사용
  assert.equal(g.room.phase,'night'); assert.equal(g.room.day,1);
  assert.equal(g.v(0).night!.step,'mafia');
  assert.equal(g.v(2).players[3].role,'doctor','같은 직업 동료는 서로 보임');
  assert.equal(g.v(6).players.filter(p=>p.role).length,1);
  assert.ok(g.v(6).timeLeftMs!>14000,'밤 다음 15초');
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
  assert.equal(g.room.phase,'day'); assert.equal(g.room.day,2);
  assert.ok(g.v(0).timeLeftMs!>119000 && g.v(0).timeLeftMs!<=120000,'낮 토론 기본 120초');
  assert.equal((g.room as any).hostNext,undefined,'방장이 넘기는 기능 없음');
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
  
  // 역할: 0 마피아, 1 스파이, 2 의사, 3 깡패, 4 경찰, 5·6 시민
  // 밤 순서: 깡패 → 스파이 → 마피아 → 의사 → 경찰
  assert.equal(g.v(5).night!.step,'gangster');
  g.choose(3,6);g.dummies();
  assert.ok(!g.v(3).log.some(l=>l.text.includes('협박했습니다')),'행동 기록은 아침에');
  // 밤에는 결과가 하나도 보이지 않음 (팝업/기록 모두 아침에 한 번에)
  g.choose(1,0);g.dummies();
  assert.equal(g.v(1).popup,null,'밤에는 팝업 없음');assert.equal(g.v(0).popup,null);
  assert.equal(g.v(1).players[0].role,undefined,'접선은 아침부터 적용');
  assert.equal(g.v(1).night!.status,'wait','접선한 날 밤 마피아 차례에는 아직 참여 안 함');
  g.choose(0,5);g.dummies();
  g.choose(2,2);g.dummies();
  assert.ok(!g.v(2).log.some(l=>l.text.includes('치료했습니다')),'행동 기록도 아침에');
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    assert.equal(g.v(0).contactNoticeMs, 0);
    g.choose(4,0);g.dummies();
    assert.deepEqual(g.tokens.map((_,i) => g.v(i).contactNoticeMs), [5000,5000,0,0,0,0,0]);
    now += 3000;
    g.room.disconnect('s1');
    g.room.join(g.tokens[1], 'P1', 'reconnected');
    assert.equal(g.v(1).contactNoticeMs, 2000);
    now += 2000;
    assert.equal(g.v(0).contactNoticeMs, 0);
    assert.equal(g.v(1).contactNoticeMs, 0);
  } finally {
    Date.now = realNow;
  }
  // 아침: 결과 공개
  assert.equal(g.room.phase,'day');
  assert.equal(g.v(4).popup!.text,'🚓 [P0]님은 마피아입니다.');
  assert.equal(g.v(1).popup,null);
  assert.equal(g.v(1).players[0].role,'mafia');
  assert.ok(!JSON.stringify(g.v(1).log).includes('P0'));
  assert.equal(g.v(0).popup,null);
  assert.equal(g.v(0).players[1].role,undefined,'마피아에게 스파이 정체는 숨김');
  assert.ok(!JSON.stringify(g.v(0).log).includes('P1'),'마피아 기록에 스파이 이름 없음');
  assert.equal(g.v(2).popup,null,'의사는 팝업 없이 기록만');
  assert.ok(g.v(0).log.some(l=>l.kind==='private'&&l.text.includes('[P5]님을 처치 대상으로')));
  assert.ok(g.v(2).log.some(l=>l.kind==='private'&&l.text==='💉 [P2]님을 치료했습니다.'));
  assert.ok(g.v(3).log.some(l=>l.kind==='private'&&l.text==='😠 [P6]님을 협박했습니다.'));
  assert.ok(!g.v(5).log.some(l=>l.text.includes('협박했습니다')),'다른 사람에게는 안 보임');
  assert.equal(g.room.players[5].alive,false);
  assert.equal(g.v(6).threatened,true,'다음 날 낮에도 협박 상태 (투표 무효)');
  g.host();g.room.vote(g.tokens[4],g.id(0));g.room.vote(g.tokens[6],g.id(0));
  assert.equal(g.v(0).voteResult,null);assert.equal(g.v(0).myVote,undefined);
  g.host();assert.equal(g.v(0).voteResult!.counts[g.id(0)],1,'협박당한 P6의 표는 무효');
  g.host();
  // 둘째 밤: 깡패가 경찰을 지목 → 경찰은 바로 이번 밤 능력 불가
  assert.equal(g.r.threatened.size,0,'어제 협박은 밤이 되면 풀림');
  assert.equal(g.v(6).night!.status,'wait');
  g.choose(3,4);g.dummies();
  assert.equal(g.v(1).night!.status,'pick');
  g.choose(1,2);g.dummies();
  assert.equal(g.v(0).popup,null,'다음 밤에는 지난 팝업이 다시 안 뜸');
  assert.equal(g.v(1).night!.status,'wait');
  assert.throws(()=>g.choose(1,6));
  assert.deepEqual(g.v(0).night!.team,[]);
  g.choose(0,6);
  g.dummies();
  g.choose(2,6);g.dummies(); // 의사가 살림
  assert.equal(g.v(4).night!.step,'police');
  assert.equal(g.v(4).night!.status,'blocked','지목당한 그날 밤 바로 능력 불가');assert.throws(()=>g.choose(4,0));g.dummies();
  assert.equal(g.room.phase,'day');assert.equal(g.room.players[6].alive,true);
  assert.equal(g.v(1).popup?.text,'🕵 [P2]님의 직업은 [의사]입니다.');
  assert.equal(g.v(0).popup,null);
  assert.ok(!g.v(1).log.some(l => l.text.includes('처치 대상으로')));
  assert.equal(g.v(4).threatened,true);assert.equal(g.v(4).popup,null,'협박당한 경찰은 조사 결과 없음');
  // 깡패 사망: 깡패 차례는 그대로 보이지만 능력은 실행되지 않고, 사망자는 누르지 않는다
  g.host();g.host();g.host();
  g.room.players[3].alive=false;
  assert.equal(g.v(3).night!.status,'dead');
  assert.equal(g.v(3).night!.canNext,false);
  assert.equal(g.v(6).night!.step,'gangster');
  assert.equal(g.v(6).night!.status,'wait');
  assert.throws(()=>g.choose(3,6));assert.throws(()=>g.next(3));
  g.dummies();
  assert.equal(g.v(6).night!.step,'spy','사망자를 기다리지 않고 넘어감');
  while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  assert.equal(g.r.threatened.size,0,'죽은 깡패의 능력은 실행되지 않음');assert.equal(g.v(4).threatened,false);
  g.room.players[0].alive=false;assert.equal(g.r.checkWin(),false,'contacted spy counts');
  g.room.players[1].alive=false;assert.equal(g.r.checkWin(),true);
}
{
  // 마피아는 스파이 정체를 모르므로 접선한 스파이를 골라도 거절하지 않음 (거절하면 정체가 드러남)
  const g=setup(['mafia','spy','police','citizen','citizen','citizen','citizen']);
  g.choose(1,0);g.dummies();while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  g.host();g.host();g.host();g.choose(1,2);g.dummies();
  assert.equal(g.v(1).night!.step,'mafia');assert.equal(g.v(1).night!.status,'wait');
  assert.doesNotThrow(()=>g.choose(0,1));
  g.dummies();while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  assert.equal(g.room.players[1].alive,false);
}
{
  // 깡패에게 지목된 마피아: 그날 밤 빠지고 남은 마피아가 혼자 결정
  const g=setup(['mafia','mafia','gangster','citizen','citizen','citizen','citizen','citizen']);
  g.choose(2,1);g.dummies(); // 깡패가 P1(마피아) 지목 → 바로 이번 밤 적용
  assert.equal(g.v(1).night!.step,'mafia');
  assert.equal(g.v(1).night!.status,'blocked','지목된 마피아는 그날 밤 바로 능력 불가');
  assert.deepEqual(g.v(0).night!.team,[],'남은 마피아 혼자');
  assert.deepEqual(g.v(0).night!.blockedTeammates,['P1'],'남은 마피아에게 맞은 동료를 알려줌');
  assert.deepEqual(g.v(1).night!.blockedTeammates,[],'맞은 사람 본인에게는 해당 없음');
  g.choose(0,4);assert.equal(g.v(0).night!.done,true);g.dummies();
  assert.equal(g.room.players[4].alive,false,'혼자 고른 대상이 처치됨');
  assert.equal(g.v(1).threatened,true,'다음 날 낮에도 협박 상태');
}
{
  // 마피아가 한 명뿐인데 깡패에게 지목되면 그날 밤은 아무도 죽지 않음
  const g=setup(['mafia','gangster','citizen','citizen','citizen','citizen','citizen']);
  g.choose(1,0);g.dummies();
  assert.equal(g.v(0).night!.status,'blocked');g.dummies();
  assert.equal(g.room.players.filter(p=>!p.alive).length,0,'아무도 안 죽음');
  assert.ok(g.room.viewFor(g.tokens[2]).log.some(l=>l.text.includes('아무도 죽지 않았습니다')));
}
{
  // 마피아1 + 접선한 스파이1: 마피아가 깡패에게 지목되면 그날 밤 아무도 안 죽음 (스파이는 정하지 못함)
  const g=setup(['mafia','spy','gangster','citizen','citizen','citizen','citizen','citizen','citizen']);
  g.choose(2,8);g.dummies();g.choose(1,0);g.dummies();g.choose(0,3);g.dummies(); // 첫 밤: 접선
  assert.equal(g.r.spyContacted.size,1);
  g.host();g.host();g.host();
  g.choose(2,0);g.dummies(); // 다음 밤: 깡패가 마피아 지목
  g.choose(1,4);g.dummies();
  assert.equal(g.v(0).night!.step,'mafia');
  assert.equal(g.v(0).night!.status,'blocked');
  assert.equal(g.v(1).night!.status,'wait','정할 마피아가 없으면 스파이는 다음만');
  assert.throws(()=>g.choose(1,4));
  const dead=g.room.players.filter(p=>!p.alive).length;
  g.dummies();
  assert.equal(g.room.phase,'day');
  assert.equal(g.room.players.filter(p=>!p.alive).length,dead,'아무도 안 죽음');
  // 마피아가 죽고 스파이만 남아도 스파이는 처치하지 못함
  g.room.players[0].alive=false;g.host();g.host();g.host();g.choose(2,5);g.dummies();g.choose(1,4);g.dummies();
  assert.equal(g.v(1).night!.step,'mafia');assert.equal(g.v(1).night!.status,'wait');
}
{
  // 접선 후 다른 마피아를 조사해도 접선 알림은 반복되지 않는다.
  const g=setup(['mafia','mafia','spy','citizen','citizen','citizen','citizen','citizen','citizen']);
  g.choose(2,0);g.dummies();g.choose(0,3);g.choose(1,3);g.dummies();g.host();g.host();g.host();
  g.choose(2,1);g.dummies();
  assert.throws(()=>g.choose(2,4));
  g.choose(0,5);
  assert.deepEqual(g.v(2).night!.team, []);
  assert.deepEqual(g.v(2).players.filter(p => p.role === 'mafia').map(p => p.name), ['P0','P1']);
  for (const i of [0,1]) {
    assert.equal(g.v(i).players[2].role, undefined);
    assert.deepEqual(g.v(i).night!.team.map(p => p.id), [g.id(1-i)]);
  }
  assert.equal(g.v(0).players[1].role, 'mafia');
  g.choose(1,5);g.dummies();
  assert.equal(g.v(2).popup?.text,'🕵 [P1]님의 직업은 [마피아]입니다.');
  assert.equal(g.v(0).contactNoticeMs, 0);
  assert.equal(g.v(2).contactNoticeMs, 0);
  assert.equal(g.room.players[5].alive,false);assert.equal(g.room.players[4].alive,true);
}
{
  // 밤에 시민 또는 정치인이 사망해 3대3이 된 경우를 비교한다.
  for (const victim of [6, 3]) {
    const g = setup(['mafia','mafia','mafia','politician','citizen','citizen','citizen']);
    for (const i of [0, 1, 2]) g.choose(i, victim);
    g.dummies();
    assert.equal(g.v(0).players.filter(p => p.alive).length, 6);
    assert.equal(g.room.players[victim].alive, false);
    assert.equal(g.v(0).winner, victim === 3 ? 'mafia' : null);
    assert.equal(g.v(0).phase, victim === 3 ? 'ended' : 'day');
    g.room.destroy();
  }
}
{
  // 낮에 시민이 처형되어 3대3이 되어도 정치인이 살아 있으면 다음 밤으로 진행한다.
  const g = setup(['mafia','mafia','mafia','politician','citizen','citizen','citizen','citizen']);
  for (const i of [0, 1, 2]) g.choose(i, 7);
  g.dummies();
  g.host(); // 토론 종료
  for (const i of [0, 1, 2, 3]) g.room.vote(g.tokens[i], g.id(6));
  g.host(); // 개표
  g.host(); // 최후의 반론
  g.host(); // 찬반 투표
  for (const i of [0, 1, 2, 3]) g.room.finalVote(g.tokens[i], true);
  g.host(); // 처형
  assert.equal(g.room.players[6].alive, false);
  g.host(); // 처형 결과 표시 종료
  assert.equal(g.v(3).players.filter(p => p.alive).length, 6);
  assert.equal(g.v(3).winner, null);
  assert.equal(g.v(3).phase, 'night');
  g.room.destroy();
}
{
  // 게임 종료는 사람 수가 아니라 표 수로: 정치인은 2표
  const g=setup(['mafia','mafia','mafia','politician','citizen','citizen','citizen','citizen','citizen','citizen']);
  const kill=(...ids:number[])=>ids.forEach(i=>g.room.players[i].alive=false);
  kill(6,7,8,9); // 마피아 3 vs 정치인+시민2 = 3명이지만 4표
  assert.equal(g.r.checkWin(),false,'3:3 이어도 정치인 포함이면 3표:4표라 계속');
  kill(5); // 마피아 3 vs 정치인+시민1 = 3표
  assert.equal(g.r.checkWin(),true);assert.equal(g.room.winner,'mafia','3표:3표면 마피아 승리');
}
{
  // 정치인이 깡패에게 지목당한 날에도 종료 판정은 원래 2표로
  const g=setup(['mafia','mafia','politician','gangster','citizen']);
  g.room.players[3].alive=false;g.room.players[4].alive=false; // 마피아 2 vs 정치인 = 2표:2표
  g.r.threatened.add(g.id(2));
  assert.equal(g.r.checkWin(),true);assert.equal(g.room.winner,'mafia');
  const h=setup(['mafia','politician','gangster','citizen','citizen']);
  h.room.players[2].alive=false;h.room.players[3].alive=false;h.room.players[4].alive=false; // 마피아 1 vs 정치인 = 1표:2표
  h.r.threatened.add(h.id(1));
  assert.equal(h.r.checkWin(),false,'협박당해도 종료 판정에서는 2표');
}
{
  // 스파이 조사에만 광대를 시민으로 표시한다. 기자 특종은 실제 직업을 공개한다.
  for (const publish of [false, true]) {
    const g = setup(['mafia','spy','jester','reporter','citizen','citizen']);
    g.choose(1,2); g.dummies();
    g.room.hostSkipNightStep(g.tokens[0]);
    if (publish) g.choose(3,2);
    else g.room.nightPass(g.tokens[3]);
    g.dummies();
    const result = '🕵 [P2]님의 직업은 [시민]입니다.';
    assert.equal(g.v(1).popup?.text, result);
    assert.deepEqual(g.v(1).log.filter(l => l.kind === 'result').map(l => l.text), [result]);
    assert.equal(g.v(2).me.role, 'jester');
    assert.equal(g.v(1).players[2].role, publish ? 'jester' : undefined);
    for (const [i] of g.tokens.entries()) {
      assert.equal(g.v(i).log.some(l => l.kind === 'reveal' && l.text.includes('[P2]님의 직업은 [광대]')), publish);
      if (i !== 1) assert.ok(!g.v(i).log.some(l => l.text === result));
    }
    g.room.destroy();
  }
}
{
  // 일반 직업은 실제 직업을 알려줌
  const g=setup(['mafia','spy','police','citizen','citizen']);
  g.choose(1,2);g.dummies();while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  assert.equal(g.v(1).popup!.text,'🕵 [P2]님의 직업은 [경찰]입니다.');
  assert.equal(g.r.spyContacted.size,0);
}
{
  const g=setup(['mafia','spy','citizen','citizen','citizen']);
  g.room.players[0].alive=false;assert.equal(g.r.checkWin(),true);assert.equal(g.room.winner,'citizen');
}
{
  const g=setup(['mafia','politician','police','citizen','citizen']);
  while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);g.host();
  g.room.vote(g.tokens[0],g.id(1));g.room.vote(g.tokens[2],g.id(1));
  g.host();assert.equal(g.v(0).voteResult!.reason,'notEnough');g.host();
  while(g.room.phase==='night')g.room.hostSkipNightStep(g.tokens[0]);
  g.host();for(const i of [0,2,3])g.room.vote(g.tokens[i],g.id(1));
  g.host();g.host();g.host();for(const i of [0,2,3,4])g.room.finalVote(g.tokens[i],true);
  assert.equal(g.room.phase,'final','all submitted still awaits host');g.host();
  assert.equal(g.room.players[1].alive,true,'politician immune');
}
{
  // 낮 토론 시간: 방장이 대기실에서 설정, 낮에 한 사람당 한 번 ±15초, 시간이 끝나면 자동 투표
  const room = new Room('T2', () => {});
  const t = [0,1,2,3,4].map(i=>`timer-token-${i}-xxxxxxxxxxxx`);
  t.forEach((x,i)=>room.join(x,`P${i}`,`s${i}`));
  assert.throws(()=>room.setDiscussionSec(t[1],60),'방장만');
  room.setDiscussionSec(t[0],60);assert.equal(room.viewFor(t[1]).discussionSec,60);
  room.setDiscussionSec(t[0],5);assert.equal(room.discussionSec,30,'최소 30초');
  room.setDiscussionSec(t[0],90);
  assert.equal(room.voteSec,30,'투표 시간 기본 30초');
  assert.throws(()=>room.setVoteSec(t[1],60),'방장만');
  room.setVoteSec(t[0],3);assert.equal(room.voteSec,10,'최소 10초');
  room.setVoteSec(t[0],45);assert.equal(room.viewFor(t[2]).voteSec,50,'10초 단위');
  room.setVoteSec(t[0],40);
  room.updateSettings(t[0],{mafia:1,police:0,doctor:0});room.start(t[0]);
  room.players.forEach((p,i)=>p.role=i===0?'mafia':'citizen'); // 직업 고정 (무작위면 처형 대상이 마피아일 때 게임이 끝나 버림)
  assert.equal(room.phase,'night');
  room.hostSkipNightStep(t[0]);
  assert.equal(room.phase,'day');
  const left=()=>room.viewFor(t[0]).timeLeftMs!;
  assert.ok(left()>89000&&left()<=90000);
  assert.equal(room.viewFor(t[1]).canAdjustTime,true);
  room.adjustTime(t[1],1);assert.ok(left()>104000,'+15초');
  assert.equal(room.viewFor(t[1]).canAdjustTime,false);
  assert.throws(()=>room.adjustTime(t[1],-1),'하루에 한 번, 둘 중 하나만');
  room.adjustTime(t[2],-1);assert.ok(left()>89000&&left()<=90000,'-15초');
  assert.ok(room.viewFor(t[3]).log.some(l=>l.text==='⏰ [P1]님이 토론 시간을 15초 늘렸습니다.'));
  for(const i of [3,4,0])room.adjustTime(t[i],-1);
  assert.ok(left()>=44000&&left()<=45000);
  fire();assert.equal(room.phase,'vote','시간이 끝나면 자동으로 투표');
  assert.ok(room.viewFor(t[0]).timeLeftMs!>39000&&room.viewFor(t[0]).timeLeftMs!<=40000,'투표 시간 40초');
  assert.throws(()=>room.adjustTime(t[1],1));
  // 투표 시간이 끝나면 자동 개표
  for(const x of t)room.vote(x,room.players[1].id);
  fire();assert.equal(room.phase,'voteResult','투표 시간이 끝나면 자동 개표');
  // 투표 결과 5초 → 최후의 반론 30초 → 찬반 투표(투표 시간) → 처형 결과 5초 → 밤
  assert.ok(room.viewFor(t[0]).timeLeftMs!>4000&&room.viewFor(t[0]).timeLeftMs!<=5000,'결과 5초');
  fire();assert.equal(room.phase,'defense','결과 화면 뒤 자동으로 최후의 반론');
  assert.ok(room.viewFor(t[0]).timeLeftMs!>29000);
  fire();assert.equal(room.phase,'final');
  assert.ok(room.viewFor(t[0]).timeLeftMs!>39000&&room.viewFor(t[0]).timeLeftMs!<=40000,'찬반 투표도 투표 시간');
  room.finalVote(t[0],true);room.finalVote(t[2],true);
  fire();assert.equal(room.phase,'execution','찬반 투표 시간이 끝나면 자동 개표');
  assert.ok(room.viewFor(t[0]).timeLeftMs!>4000&&room.viewFor(t[0]).timeLeftMs!<=5000,'처형 결과 5초');
  fire();assert.equal(room.phase,'night','처형 결과 뒤 자동으로 밤');
  // 밤: 15초 안에 다음을 안 누르면 누른 것으로 처리. 능력 사용자는 직접 골라야 넘어감
  const mafia=room.players.findIndex(p=>p.role==='mafia'&&p.alive);
  assert.ok(room.viewFor(t[0]).timeLeftMs!>14000);
  fire();
  assert.equal(room.phase,'night','마피아가 안 골랐으면 그대로');
  assert.ok(room.players.every((p,i)=>!p.alive||i===mafia||room.viewFor(t[i]).night!.done),'나머지는 자동으로 다음');
  const target=room.players.find(p=>p.alive&&p.role!=='mafia')!;
  room.nightPick(t[mafia],target.id);
  assert.equal(room.phase,'day');assert.equal(target.alive,false);
  // 다음 날 낮: 시간 조절 다시 가능 (사망자는 불가)
  const deadIdx=room.players.indexOf(target);
  assert.throws(()=>room.adjustTime(t[deadIdx],1));
  assert.equal(room.viewFor(t[deadIdx]).canAdjustTime,false);
  assert.equal(room.players[1].alive,false,'찬반 투표 찬성 2 > 반대 0 이라 처형됨');
  const aliveIdx=room.players.findIndex(p=>p.alive);
  assert.equal(room.viewFor(t[aliveIdx]).canAdjustTime,true);
  // 투표가 무효면 결과 5초 뒤 바로 밤
  fire();fire();assert.equal(room.phase,'voteResult');fire();assert.equal(room.phase,'night');
}

// 군인: 마피아 공격을 한 번 버티고 모두에게 공개, 두 번째 공격에 사망
{
  const {room,r,tokens,id,v,step,choose,dummies}=setup(['mafia','soldier','doctor','citizen','citizen','citizen']);
  step('mafia');choose(0,1);dummies();step('doctor');choose(2,3);dummies();
  assert.equal(room.phase,'day');
  assert.equal(room.players[1].alive,true,'군인은 첫 공격을 버팀');
  assert.equal(v(4).players[1].role,'soldier','모두에게 군인 공개');
  assert.ok(v(4).log.some(l=>l.kind==='reveal'&&l.text.includes('군인')));
  assert.equal(v(4).players[2].role,undefined,'다른 사람 직업은 그대로 비공개');
  fireRoom(r);fireRoom(r);fireRoom(r);assert.equal(room.phase,'night');
  step('mafia');choose(0,1);dummies();step('doctor');choose(2,4);dummies();
  assert.equal(room.players[1].alive,false,'두 번째 공격에는 사망');
}
// 군인: 의사가 치료하면 버티기를 쓰지 않음, 깡패에게 맞은 밤에는 버티지 못함
{
  const {room,r,v,step,choose,dummies}=setup(['mafia','soldier','doctor','gangster','citizen','citizen','citizen']);
  step('mafia');choose(0,1);dummies();step('doctor');choose(2,1);dummies();
  assert.equal(room.players[1].alive,true);
  assert.equal(r.soldierArmorUsed.size,0,'치료받으면 버티기 그대로');
  assert.equal(v(4).players[1].role,undefined,'치료받으면 공개되지 않음');
  fireRoom(r);fireRoom(r);fireRoom(r);assert.equal(room.phase,'night');
  step('gangster');choose(3,1);dummies();step('mafia');choose(0,1);dummies();step('doctor');choose(2,4);dummies();
  assert.equal(room.players[1].alive,false,'협박당한 밤에는 버티지 못함');
}
// 기자: 고른 사람의 직업이 다음 아침 모두에게 공개, 게임당 1번, 스킵 가능
{
  const {room,r,tokens,id,v,step,choose}=setup(['mafia','reporter','doctor','citizen','citizen','citizen']);
  step('reporter');
  assert.equal(v(1).night!.status,'pick');assert.equal(v(1).night!.canPass,true);
  assert.equal(v(3).night!.canPass,false);
  assert.throws(()=>room.nightPass(tokens[3]),'기자만 스킵');
  assert.throws(()=>choose(1,1),'자기 자신은 불가');
  choose(1,0);
  assert.equal(v(3).players[0].role,undefined,'밤에는 아직 비공개');
  for(let i=0;i<6;i++) if(v(i).night?.canNext) room.nightNext(tokens[i]);
  assert.equal(room.phase,'day');
  for(let i=2;i<6;i++) assert.equal(v(i).players[0].role,'mafia','아침에 모두에게 공개');
  assert.ok(v(3).log.some(l=>l.kind==='reveal'&&l.text.includes('[P0]님의 직업은 [마피아]')));
  assert.ok(v(1).log.some(l=>l.kind==='private'&&l.text.includes('취재')));
  assert.ok(!v(3).log.some(l=>l.text.includes('취재')));
  fireRoom(r);fireRoom(r);fireRoom(r);assert.equal(room.phase,'night');
  step('reporter');
  assert.equal(v(1).night!.status,'used','두 번째 밤에는 사용 불가');
  assert.throws(()=>choose(1,2));
}
{
  const {room,r,tokens,v,step,choose}=setup(['mafia','reporter','doctor','citizen','citizen','citizen']);
  step('reporter');
  room.nightPass(tokens[1]);
  assert.throws(()=>choose(1,0),'스킵 후에는 선택 불가');
  assert.equal(v(1).night!.done,true);
  for(let i=0;i<6;i++) if(v(i).night?.canNext) room.nightNext(tokens[i]);
  assert.equal(room.phase,'day');
  assert.ok(!v(3).log.some(l=>l.kind==='reveal'));
  fireRoom(r);fireRoom(r);fireRoom(r);step('reporter');
  assert.equal(v(1).night!.status,'pick','스킵하면 다음 밤에 다시 쓸 수 있음');
  // 15초 지나면 기자도 스킵한 것으로 처리
  fireRoom(r);assert.equal(room.phase,'day');assert.equal(r.reporterUsed.size,0);
}

// 300 complete games through public manual progression methods.
const results: Record<string,number>={};
for(let run=0;run<300;run++) {
  const g=setup(run%2 ? ['mafia','spy','doctor','police','gangster','citizen','citizen','citizen']
    : ['mafia','mafia','spy','doctor','police','gangster','soldier','reporter','citizen','citizen']);
  let guard=0;
  while(g.room.phase!=='ended' && guard++<1500) {
    if(g.room.phase==='night') {
      const active=g.tokens.map((t,i)=>({t,i,v:g.v(i)})).filter(x=>x.v.night!.status==='pick');
      const target=g.room.players.find(p=>p.alive && active.every(x=> {
        const n=x.v.night!;
        return n.step==='doctor' ? p.id!==n.blockedTarget : n.step==='mafia' ? !g.r.isMafiaSide(p)
          : n.step==='reporter' ? p.role!==n.step && !g.r.revealed.has(p.id) : p.role!==n.step;
      }));
      if(active.length && !target) {g.room.hostSkipNightStep(g.tokens[0]);continue;}
      g.dummies();
      const at=`${g.room.day}-${g.r.stepIndex}-${g.room.phase}`;
      if(g.r.nightStep==='reporter' && Math.random()<0.5){for(const x of active)g.room.nightPass(x.t);continue;}
      for(const x of active){
        if(`${g.room.day}-${g.r.stepIndex}-${g.room.phase}`!==at)break;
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
