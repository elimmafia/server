export type Role = 'mafia' | 'spy' | 'citizen' | 'police' | 'doctor' | 'politician' | 'gangster' | 'soldier' | 'reporter' | 'jester';

/**
 * 밤에 차례대로 진행되는 직업 순서 (설정에 있는 직업만 진행, 죽었어도 차례는 그대로 진행).
 * 깡패가 가장 먼저 움직여서, 지목당한 사람은 그날 밤 바로 능력을 쓰지 못한다.
 */
export const NIGHT_ORDER = ['gangster', 'spy', 'mafia', 'doctor', 'police', 'reporter'] as const;
export type NightStep = (typeof NIGHT_ORDER)[number];

export type Phase =
  | 'lobby'
  | 'night' // 밤: 직업별 차례 진행
  | 'day' // 낮: 토론
  | 'vote' // 투표: 최후의 반론 대상 지목
  | 'voteResult' // 투표 결과 표시
  | 'defense' // 최후의 반론
  | 'final' // 찬반 투표
  | 'execution' // 처형 결과 표시
  | 'ended';

export interface Settings {
  mafia: number;
  spy: number;
  police: number;
  doctor: number;
  politician: number;
  gangster: number;
  soldier: number;
  reporter: number;
  jester: number;
}

export const MAX_PLAYERS = 10;
export const MIN_PLAYERS = 4;

/** 낮 토론 시간(초): 방장이 대기실에서 정함 */
export const DISCUSSION_SEC = { min: 30, max: 600, step: 30, default: 120 };
/** 투표 시간(초): 방장이 대기실에서 정함. 지목 투표와 찬반 투표에 모두 사용. 끝나면 자동으로 개표 */
export const VOTE_SEC = { min: 10, max: 180, step: 10, default: 30 };
/** 낮 동안 한 사람당 한 번, 토론 시간을 이만큼 늘리거나 줄일 수 있음 */
export const TIME_ADJUST_SEC = 15;
/** 투표 결과/처형 결과 화면을 보여주는 시간. 지나면 자동으로 다음 단계 */
export const RESULT_SEC = 5;
/** 최후의 반론 시간 */
export const DEFENSE_SEC = 30;
/** 밤에 '다음'을 이 시간 안에 안 누르면 누른 것으로 처리 */
export const NIGHT_NEXT_SEC = 15;

export const DEFAULT_SETTINGS: Settings = {
  mafia: 2,
  spy: 0,
  police: 1,
  doctor: 1,
  politician: 0,
  gangster: 0,
  soldier: 0,
  reporter: 0,
  jester: 0,
};

export interface LogEntry {
  id: number;
  day: number;
  text: string;
  kind: 'system' | 'death' | 'save' | 'private' | 'result' | 'vote' | 'reveal'; // reveal = 모두에게 직업 공개(기자/군인), result = 나만 보는 조사 결과(팝업)
  to?: string[]; // 지정되면 해당 플레이어에게만 보임
}

export interface PublicPlayer {
  id: string;
  name: string;
  alive: boolean;
  connected: boolean;
  isHost: boolean;
  role?: Role; // 보이는 경우만
}

export interface VoteResult {
  counts: Record<string, number>; // 플레이어 id → 유효 득표수
  threshold: number; // 필요한 최소 득표 (생존자 절반 이상)
  accusedId: string | null;
  reason: 'ok' | 'tie' | 'notEnough' | 'none';
}

/** 밤 차례에서 내 상태 */
export type NightStatus =
  | 'wait' // 내 직업 차례가 아님 → '다음'을 한 번 누름
  | 'pick' // 대상을 누르면 바로 완료
  | 'dead' // 사망: 밤에는 아무것도 누르지 않음
  | 'blocked' // 깡패에게 협박당해 능력 사용 불가 → '다음' 한 번
  | 'used'; // (기자) 이미 특종을 냄 → '다음' 한 번

export interface NightView {
  step: NightStep;
  index: number;
  count: number;
  status: NightStatus;
  canNext: boolean; // 지금 '다음'을 누를 수 있는지 (능력이 없는 생존자만)
  canPass: boolean; // (기자) 능력을 쓰지 않고 '스킵'할 수 있는지
  done: boolean; // 이번 차례에서 내 할 일을 마쳤는지
  myPick: string | null;
  /** 함께 고르는 같은 직업 동료 (본인 제외). 모두 같은 사람을 고르면 넘어감 */
  team: { id: string; name: string; pick: string | null }[];
  blockedTarget: string | null; // (의사) 어젯밤 치료해서 오늘은 고를 수 없는 사람
  /** (마피아) 오늘 밤 깡패에게 맞아 능력을 못 쓰는 동료 마피아 이름. 남은 마피아에게 혼자 고르라고 알려줌 */
  blockedTeammates: string[];
}

export interface GameView {
  code: string;
  phase: Phase;
  day: number;
  settings: Settings;
  discussionSec: number; // 낮 토론 시간 (대기실에서 방장이 정함)
  voteSec: number; // 투표 시간 (대기실에서 방장이 정함)
  /** 지금 단계의 남은 시간(ms). 밤 '다음' 자동 처리, 낮 토론, 투표, 결과 화면, 최후의 반론, 찬반 투표에 사용. 타이머가 없으면 null */
  timeLeftMs: number | null;
  canAdjustTime: boolean; // 낮에 아직 시간 늘리기/줄이기를 안 썼는지
  hostId: string;
  me: { id: string; name: string; role: Role | null; alive: boolean; isHost: boolean };
  players: PublicPlayer[];
  night: NightView | null;
  contactNoticeMs: number; // 접선 직후 낮에만 표시하는 익명 알림의 남은 시간
  popup: { id: number; text: string } | null; // 지난 밤 능력 결과 팝업 (아침에만, 여러 줄이면 \n 으로 구분)
  // 깡패
  threatened: boolean; // 오늘 깡패에게 지목당함 (투표 무효 + 능력 불가)
  // 투표
  canVote: boolean;
  myVote: string | null | undefined; // undefined = 아직 안함, null = 기권
  votedCount: number;
  voterCount: number;
  voteResult: VoteResult | null;
  accusedId: string | null;
  myFinal: boolean | null;
  log: LogEntry[];
  winner: 'mafia' | 'citizen' | 'jester' | null;
}
