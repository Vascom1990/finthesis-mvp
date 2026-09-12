import { describe, expect, it, vi } from 'vitest'
import type { ScheduledTask } from 'node-cron'
import type { IngestionSchedule } from './ingestion'

vi.mock('./ingestion', () => ({
  scheduleIngestion: vi.fn(),
}))

import { scheduleIngestion } from './ingestion'
import ingestionPlugin from '../../server/plugins/ingestion'

function fakeTask(): ScheduledTask {
  return { stop: vi.fn() } as unknown as ScheduledTask
}

function fakeSchedule(): IngestionSchedule {
  return { task: fakeTask(), abort: vi.fn() }
}

function fakeNitroApp() {
  const handlers = new Map<string, () => unknown>()
  return {
    hooks: {
      hook: vi.fn((event: string, cb: () => unknown) => {
        handlers.set(event, cb)
      }),
    },
    handlers,
  }
}

describe('ingestion Nitro startup plugin (P1-INGEST-2/4)', () => {
  it('does not register a close hook when ingestion is disabled (scheduleIngestion returns null)', () => {
    vi.mocked(scheduleIngestion).mockReturnValue(null)
    const nitroApp = fakeNitroApp()

    ingestionPlugin(nitroApp as never)

    expect(nitroApp.hooks.hook).not.toHaveBeenCalled()
  })

  it('stops the scheduled task when the server closes (clean shutdown)', () => {
    const schedule = fakeSchedule()
    vi.mocked(scheduleIngestion).mockReturnValue(schedule)
    const nitroApp = fakeNitroApp()

    ingestionPlugin(nitroApp as never)

    expect(nitroApp.hooks.hook).toHaveBeenCalledWith('close', expect.any(Function))
    expect(schedule.task.stop).not.toHaveBeenCalled()

    void nitroApp.handlers.get('close')?.()

    expect(schedule.task.stop).toHaveBeenCalledTimes(1)
  })

  it('aborts the shared signal on close, so a sleeping batch does not hold up shutdown (finding 87-3)', () => {
    const schedule = fakeSchedule()
    vi.mocked(scheduleIngestion).mockReturnValue(schedule)
    const nitroApp = fakeNitroApp()

    ingestionPlugin(nitroApp as never)
    expect(schedule.abort).not.toHaveBeenCalled()

    void nitroApp.handlers.get('close')?.()

    expect(schedule.abort).toHaveBeenCalledTimes(1)
  })
})
