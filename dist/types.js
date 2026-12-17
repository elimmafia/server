/**
 * 밤에 차례대로 진행되는 직업 순서 (설정에 있는 직업만 진행, 죽었어도 차례는 그대로 진행).
 * 깡패가 가장 먼저 움직여서, 지목당한 사람은 그날 밤 바로 능력을 쓰지 못한다.
 */
export const NIGHT_ORDER = ['gangster', 'spy', 'mafia', 'doctor', 'police', 'reporter'];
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
export const DEFAULT_SETTINGS = {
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
