const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

export class ReminderScheduler {
  constructor({ store, onTrigger, intervalMs = 15000, logger = console }) {
    this.store = store
    this.onTrigger = onTrigger
    this.intervalMs = intervalMs
    this.logger = logger
    this.timer = undefined
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => {
      try {
        this.#tick()
      } catch (error) {
        this.logger.error?.('dshgirl reminder scheduler tick failed', error)
      }
    }, this.intervalMs)
    this.timer.unref?.()
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  #tick() {
    const now = Date.now()
    const due = this.store.dueReminders(now)
    for (const reminder of due) {
      try {
        this.onTrigger?.(reminder)
      } catch (error) {
        this.logger.error?.('dshgirl reminder trigger failed', error)
      }
      if (reminder.repeat === 'none') {
        this.store.markReminderDone(reminder.id)
      } else {
        const current = new Date(reminder.remindAt).getTime()
        const next = reminder.repeat === 'hourly'
          ? current + HOUR_MS
          : current + DAY_MS
        // If we somehow fell far behind, keep the next time in the future.
        const base = next > now ? next : now + (reminder.repeat === 'hourly' ? HOUR_MS : DAY_MS)
        this.store.rescheduleReminder(reminder.id, new Date(base).toISOString())
      }
    }
  }
}
