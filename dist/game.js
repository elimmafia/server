import { randomBytes, randomInt } from 'node:crypto';
import { DEFAULT_SETTINGS, DEFENSE_SEC, RESULT_SEC, DISCUSSION_SEC, VOTE_SEC, NIGHT_NEXT_SEC, TIME_ADJUST_SEC, MAX_PLAYERS, MIN_PLAYERS, NIGHT_ORDER, } from './types.js';
export class GameError extends Error {
}
export const ROLE_NAMES = {
    mafia: '마피아',
    spy: '스파이',
    citizen: '시민',
    police: '경찰',
    doctor: '의사',
    politician: '정치인',
    gangster: '깡패',
    soldier: '군인',
    reporter: '기자',
};
const SETTING_LIMITS = {
    mafia: [1, 3],
    spy: [0, 1],
    police: [0, 2],
    doctor: [0, 2],
    politician: [0, 1],
    gangster: [0, 1],
    soldier: [0, 1],
    reporter: [0, 1],
};
function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}
export class Room {
    onChange;
    code;
    hostId = '';
    players = [];
    settings = { ...DEFAULT_SETTINGS };
    phase = 'lobby';
    day = 0;
    endsAt = null;
    winner = null;
    lastActive = Date.now();
    picks = new Map();
    /** 능력이 없는 생존자 중 이번 차례에 '다음'을 누른 사람 */
    nextPressed = new Set();
    lastHeals = new Map();
    // 밤
    nightSteps = [];
    stepIndex = 0;
    mafiaTarget = null;
    doctorTargets = new Map();
    policeChecks = new Map();
    spyChecks = new Map();
    spyContacted = new Set(); // 마피아와 접선한 스파이
    /** 밤 동안 쌓아두었다가 아침에 한 번에 알려주는 능력 결과/행동 기록 */
    morningLogs = [];
    /** 오늘 밤 접선에 성공한 스파이 (아침부터 마피아팀으로 합류) */
    newContacts = new Set();
    /** 깡패에게 지목당한 사람: 다음 날 투표 무효 + 그날 밤까지 능력 사용 불가 */
    threatened = new Set();
    /** 모두에게 직업이 공개된 사람 (군인이 공격을 버텼거나, 기자가 특종을 냄) */
    revealed = new Set();
    /** 오늘 밤 기자가 고른 사람: 아침에 공개 */
    pendingReveals = new Set();
    /** 이미 특종을 낸 기자 (게임당 1번) */
    reporterUsed = new Set();
    /** 이미 공격을 한 번 버틴 군인 */
    soldierArmorUsed = new Set();
    // 낮
    votes = new Map();
    voteResult = null;
    accusedId = null;
    finalVotes = new Map();
    // 기록
    log = [];
    seq = 0;
    constructor(code, onChange) {
        this.onChange = onChange;
        this.code = code;
    }
    // ───────────────────────── 헬퍼 ─────────────────────────
    emit() {
        this.lastActive = Date.now();
        this.onChange(this);
    }
    byToken(token) {
        const p = this.players.find((x) => x.token === token);
        if (!p)
            throw new GameError('방에 참가하지 않은 플레이어입니다.');
        return p;
    }
    byId(id) {
        return this.players.find((x) => x.id === id);
    }
    alive() {
        return this.players.filter((p) => p.alive);
    }
    /** 마피아 + 접선한 스파이 = 마피아 팀 (승패 계산용. 처치 대상은 마피아만 정함) */
    isMafiaSide(p) {
        return p.role === 'mafia' || (p.role === 'spy' && this.spyContacted.has(p.id));
    }
    mafiaSideIds() {
        return this.players.filter((p) => this.isMafiaSide(p)).map((p) => p.id);
    }
    addLog(text, kind = 'system', to) {
        this.log.push({ id: ++this.seq, day: this.day, text, kind, to });
        if (this.log.length > 300)
            this.log.shift();
    }
    requireHost(token) {
        const p = this.byToken(token);
        if (p.id !== this.hostId)
            throw new GameError('방장만 할 수 있습니다.');
        return p;
    }
    /** 원래 가진 표 수: 정치인 2표, 나머지 1표 (게임 종료 판정에 사용) */
    baseVotes(p) {
        return p.role === 'politician' ? 2 : 1;
    }
    /** 이번 투표에서 실제로 세는 표: 깡패에게 지목당한 사람은 무효(0표) */
    voteWeight(p) {
        if (this.threatened.has(p.id))
            return 0;
        return this.baseVotes(p);
    }
    // ───────────────────────── 타이머 ─────────────────────────
    discussionSec = DISCUSSION_SEC.default;
    voteSec = VOTE_SEC.default;
    timer = null;
    /** 오늘 낮에 시간 늘리기/줄이기를 쓴 사람 */
    timeAdjusted = new Set();
    clearTimer() {
        if (this.timer)
            clearTimeout(this.timer);
        this.timer = null;
        this.endsAt = null;
    }
    /** ms 뒤에 fn 실행. 단계가 바뀌면(setPhase) 자동 취소된다 */
    schedule(ms, fn) {
        this.clearTimer();
        this.endsAt = Date.now() + ms;
        const t = setTimeout(() => {
            if (this.timer !== t)
                return;
            this.timer = null;
            this.endsAt = null;
            try {
                fn();
            }
            catch (e) {
                console.error('timer error', e);
            }
            this.emit();
        }, ms);
        t.unref?.();
        this.timer = t;
    }
    setPhase(phase, _seconds) {
        this.phase = phase;
        this.clearTimer();
    }
    destroy() {
        this.clearTimer();
    }
    // 낮 이후 단계는 모두 시간으로 자동 진행 (방장이 넘기는 버튼 없음):
    // 토론 → 투표 → 투표 결과(5초) → 최후의 반론(30초) → 찬반 투표 → 처형 결과(5초) → 밤
    // ───────────────────────── 로비 ─────────────────────────
    join(token, rawName, socketId) {
        const existing = this.players.find((p) => p.token === token);
        if (existing) {
            existing.socketId = socketId;
            existing.connected = true;
            this.emit();
            return existing;
        }
        if (this.phase !== 'lobby')
            throw new GameError('이미 게임이 진행 중입니다.');
        if (this.players.length >= MAX_PLAYERS)
            throw new GameError(`방이 가득 찼습니다 (최대 ${MAX_PLAYERS}명).`);
        const name = rawName.trim().slice(0, 12);
        if (!name)
            throw new GameError('이름을 입력하세요.');
        if (this.players.some((p) => p.name === name))
            throw new GameError('이미 사용 중인 이름입니다.');
        const player = {
            id: randomBytes(4).toString('hex'),
            token,
            name,
            socketId,
            connected: true,
            alive: true,
            role: null,
        };
        this.players.push(player);
        if (!this.hostId || !this.byId(this.hostId))
            this.hostId = player.id;
        this.emit();
        return player;
    }
    disconnect(socketId) {
        const p = this.players.find((x) => x.socketId === socketId);
        if (!p)
            return;
        p.socketId = null;
        p.connected = false;
        this.emit();
    }
    leave(token) {
        const p = this.byToken(token);
        if (this.phase === 'lobby') {
            this.players = this.players.filter((x) => x !== p);
        }
        else {
            p.socketId = null;
            p.connected = false;
        }
        if (this.hostId === p.id) {
            const next = this.players.find((x) => x !== p && x.connected) ?? this.players.find((x) => x !== p);
            this.hostId = next?.id ?? '';
        }
        this.emit();
    }
    kick(token, targetId) {
        this.requireHost(token);
        if (this.phase !== 'lobby')
            throw new GameError('대기실에서만 강퇴할 수 있습니다.');
        const t = this.byId(targetId);
        if (!t || t.id === this.hostId)
            return null;
        this.players = this.players.filter((x) => x !== t);
        this.emit();
        return t.socketId;
    }
    updateSettings(token, patch) {
        this.requireHost(token);
        if (this.phase !== 'lobby')
            throw new GameError('대기실에서만 설정을 바꿀 수 있습니다.');
        for (const key of Object.keys(SETTING_LIMITS)) {
            const v = patch[key];
            if (typeof v !== 'number' || !Number.isFinite(v))
                continue;
            const [min, max] = SETTING_LIMITS[key];
            this.settings[key] = Math.max(min, Math.min(max, Math.round(v)));
        }
        this.emit();
    }
    setDiscussionSec(token, sec) {
        this.discussionSec = this.checkTimeSetting(token, sec, DISCUSSION_SEC);
        this.emit();
    }
    setVoteSec(token, sec) {
        this.voteSec = this.checkTimeSetting(token, sec, VOTE_SEC);
        this.emit();
    }
    checkTimeSetting(token, sec, { min, max, step }) {
        this.requireHost(token);
        if (this.phase !== 'lobby')
            throw new GameError('대기실에서만 설정을 바꿀 수 있습니다.');
        if (typeof sec !== 'number' || !Number.isFinite(sec))
            throw new GameError('잘못된 값입니다.');
        return Math.max(min, Math.min(max, Math.round(sec / step) * step));
    }
    static validateRoles(s, playerCount) {
        if (playerCount < MIN_PLAYERS)
            return `최소 ${MIN_PLAYERS}명이 필요합니다.`;
        const special = s.mafia + s.spy + s.police + s.doctor + s.politician + s.gangster + s.soldier + s.reporter;
        if (special > playerCount)
            return '직업 수가 인원보다 많습니다.';
        if ((s.mafia + s.spy) * 2 >= playerCount)
            return '마피아팀(마피아+스파이)은 전체 인원의 절반보다 적어야 합니다.';
        return null;
    }
    start(token) {
        this.requireHost(token);
        if (this.phase !== 'lobby' && this.phase !== 'ended')
            throw new GameError('이미 게임이 진행 중입니다.');
        const err = Room.validateRoles(this.settings, this.players.length);
        if (err)
            throw new GameError(err);
        const s = this.settings;
        const roles = [];
        const add = (role, n) => {
            for (let i = 0; i < n; i++)
                roles.push(role);
        };
        add('mafia', s.mafia);
        add('spy', s.spy);
        add('police', s.police);
        add('doctor', s.doctor);
        add('politician', s.politician);
        add('gangster', s.gangster);
        add('soldier', s.soldier);
        add('reporter', s.reporter);
        add('citizen', this.players.length - roles.length);
        const shuffled = shuffle(roles);
        this.log = [];
        this.winner = null;
        this.day = 1;
        this.threatened.clear();
        this.spyContacted.clear();
        this.revealed.clear();
        this.pendingReveals.clear();
        this.reporterUsed.clear();
        this.soldierArmorUsed.clear();
        this.players.forEach((p, i) => {
            p.alive = true;
            p.role = shuffled[i];
        });
        // 이번 게임에 존재하는 직업의 차례만 진행 (죽어도 차례는 계속 진행됨)
        this.nightSteps = NIGHT_ORDER.filter((r) => s[r] > 0);
        this.addLog(`게임이 시작되었습니다. (${this.players.length}명)`);
        for (const p of this.players) {
            this.addLog(`당신의 직업은 [${ROLE_NAMES[p.role]}]입니다.`, 'private', [p.id]);
        }
        const mafia = this.players.filter((p) => p.role === 'mafia');
        if (mafia.length > 1) {
            this.addLog(`동료 마피아: ${mafia.map((m) => m.name).join(', ')}`, 'private', mafia.map((m) => m.id));
        }
        this.picks.clear();
        this.nextPressed.clear();
        this.lastHeals.clear();
        this.votes.clear();
        this.finalVotes.clear();
        this.voteResult = null;
        this.accusedId = null;
        // 첫날 밤부터 바로 능력 사용
        this.startNight();
        this.emit();
    }
    /** 방장이 게임을 중단하거나, 종료 후 대기실로 돌아감 */
    backToLobby(token) {
        this.requireHost(token);
        this.setPhase('lobby');
        this.day = 0;
        this.winner = null;
        this.accusedId = null;
        this.voteResult = null;
        this.threatened.clear();
        this.spyContacted.clear();
        this.revealed.clear();
        this.pendingReveals.clear();
        this.reporterUsed.clear();
        this.soldierArmorUsed.clear();
        this.log = [];
        this.players = this.players.filter((p) => p.connected);
        for (const p of this.players) {
            p.alive = true;
            p.role = null;
        }
        if (!this.byId(this.hostId))
            this.hostId = this.players[0]?.id ?? '';
        this.emit();
    }
    // ───────────────────────── 밤 ─────────────────────────
    get nightStep() {
        return this.phase === 'night' ? (this.nightSteps[this.stepIndex] ?? null) : null;
    }
    startNight() {
        this.morningLogs = [];
        this.newContacts.clear();
        this.pendingReveals.clear();
        this.mafiaTarget = null;
        this.doctorTargets.clear();
        this.policeChecks.clear();
        this.threatened.clear(); // 어제 협박은 낮까지만. 오늘 밤 깡패가 새로 지목함
        this.spyChecks.clear();
        this.accusedId = null;
        this.voteResult = null;
        this.votes.clear();
        this.finalVotes.clear();
        this.stepIndex = 0;
        this.addLog(`🌙 ${this.day}번째 밤이 되었습니다.`);
        this.resetStepProgress();
        this.setPhase('night');
        this.startStepTimer();
    }
    /** 밤 차례마다 15초 안에 '다음'을 안 누른 사람은 누른 것으로 처리 (능력 사용자는 직접 골라야 함) */
    startStepTimer() {
        const at = `${this.day}-${this.stepIndex}`;
        this.schedule(NIGHT_NEXT_SEC * 1000, () => {
            if (this.phase !== 'night' || `${this.day}-${this.stepIndex}` !== at)
                return;
            for (const p of this.players) {
                const st = this.nightStatus(p);
                // 기자는 능력이 선택이라 시간이 지나면 스킵한 것으로 처리
                if (st !== 'dead' && (st !== 'pick' || this.nightStep === 'reporter'))
                    this.nextPressed.add(p.id);
            }
            this.advanceIfStepDone();
        });
    }
    resetStepProgress() {
        this.picks.clear();
        this.nextPressed.clear();
    }
    nextNightStep() {
        this.resetStepProgress();
        this.stepIndex += 1;
        if (this.stepIndex >= this.nightSteps.length)
            this.resolveNight();
        else
            this.startStepTimer();
    }
    isMyStep(p, step) {
        return !!step && (step === 'mafia' ? this.isMafiaSide(p) : p.role === step);
    }
    /**
     * 사망자는 밤에 아무것도 하지 않는다. 생존자 중 이번 차례 직업이면 'pick',
     * 나머지는 '다음'을 한 번 누른다 (협박/접선으로 능력을 못 쓰는 경우 포함).
     */
    nightStatus(p) {
        if (!p.alive)
            return 'dead';
        if (!this.isMyStep(p, this.nightStep))
            return 'wait';
        if (this.threatened.has(p.id))
            return 'blocked';
        if (this.nightStep === 'spy' && this.spyContacted.has(p.id))
            return 'contacted';
        if (this.nightStep === 'reporter' && this.reporterUsed.has(p.id))
            return 'used';
        // 스파이는 처치 대상을 정하지 못하고 추천만 한다. 정할 마피아가 없으면 스파이도 다음만 누름
        if (this.nightStep === 'mafia' && p.role === 'spy' && !this.hasDecidingMafia())
            return 'wait';
        return 'pick';
    }
    /** 오늘 밤 처치 대상을 정할 수 있는 마피아(살아있고 협박당하지 않음)가 있는지 */
    hasDecidingMafia() {
        return this.players.some(p => p.alive && p.role === 'mafia' && !this.threatened.has(p.id));
    }
    /** 실제로 능력을 쓰는 사람 (살아있고, 협박/접선 상태가 아닌 이번 차례 직업) */
    actors() { return this.players.filter(p => this.nightStatus(p) === 'pick'); }
    /**
     * 대상을 결정하는 사람. 마피아 차례에는 협박당하지 않은 살아있는 마피아끼리만 합의한다
     * (접선한 스파이의 선택은 마피아에게 추천으로만 보임 → 스파이 정체가 드러나지 않음).
     * 정할 마피아가 없으면 그날 밤은 아무도 죽지 않는다.
     */
    deciders(actors = this.actors()) {
        return this.nightStep === 'mafia' ? actors.filter(p => p.role === 'mafia') : actors;
    }
    /** 결정권자 전원이 같은 대상을 골랐으면 그 대상 (혼자면 고르는 즉시) */
    agreedTarget(actors = this.actors()) {
        const d = this.deciders(actors);
        const id = d.length ? this.picks.get(d[0].id) : undefined;
        return id && d.every(p => this.picks.get(p.id) === id) ? this.byId(id) ?? null : null;
    }
    actorsAgreed(actors = this.actors()) {
        return !!this.agreedTarget(actors);
    }
    stepDoneFor(p) {
        const status = this.nightStatus(p);
        if (status === 'dead')
            return true;
        if (status === 'pick')
            return this.actorsAgreed() || (this.nightStep === 'reporter' && this.nextPressed.has(p.id));
        return this.nextPressed.has(p.id);
    }
    /** 살아있는 모든 사람이 할 일을 마치면 다음 차례로 (사망자는 기다리지 않음) */
    advanceIfStepDone() {
        if (this.players.every(p => this.stepDoneFor(p))) {
            this.applyNightStep(this.actors());
            this.nextNightStep();
        }
    }
    nightPick(token, targetId) {
        const me = this.byToken(token);
        if (this.nightStatus(me) !== 'pick')
            throw new GameError('지금은 선택할 수 없습니다.');
        const target = this.byId(targetId);
        if (!target?.alive)
            throw new GameError('살아있는 사람을 선택하세요.');
        const step = this.nightStep;
        // 마피아는 스파이의 정체를 모르므로 스파이를 고르는 것도 막지 않는다 (막으면 정체가 드러남)
        if (step === 'mafia' && (target.role === 'mafia' || target.id === me.id))
            throw new GameError('같은 마피아 팀은 선택할 수 없습니다.');
        if (step !== 'mafia' && step !== 'doctor' && target.role === step)
            throw new GameError('같은 직업은 선택할 수 없습니다.');
        if (step === 'doctor' && this.lastHeals.get(me.id) === target.id)
            throw new GameError('연속으로 같은 사람을 치료할 수 없습니다.');
        if (this.actorsAgreed() || this.nextPressed.has(me.id))
            throw new GameError('이미 선택을 마쳤습니다.');
        if (step === 'reporter' && this.revealed.has(target.id))
            throw new GameError('이미 직업이 공개된 사람입니다.');
        // 사람을 누르면 바로 선택 완료 (동료가 있으면 모두 같은 사람을 고르는 순간 완료)
        this.picks.set(me.id, targetId);
        this.advanceIfStepDone();
        this.emit();
    }
    /** (기자) 이번 밤에는 특종을 내지 않고 넘어감 */
    nightPass(token) {
        const me = this.byToken(token);
        if (this.nightStatus(me) !== 'pick' || this.nightStep !== 'reporter')
            throw new GameError('지금은 스킵할 수 없습니다.');
        if (this.actorsAgreed() || this.nextPressed.has(me.id))
            throw new GameError('이미 완료했습니다.');
        this.nextPressed.add(me.id);
        this.advanceIfStepDone();
        this.emit();
    }
    nightNext(token) {
        const me = this.byToken(token);
        if (this.phase !== 'night')
            throw new GameError('밤이 아닙니다.');
        const status = this.nightStatus(me);
        if (status === 'dead')
            throw new GameError('사망한 플레이어는 밤에 누를 필요가 없습니다.');
        if (status === 'pick')
            throw new GameError('대상을 선택하세요.');
        if (this.nextPressed.has(me.id))
            throw new GameError('이미 완료했습니다. 다른 사람을 기다려 주세요.');
        this.nextPressed.add(me.id);
        this.advanceIfStepDone();
        this.emit();
    }
    /** 연결 끊김 등으로 막힌 차례를 방장이 명시적으로 건너뜀. 미완료 능력은 실행하지 않음. */
    hostSkipNightStep(token) {
        this.requireHost(token);
        if (this.phase !== 'night')
            throw new GameError('밤에만 건너뛸 수 있습니다.');
        if (this.nightStep === 'doctor')
            this.lastHeals.clear();
        this.nextNightStep();
        this.emit();
    }
    /** 밤 능력 결과는 바로 보여주지 않고 아침에 한 번에 알려줌 */
    addMorningLog(text, kind, to) {
        this.morningLogs.push({ text, kind, to });
    }
    applyNightStep(active) {
        const step = this.nightStep;
        if (step === 'doctor')
            this.lastHeals.clear();
        const target = this.agreedTarget(active);
        if (!target)
            return;
        const ids = active.map(p => p.id);
        switch (step) {
            case 'reporter':
                for (const me of active)
                    this.reporterUsed.add(me.id);
                this.pendingReveals.add(target.id);
                this.addMorningLog(`📰 [${target.name}]님의 직업을 취재했습니다.`, 'private', ids);
                this.addMorningLog(`📰 기자의 특종! [${target.name}]님의 직업은 [${ROLE_NAMES[target.role]}]입니다.`, 'reveal');
                break;
            case 'mafia':
                this.mafiaTarget = target.id;
                this.addMorningLog(`🔪 [${target.name}]님을 처치 대상으로 정했습니다.`, 'private', ids);
                break;
            case 'doctor':
                for (const me of active) {
                    this.doctorTargets.set(me.id, target.id);
                    this.lastHeals.set(me.id, target.id);
                }
                this.addMorningLog(`💉 [${target.name}]님을 치료했습니다.`, 'private', ids);
                break;
            case 'gangster':
                // 깡패는 밤에 가장 먼저 움직이므로, 지목당한 사람은 바로 이번 밤 능력을 못 씀 (다음 날 투표도 무효)
                this.threatened.add(target.id);
                this.addMorningLog(`😠 [${target.name}]님을 협박했습니다.`, 'private', ids);
                break;
            case 'police':
                this.addMorningLog(`🚓 [${target.name}]님은 ${target.role === 'mafia' ? '마피아입니다.' : '마피아가 아닙니다.'}`, 'result', ids);
                break;
            case 'spy':
                if (target.role === 'mafia') {
                    for (const me of active)
                        this.newContacts.add(me.id);
                    const mafia = this.players.filter(p => p.role === 'mafia');
                    this.addMorningLog(`🕵 접선 성공! [${target.name}]님은 마피아입니다. 마피아는 ${mafia.map(p => `[${p.name}]`).join(', ')}님입니다. 다음 밤부터 마피아 차례에 처치 대상을 추천할 수 있습니다. (결정은 마피아가 합니다)`, 'result', ids);
                    // 마피아에게는 누가 스파이인지 알려주지 않는다
                    this.addMorningLog('🕵 스파이가 접선에 성공했습니다.', 'result', mafia.map(p => p.id));
                }
                else {
                    this.addMorningLog(`🕵 [${target.name}]님의 직업은 [${ROLE_NAMES[target.role]}]입니다.`, 'result', ids);
                }
                break;
        }
    }
    resolveNight() {
        const healed = new Set(this.doctorTargets.values());
        const victim = this.byId(this.mafiaTarget);
        this.day += 1;
        this.addLog(`☀️ ${this.day}번째 낮이 밝았습니다.`);
        if (victim && victim.alive) {
            if (healed.has(victim.id)) {
                this.addLog(`💉 의사가 피해자 치료에 성공했습니다!`, 'save');
            }
            else if (victim.role === 'soldier' && !this.soldierArmorUsed.has(victim.id) && !this.threatened.has(victim.id)) {
                // 군인은 공격을 한 번 버티고 모두에게 정체가 드러남 (깡패에게 맞은 밤에는 버티지 못함)
                this.soldierArmorUsed.add(victim.id);
                this.revealed.add(victim.id);
                this.addLog(`🪖 [${victim.name}]님은 군인이라 마피아의 공격을 버텼습니다! 다음 공격은 버티지 못합니다.`, 'reveal');
            }
            else {
                victim.alive = false;
                this.addLog(`🔪 [${victim.name}]님이 마피아에게 살해당했습니다.`, 'death');
            }
        }
        else {
            this.addLog('조용한 밤이 지나갔습니다. 아무도 죽지 않았습니다.');
        }
        // 어젯밤 깡패에게 지목당한 사람: 오늘 낮까지 말할 수 없고 투표 무효
        this.threatened = new Set([...this.threatened].filter((id) => this.byId(id)?.alive));
        for (const id of this.threatened) {
            this.addLog('😠 어젯밤 깡패에게 지목당했습니다. 어젯밤 능력을 쓰지 못했고, 오늘은 말할 수 없으며 투표는 무효 처리됩니다.', 'private', [id]);
        }
        // 지난 밤 능력 결과를 아침에 한 번에 공개 (접선도 이때부터 적용)
        for (const id of this.newContacts)
            this.spyContacted.add(id);
        this.newContacts.clear();
        for (const id of this.pendingReveals)
            this.revealed.add(id);
        this.pendingReveals.clear();
        for (const l of this.morningLogs)
            this.addLog(l.text, l.kind, l.to);
        this.morningLogs = [];
        if (this.checkWin())
            return;
        this.startDay();
    }
    /** 낮 토론 시작: 정해진 시간이 지나면 자동으로 투표 시작 */
    startDay() {
        this.setPhase('day');
        this.timeAdjusted.clear();
        this.schedule(this.discussionSec * 1000, () => {
            if (this.phase === 'day')
                this.startVote();
        });
    }
    /** 낮 동안 한 사람당 한 번, 토론 시간을 15초 늘리거나 줄임 (둘 중 하나만) */
    adjustTime(token, dir) {
        const me = this.byToken(token);
        if (this.phase !== 'day' || !this.endsAt)
            throw new GameError('토론 시간에만 쓸 수 있습니다.');
        if (!me.alive)
            throw new GameError('사망한 플레이어입니다.');
        if (this.timeAdjusted.has(me.id))
            throw new GameError('시간 조절은 하루에 한 번만 쓸 수 있습니다.');
        const up = dir > 0;
        // 줄여도 최소 5초는 남김
        const left = Math.max(5000, this.endsAt - Date.now() + (up ? 1 : -1) * TIME_ADJUST_SEC * 1000);
        this.timeAdjusted.add(me.id);
        this.addLog(`⏰ [${me.name}]님이 토론 시간을 ${TIME_ADJUST_SEC}초 ${up ? '늘렸습니다' : '줄였습니다'}.`);
        this.schedule(left, () => {
            if (this.phase === 'day')
                this.startVote();
        });
        this.emit();
    }
    // ───────────────────────── 낮 / 투표 ─────────────────────────
    /** 투표 화면은 살아있는 모두에게 똑같이 보임 (협박당한 사람도 투표는 하지만 무효표) */
    voters() {
        return this.alive();
    }
    startVote() {
        this.votes.clear();
        this.addLog('🗳 투표 시간입니다. 최후의 반론을 할 사람을 지목하세요.');
        this.setPhase('vote', null);
        this.schedule(this.voteSec * 1000, () => {
            if (this.phase === 'vote')
                this.resolveVote();
        });
    }
    vote(token, targetId) {
        if (this.phase !== 'vote')
            throw new GameError('투표 시간이 아닙니다.');
        const me = this.byToken(token);
        if (!me.alive)
            throw new GameError('사망한 플레이어입니다.');
        if (targetId != null) {
            const t = this.byId(targetId);
            if (!t || !t.alive)
                throw new GameError('살아있는 플레이어를 선택하세요.');
        }
        this.votes.set(me.id, targetId);
        this.emit();
    }
    resolveVote() {
        const counts = {};
        for (const [voterId, targetId] of this.votes) {
            const voter = this.byId(voterId);
            if (!voter || !targetId)
                continue;
            const w = this.voteWeight(voter);
            if (w > 0)
                counts[targetId] = (counts[targetId] ?? 0) + w;
        }
        const threshold = Math.ceil(this.alive().length / 2);
        const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        const top = sorted[0];
        let reason = 'ok';
        if (!top)
            reason = 'none';
        else if (sorted[1] && sorted[1][1] === top[1])
            reason = 'tie';
        else if (top[1] < threshold)
            reason = 'notEnough';
        this.accusedId = reason === 'ok' ? top[0] : null;
        this.voteResult = { counts, threshold, accusedId: this.accusedId, reason };
        const summary = sorted.map(([id, n]) => `${this.byId(id)?.name} ${n}표`).join(', ') || '득표 없음';
        this.addLog(`🗳 투표 결과: ${summary}`, 'vote');
        if (reason === 'ok') {
            this.addLog(`📢 [${this.byId(top[0])?.name}]님이 최후의 반론을 합니다.`, 'vote');
        }
        else {
            const why = reason === 'tie'
                ? '최다 득표가 동률이라'
                : reason === 'notEnough'
                    ? `최다 득표가 생존자 절반(${threshold}표)에 못 미쳐`
                    : '유효표가 없어';
            this.addLog(`${why} 투표가 무효 처리되었습니다. 밤이 됩니다.`, 'vote');
        }
        this.setPhase('voteResult', null);
        // 결과를 5초 보여주고 자동으로 최후의 반론(또는 밤)
        this.schedule(RESULT_SEC * 1000, () => {
            if (this.phase !== 'voteResult')
                return;
            if (this.accusedId)
                this.startDefense();
            else
                this.goNextNight();
        });
    }
    /** 최후의 반론: 30초 뒤 자동으로 찬반 투표 */
    startDefense() {
        this.setPhase('defense', null);
        this.schedule(DEFENSE_SEC * 1000, () => {
            if (this.phase === 'defense')
                this.startFinal();
        });
    }
    finalVoters() {
        return this.alive().filter((p) => p.id !== this.accusedId);
    }
    startFinal() {
        this.finalVotes.clear();
        const accused = this.byId(this.accusedId);
        this.addLog(`⚖️ [${accused?.name}]님의 처형에 대한 찬반 투표를 시작합니다.`, 'vote');
        this.setPhase('final', null);
        // 찬반 투표도 투표 시간이 끝나면 자동 개표
        this.schedule(this.voteSec * 1000, () => {
            if (this.phase === 'final')
                this.resolveFinal();
        });
    }
    finalVote(token, agree) {
        if (this.phase !== 'final')
            throw new GameError('찬반 투표 시간이 아닙니다.');
        const me = this.byToken(token);
        if (!this.finalVoters().includes(me))
            throw new GameError('투표할 수 없습니다.');
        this.finalVotes.set(me.id, !!agree);
        this.emit();
    }
    resolveFinal() {
        const accused = this.byId(this.accusedId);
        let agree = 0;
        let disagree = 0;
        for (const [voterId, v] of this.finalVotes) {
            const voter = this.byId(voterId);
            if (!voter)
                continue;
            if (v)
                agree += this.voteWeight(voter);
            else
                disagree += this.voteWeight(voter);
        }
        const result = `(찬성 ${agree} / 반대 ${disagree})`;
        if (accused && accused.alive && agree > disagree) {
            // 정치인 면제도 '능력'이므로 협박당한 날에는 적용되지 않음
            if (accused.role === 'politician' && !this.threatened.has(accused.id)) {
                this.addLog(`🏛 [${accused.name}]님은 정치인이라 투표로 처형되지 않습니다! ${result}`, 'save');
            }
            else {
                accused.alive = false;
                this.addLog(`💀 [${accused.name}]님이 투표로 처형되었습니다. ${result}`, 'death');
            }
        }
        else {
            this.addLog(`[${accused?.name}]님이 처형을 면했습니다. ${result}`, 'vote');
        }
        this.setPhase('execution', null);
        // 처형 결과를 5초 보여주고 자동으로 밤 (또는 게임 종료)
        this.schedule(RESULT_SEC * 1000, () => {
            if (this.phase === 'execution')
                this.afterExecution();
        });
    }
    afterExecution() {
        if (this.checkWin())
            return;
        this.goNextNight();
    }
    goNextNight() {
        this.startNight();
    }
    /**
     * 마피아팀 = 마피아 + 접선한 스파이. 접선 전 스파이는 나머지 쪽에 포함한다.
     * 마피아팀이 전멸하면 시민 승리.
     * 사람 수가 아니라 표 수로 비교한다: 마피아팀 표 ≥ 나머지 표면 마피아 승리 (정치인은 2표).
     * 예) 마피아 3 vs 정치인 포함 3명 → 3표 vs 4표 → 아직 안 끝남.
     * 깡패 협박은 그날 투표만 무효로 할 뿐이라, 종료 판정에서는 원래 표 수로 센다.
     */
    checkWin() {
        const alive = this.alive();
        const mafiaSide = alive.filter((p) => this.isMafiaSide(p));
        if (mafiaSide.length === 0) {
            this.endGame('citizen');
            return true;
        }
        const sum = (list) => list.reduce((n, p) => n + this.baseVotes(p), 0);
        const mafiaVotes = sum(mafiaSide);
        const otherVotes = sum(alive.filter((p) => !this.isMafiaSide(p)));
        if (mafiaVotes >= otherVotes) {
            this.endGame('mafia');
            return true;
        }
        return false;
    }
    endGame(winner) {
        this.winner = winner;
        this.addLog(winner === 'mafia' ? '🩸 마피아 팀이 승리했습니다!' : '🎉 시민 팀이 승리했습니다!');
        this.setPhase('ended', null);
    }
    // ───────────────────────── 화면 데이터 ─────────────────────────
    socketIds() {
        return this.players.filter((p) => p.socketId).map((p) => [p.socketId, p.token]);
    }
    hasConnected() {
        return this.players.some((p) => p.connected);
    }
    viewFor(token) {
        const me = this.byToken(token);
        const ended = this.phase === 'ended';
        const iAmMafiaSide = this.isMafiaSide(me);
        const step = this.nightStep;
        const status = this.phase === 'night' ? this.nightStatus(me) : 'wait';
        const active = this.phase === 'night' ? this.actors() : [];
        const myPick = this.picks.get(me.id) ?? null;
        const stepDone = step ? this.stepDoneFor(me) : false;
        // 능력 결과 팝업: 아침(낮 단계)에만, 지난 밤 내 결과를 모아서 한 번에
        const myResults = this.log.filter(l => l.kind === 'result' && l.day === this.day && l.to?.includes(me.id));
        const dayPhases = ['day', 'vote', 'voteResult', 'defense', 'final', 'execution'];
        const popup = dayPhases.includes(this.phase) && myResults.length
            ? { id: myResults[myResults.length - 1].id, text: myResults.map(l => l.text).join('\n') }
            : null;
        const voters = this.phase === 'final' ? this.finalVoters() : this.voters();
        const votedCount = this.phase === 'final'
            ? this.finalVotes.size
            : this.phase === 'vote'
                ? voters.filter((p) => this.votes.has(p.id)).length
                : 0;
        return {
            code: this.code,
            phase: this.phase,
            day: this.day,
            settings: this.settings,
            discussionSec: this.discussionSec,
            voteSec: this.voteSec,
            timeLeftMs: this.endsAt ? Math.max(0, this.endsAt - Date.now()) : null,
            canAdjustTime: this.phase === 'day' && me.alive && !!this.endsAt && !this.timeAdjusted.has(me.id),
            hostId: this.hostId,
            me: { id: me.id, name: me.name, role: me.role, alive: me.alive, isHost: me.id === this.hostId },
            players: this.players.map((p) => ({
                id: p.id,
                name: p.name,
                alive: p.alive,
                connected: p.connected,
                isHost: p.id === this.hostId,
                // 사망한 관전자에게는 모든 플레이어 직업 공개
                role: !me.alive ||
                    p.id === me.id ||
                    ended ||
                    (this.phase !== 'lobby' && this.revealed.has(p.id)) ||
                    // 마피아팀은 마피아를 서로 알지만, 접선한 스파이의 정체는 마피아에게 숨긴다
                    (iAmMafiaSide && p.role === 'mafia') ||
                    (this.phase !== 'lobby' &&
                        me.role !== 'citizen' &&
                        me.role === p.role)
                    ? (p.role ?? undefined)
                    : undefined,
            })),
            night: step ? {
                step, index: this.stepIndex, count: this.nightSteps.length, status,
                myPick,
                canNext: status !== 'pick' && status !== 'dead' && !this.nextPressed.has(me.id),
                canPass: status === 'pick' && step === 'reporter' && !this.nextPressed.has(me.id) && !this.actorsAgreed(),
                done: stepDone,
                team: status === 'pick'
                    ? active.filter(p => p.id !== me.id).map((p, i) => 
                    // 마피아에게는 스파이를 이름 없이 보여줌 (선택한 대상만 참고로 보임)
                    me.role === 'mafia' && p.role === 'spy'
                        ? { id: `hidden-${i}`, name: '스파이', pick: this.picks.get(p.id) ?? null }
                        : { id: p.id, name: p.name, pick: this.picks.get(p.id) ?? null })
                    : [],
                blockedTarget: status === 'pick' && step === 'doctor' ? this.lastHeals.get(me.id) ?? null : null,
                blockedTeammates: status === 'pick' && step === 'mafia' && me.role === 'mafia'
                    ? this.players.filter(p => p.id !== me.id && p.alive && p.role === 'mafia' && this.threatened.has(p.id)).map(p => p.name)
                    : [],
            } : null,
            popup,
            threatened: this.threatened.has(me.id) && me.alive && dayPhases.includes(this.phase),
            canVote: me.alive && voters.includes(me),
            myVote: this.votes.has(me.id) ? this.votes.get(me.id) : undefined,
            votedCount,
            voterCount: voters.length,
            voteResult: this.phase === 'vote' ? null : this.voteResult,
            accusedId: this.accusedId,
            myFinal: this.finalVotes.has(me.id) ? this.finalVotes.get(me.id) : null,
            log: this.log.filter((l) => !l.to || l.to.includes(me.id)).slice(-60).map(({ to, ...entry }) => entry),
            winner: this.winner,
        };
    }
}
