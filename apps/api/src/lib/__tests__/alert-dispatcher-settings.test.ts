/**
 * The alert dispatcher's settings, kept between polls (Dec 9, 2026): the walk over every Redis key that finds
 * notif:<user>:settings ran every minute (about 9,300 SCAN calls a minute, 70% of Redis's command time). Now the
 * settings read are kept 10 minutes, read again when the change mark moves or can't be read, and a walk that failed
 * part way isn't kept.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { redisMock } = vi.hoisted(() => ({
  redisMock: {
    get:       vi.fn(),
    incr:      vi.fn(),
    scan:      vi.fn(),
    mget:      vi.fn(),
    exists:    vi.fn().mockResolvedValue(0),
    setex:     vi.fn().mockResolvedValue('OK'),
    duplicate: vi.fn().mockReturnValue({ subscribe: vi.fn(), on: vi.fn() }),
  },
}))

vi.mock('../../db/redis',    () => ({ redis: redisMock }))
vi.mock('../../db/postgres', () => ({ db: vi.fn() }))
vi.mock('../logger',         () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../email',          () => ({ sendAlertEmail: vi.fn() }))
vi.mock('../notifications',  () => ({ notificationService: {} }))

import { AlertDispatcher, SETTINGS_KEEP_MS, SETTINGS_SCAN_COUNT } from '../alert-dispatcher'
import { ALERT_SETTINGS_MARK_KEY, markAlertSettingsChanged } from '../alert-settings-mark'

const T0 = Date.parse('2026-12-09T15:00:00Z')
const SETTINGS = { enabled: true, min_severity: 'high', categories: [], telegram_chat_id: 'c', telegram_bot_token: 't' }

beforeEach(() => {
  vi.clearAllMocks()
  redisMock.get.mockResolvedValue(null)
  redisMock.scan.mockResolvedValue(['0', ['notif:user-1:settings']])
  redisMock.mget.mockResolvedValue([JSON.stringify(SETTINGS)])
})

describe('alert settings kept between polls', () => {
  it('walks Redis once, then keeps the settings for 10 minutes while the mark stays', async () => {
    const d = new AlertDispatcher()
    const first = await d.loadUserAlertSettings(T0)
    expect([...first.keys()]).toEqual(['user-1'])
    expect(redisMock.scan).toHaveBeenCalledTimes(1)

    const again = await d.loadUserAlertSettings(T0 + 5 * 60_000)
    expect(again).toBe(first)
    expect(redisMock.scan).toHaveBeenCalledTimes(1)

    await d.loadUserAlertSettings(T0 + SETTINGS_KEEP_MS)
    expect(redisMock.scan).toHaveBeenCalledTimes(2)
  })

  it('reads again at the next poll when the change mark moves', async () => {
    const d = new AlertDispatcher()
    redisMock.get.mockResolvedValueOnce('1').mockResolvedValueOnce('2')
    await d.loadUserAlertSettings(T0)
    await d.loadUserAlertSettings(T0 + 60_000)
    expect(redisMock.scan).toHaveBeenCalledTimes(2)
  })

  it('reads again every time the mark cannot be read', async () => {
    const d = new AlertDispatcher()
    redisMock.get.mockRejectedValue(new Error('down'))
    await d.loadUserAlertSettings(T0)
    await d.loadUserAlertSettings(T0 + 60_000)
    expect(redisMock.scan).toHaveBeenCalledTimes(2)
  })

  it('does not keep a walk that failed part way', async () => {
    const d = new AlertDispatcher()
    redisMock.scan.mockResolvedValueOnce(['17', ['notif:user-1:settings']]).mockRejectedValueOnce(new Error('timeout'))
    const partial = await d.loadUserAlertSettings(T0)
    expect([...partial.keys()]).toEqual(['user-1'])
    expect(redisMock.scan).toHaveBeenCalledTimes(2)

    await d.loadUserAlertSettings(T0 + 60_000)
    expect(redisMock.scan).toHaveBeenCalledTimes(3)
  })

  it('reads again after forgetUserAlertSettings', async () => {
    const d = new AlertDispatcher()
    await d.loadUserAlertSettings(T0)
    d.forgetUserAlertSettings()
    await d.loadUserAlertSettings(T0 + 60_000)
    expect(redisMock.scan).toHaveBeenCalledTimes(2)
  })

  it('asks for 1,000 keys a SCAN call and reads the mark by its key', async () => {
    const d = new AlertDispatcher()
    await d.loadUserAlertSettings(T0)
    expect(SETTINGS_SCAN_COUNT).toBe(1000)
    expect(redisMock.scan).toHaveBeenCalledWith('0', 'MATCH', 'notif:*:settings', 'COUNT', 1000)
    expect(redisMock.get).toHaveBeenCalledWith(ALERT_SETTINGS_MARK_KEY)
  })

  it('a poll with no new reports reads nothing', async () => {
    const d = new AlertDispatcher()
    await d.dispatchAlerts([])
    expect(redisMock.get).not.toHaveBeenCalled()
    expect(redisMock.scan).not.toHaveBeenCalled()
  })
})

describe('markAlertSettingsChanged', () => {
  it('bumps the change mark', async () => {
    redisMock.incr.mockResolvedValue(3)
    await markAlertSettingsChanged()
    expect(redisMock.incr).toHaveBeenCalledWith(ALERT_SETTINGS_MARK_KEY)
  })

  it('never throws, so a settings save still answers when Redis is down', async () => {
    redisMock.incr.mockRejectedValue(new Error('down'))
    await expect(markAlertSettingsChanged()).resolves.toBeUndefined()
  })
})
