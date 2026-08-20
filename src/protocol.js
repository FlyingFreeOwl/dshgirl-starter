export const PROTOCOL_VERSION = 1

export const CompanionState = Object.freeze({
  IDLE: 'IDLE',
  THINKING: 'THINKING',
  WORKING: 'WORKING',
  WAITING: 'WAITING',
  SUCCESS: 'SUCCESS',
  ERROR: 'ERROR',
  DISCONNECTED: 'DISCONNECTED',
})

export const CompanionMessageKind = Object.freeze({
  READY: 'ready',
  HELLO: 'hello',
  STATE: 'state',
  PULSE: 'pulse',
  TASK: 'task',
  TASKS: 'tasks',
  CONFIG: 'config',
  PING: 'ping',
  PONG: 'pong',
  CLOSED: 'closed',
  SHUTDOWN: 'shutdown',
  // Helper -> Host requests
  ASK: 'ask',
  NOTE_ADD: 'note_add',
  NOTE_LIST: 'note_list',
  NOTE_GET: 'note_get',
  NOTE_DELETE: 'note_delete',
  REMINDER_ADD: 'reminder_add',
  REMINDER_LIST: 'reminder_list',
  REMINDER_DONE: 'reminder_done',
  REMINDER_DELETE: 'reminder_delete',
  MEMORY_WRITE: 'memory_write',
  MEMORY_RECALL: 'memory_recall',
  MEMORY_LIST: 'memory_list',
  // Host -> Helper responses / pushes
  ERROR_RESULT: 'error_result',
  ASK_RESULT: 'ask_result',
  ASK_ERROR: 'ask_error',
  NOTE_ADDED: 'note_added',
  NOTE_LIST_RESULT: 'note_list_result',
  NOTE_GET_RESULT: 'note_get_result',
  NOTE_DELETED: 'note_deleted',
  REMINDER_ADDED: 'reminder_added',
  REMINDER_LIST_RESULT: 'reminder_list_result',
  REMINDER_DONE_RESULT: 'reminder_done_result',
  REMINDER_DELETED: 'reminder_deleted',
  REMINDER_TRIGGER: 'reminder_trigger',
  MEMORY_WRITE_RESULT: 'memory_write_result',
  MEMORY_RECALL_RESULT: 'memory_recall_result',
  MEMORY_LIST_RESULT: 'memory_list_result',
})

const states = new Set(Object.values(CompanionState))
const kinds = new Set(Object.values(CompanionMessageKind))

export function createMessage(kind, payload = {}) {
  if (!kinds.has(kind)) throw new TypeError(`Unknown companion message kind: ${kind}`)
  return {
    protocolVersion: PROTOCOL_VERSION,
    kind,
    timestamp: Date.now(),
    ...payload,
  }
}

export function assertCompanionMessage(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Companion message must be an object')
  }
  if (value.protocolVersion !== PROTOCOL_VERSION) {
    throw new TypeError(`Unsupported protocol version: ${String(value.protocolVersion)}`)
  }
  if (!kinds.has(value.kind)) throw new TypeError(`Unknown companion message kind: ${String(value.kind)}`)
  if ((value.kind === CompanionMessageKind.STATE || value.kind === CompanionMessageKind.PULSE)
    && !states.has(value.state)) {
    throw new TypeError(`Unknown companion state: ${String(value.state)}`)
  }
  return value
}

export function encodeMessage(message) {
  assertCompanionMessage(message)
  return `${JSON.stringify(message)}\n`
}
