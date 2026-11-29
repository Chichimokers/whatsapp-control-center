import { EventEmitter } from 'node:events'

export type AppEventType =
  | 'session.status'
  | 'session.qr'
  | 'groups.synced'
  | 'job.updated'
  | 'post.updated'
  | 'history.created'
  | 'campaign.updated'
  | 'system.log'
  | 'queue.paused'
  | 'ai.decision'
  | 'ai.reply'
  | 'ai.handoff'
  | 'schedule.created'
  | 'schedule.enqueued'
  | 'schedule.updated'
  | 'job.started'
  | 'send.attempt'

export interface AppEvent<T = unknown> {
  type: AppEventType
  data: T
  at: string
}

class EventBus extends EventEmitter {
  emitApp(type: AppEventType, data: unknown) {
    const event: AppEvent = { type, data, at: new Date().toISOString() }
    this.emit('app', event)
  }
}

export const bus = new EventBus()
bus.setMaxListeners(100)
