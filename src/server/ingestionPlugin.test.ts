import { describe, expect, it, vi } from 'vitest'
import type { ScheduledTask } from 'node-cron'

vi.mock('./ingestion', () => ({
  scheduleIngestion: vi.fn(),
}))

import { scheduleIngestion } from './ingestion'
import ingestionPlugin from '../../server/plugins/ingestion'

function fakeTask(): ScheduledTask {
  return { stop: vi.fn() } as unknown as ScheduledTask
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
    const task = fakeTask()
    vi.mocked(scheduleIngestion).mockReturnValue(task)
    const nitroApp = fakeNitroApp()

    ingestionPlugin(nitroApp as never)

    expect(nitroApp.hooks.hook).toHaveBeenCalledWith('close', expect.any(Function))
    expect(task.stop).not.toHaveBeenCalled()

    void nitroApp.handlers.get('close')?.()

    expect(task.stop).toHaveBeenCalledTimes(1)
  })
})
