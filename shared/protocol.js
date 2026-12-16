// Shared WebSocket & Room Protocol Constants for Rich Rally (Client + Server)

export const ROOM_STATUS = {
  WAITING: 'waiting',
  PLAYING: 'playing',
  FINISHED: 'finished'
};

export const WS_CLIENT = {
  ROOM_LIST: 'room:list',
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_CONFIG: 'room:config',
  ROOM_READY: 'room:ready',
  ROOM_ADD_AI: 'room:add_ai',
  ROOM_REMOVE_AI: 'room:remove_ai',
  ROOM_KICK: 'room:kick',
  ROOM_START: 'room:start',
  ROOM_REMATCH: 'room:rematch',
  ROOM_CHAT: 'room:chat',
  ROOM_EMOTE: 'room:emote',
  ROOM_AUTOPLAY: 'room:autoplay',
  GAME_ACTION: 'game:action',
  PING: 'ping'
};

export const WS_SERVER = {
  WELCOME: 'welcome',
  ROOMS_LIST: 'rooms:list',
  ROOM_STATE: 'room:state',
  ROOM_LEFT: 'room:left',
  ROOM_KICKED: 'room:kicked',
  ROOM_CHAT: 'room:chat',
  ROOM_EMOTE: 'room:emote',
  GAME_SNAPSHOT: 'game:snapshot',
  GAME_EVENTS: 'game:events',
  GAME_OVER: 'game:over',
  PONG: 'pong',
  ERROR: 'error'
};

export const QUICK_EMOTES = [
  { id: 'nice', emoji: '🔥', text: '漂亮！' },
  { id: 'think', emoji: '🤔', text: '让我算算…' },
  { id: 'hurry', emoji: '⚡', text: '快一点呀' },
  { id: 'steady', emoji: '😄', text: '稳了！' },
  { id: 'broke', emoji: '💸', text: '救命要破产' },
  { id: 'gg', emoji: '👏', text: '精彩一局！' }
];

export const TURN_SECONDS = 60;
export const STARTER_PICK_SECONDS = 25;
