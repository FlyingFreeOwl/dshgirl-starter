import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

const DEFAULT_DIR = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'storages', 'dshgirl')
const DEFAULT_FILE = join(DEFAULT_DIR, 'memory.json')

function emptyData() {
  return {
    notes: [],
    reminders: [],
    memories: [],
    askHistory: [],
  }
}

function truncate(text, max = 80) {
  const value = String(text ?? '')
  return value.length > max ? `${value.slice(0, max)}…` : value
}

export class MemoryStore {
  constructor(file = DEFAULT_FILE) {
    this.file = file
    this.data = this.#load()
  }

  #load() {
    try {
      if (!existsSync(this.file)) return emptyData()
      const raw = readFileSync(this.file, 'utf8')
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return emptyData()
      return {
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        askHistory: Array.isArray(parsed.askHistory) ? parsed.askHistory : [],
      }
    } catch {
      return emptyData()
    }
  }

  #save() {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
    renameSync(tmp, this.file)
  }

  now() {
    return new Date().toISOString()
  }

  // ---- Notes ----

  listNotes(scope = 'global') {
    return this.data.notes
      .filter((note) => !note.deleted && (!scope || note.scope === scope))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  }

  getNote(id) {
    return this.data.notes.find((note) => note.id === id && !note.deleted) || null
  }

  addNote({ title = '', content = '', tags = [], scope = 'global' } = {}) {
    const now = this.now()
    const note = {
      id: randomUUID(),
      title: String(title),
      content: String(content),
      tags: Array.isArray(tags) ? tags.map(String) : [],
      scope: String(scope),
      createdAt: now,
      updatedAt: now,
      deleted: false,
    }
    this.data.notes.push(note)
    this.#save()
    return note
  }

  updateNote(id, patch = {}) {
    const note = this.getNote(id)
    if (!note) return null
    if (patch.title !== undefined) note.title = String(patch.title)
    if (patch.content !== undefined) note.content = String(patch.content)
    if (patch.tags !== undefined) note.tags = Array.isArray(patch.tags) ? patch.tags.map(String) : []
    if (patch.scope !== undefined) note.scope = String(patch.scope)
    note.updatedAt = this.now()
    this.#save()
    return note
  }

  deleteNote(id) {
    const note = this.getNote(id)
    if (!note) return false
    note.deleted = true
    note.updatedAt = this.now()
    // Soft-delete associated reminders too.
    for (const reminder of this.data.reminders) {
      if (reminder.noteId === id && !reminder.done) {
        reminder.deleted = true
      }
    }
    this.#save()
    return true
  }

  // ---- Reminders ----

  listReminders(includeDone = false) {
    return this.data.reminders
      .filter((r) => !r.deleted && (includeDone || !r.done))
      .sort((a, b) => String(a.remindAt).localeCompare(String(b.remindAt)))
  }

  getReminder(id) {
    return this.data.reminders.find((r) => r.id === id && !r.deleted) || null
  }

  addReminder({ noteId = null, content = '', remindAt, repeat = 'none' } = {}) {
    const now = this.now()
    const reminder = {
      id: randomUUID(),
      noteId: noteId || null,
      content: String(content),
      remindAt: new Date(remindAt).toISOString(),
      repeat: ['none', 'daily', 'hourly'].includes(repeat) ? repeat : 'none',
      done: false,
      deleted: false,
      createdAt: now,
    }
    this.data.reminders.push(reminder)
    this.#save()
    return reminder
  }

  markReminderDone(id) {
    const reminder = this.getReminder(id)
    if (!reminder) return false
    reminder.done = true
    this.#save()
    return true
  }

  deleteReminder(id) {
    const reminder = this.getReminder(id)
    if (!reminder) return false
    reminder.deleted = true
    this.#save()
    return true
  }

  dueReminders(now = Date.now()) {
    return this.data.reminders.filter((r) => !r.deleted && !r.done && new Date(r.remindAt).getTime() <= now)
  }

  rescheduleReminder(id, nextRemindAt) {
    const reminder = this.getReminder(id)
    if (!reminder) return false
    reminder.remindAt = new Date(nextRemindAt).toISOString()
    reminder.done = false
    this.#save()
    return true
  }

  // ---- Long-term memory ----

  listMemories(scope = 'global') {
    return this.data.memories
      .filter((m) => !scope || m.scope === scope)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  }

  remember(key, value, scope = 'global') {
    const now = this.now()
    const existing = this.data.memories.find((m) => m.key === key && m.scope === scope)
    if (existing) {
      existing.value = value
      existing.updatedAt = now
    } else {
      this.data.memories.push({ id: randomUUID(), key: String(key), value, scope: String(scope), createdAt: now, updatedAt: now })
    }
    this.#save()
    return existing || this.data.memories[this.data.memories.length - 1]
  }

  recall(keyword = '', scope = 'global') {
    const q = String(keyword).toLowerCase()
    return this.data.memories.filter((m) => {
      if (scope && m.scope !== scope) return false
      if (!q) return true
      return String(m.key).toLowerCase().includes(q) || JSON.stringify(m.value).toLowerCase().includes(q)
    })
  }

  forget(key, scope = 'global') {
    const before = this.data.memories.length
    this.data.memories = this.data.memories.filter((m) => !(m.key === key && m.scope === scope))
    if (this.data.memories.length !== before) {
      this.#save()
      return true
    }
    return false
  }

  searchMemories(keyword = '', limit = 3) {
    const q = String(keyword || '').trim().toLowerCase()
    const results = []
    const push = (item) => {
      if (results.length >= limit) return
      results.push(item)
    }

    // Structured long-term memories
    for (const memory of this.data.memories) {
      if (results.length >= limit) break
      const haystack = `${memory.key} ${memory.value ?? ''} ${memory.summary ?? ''} ${memory.tags?.join(' ') ?? ''}`.toLowerCase()
      if (q && !haystack.includes(q)) continue
      push({
        kind: 'memory',
        key: String(memory.key),
        summary: truncate(memory.summary || memory.key, 60),
        snippet: truncate(typeof memory.value === 'string' ? memory.value : JSON.stringify(memory.value), 100),
        updatedAt: memory.updatedAt,
      })
    }

    // Notes
    for (const note of this.data.notes) {
      if (results.length >= limit) break
      if (note.deleted) continue
      const haystack = `${note.title} ${note.content} ${note.tags?.join(' ') ?? ''}`.toLowerCase()
      if (q && !haystack.includes(q)) continue
      push({
        kind: 'note',
        key: truncate(note.title || note.id, 40),
        summary: truncate(note.title || '未命名记事', 60),
        snippet: truncate(note.content, 100),
        updatedAt: note.updatedAt,
      })
    }

    // Ask history
    for (const entry of this.data.askHistory) {
      if (results.length >= limit) break
      const haystack = `${entry.question} ${entry.answer ?? ''}`.toLowerCase()
      if (q && !haystack.includes(q)) continue
      push({
        kind: 'ask',
        key: `ask:${truncate(entry.question, 40)}`,
        summary: truncate(entry.question, 60),
        snippet: truncate(entry.answer, 100),
        updatedAt: entry.createdAt,
      })
    }

    return results
  }

  saveConversationMemory({ question, answer, sessionId = null, tags = [] } = {}) {
    const entry = this.addAskHistory({ question, answer, sessionId })
    // Explicit "remember this" cues become durable key/value facts.
    const text = `${question}\n${answer}`
    if (/记住|记得|以后要用|别忘了|please remember|remember this/i.test(text)) {
      const key = `fact:${truncate(String(question || 'conversation'), 60)}`
      this.remember(key, truncate(String(answer || ''), 500), 'global')
    }
    return entry
  }

  // ---- Ask history ----

  addAskHistory({ question, answer, sessionId = null, error = null } = {}) {
    const entry = {
      id: randomUUID(),
      question: String(question),
      answer: answer === null ? null : String(answer),
      sessionId: sessionId ? String(sessionId) : null,
      error: error ? String(error) : null,
      createdAt: this.now(),
    }
    this.data.askHistory.push(entry)
    // Keep at most 1000 recent entries.
    if (this.data.askHistory.length > 1000) {
      this.data.askHistory = this.data.askHistory.slice(-1000)
    }
    this.#save()
    return entry
  }

  listAskHistory(limit = 50) {
    return this.data.askHistory.slice(-Math.max(1, Number(limit) || 50)).reverse()
  }
}
