import { useState } from 'react'
import { api } from '../api'
import type { Post } from '../types'
import { ErrorBox, Modal } from './Common'
import { ScheduleFields, type ScheduleValue } from './Pickers'

function toLocalInput(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function fromPost(p: Post): ScheduleValue {
  return {
    mode: 'scheduled',
    scheduledAt: toLocalInput(p.scheduledAt),
    frequency: p.frequency as ScheduleValue['frequency'],
    daysOfWeek: p.daysOfWeek ?? [],
    timesOfDay: p.timesOfDay?.length ? p.timesOfDay : ['09:00'],
    cronExpression: p.cronExpression ?? '0 9 * * 1-5',
    recoveryPolicy: (p.recoveryPolicy ?? 'skip') as ScheduleValue['recoveryPolicy'],
  }
}

export function ScheduleEditModal({ post, onClose, onSaved }: { post: Post; onClose: () => void; onSaved: () => void }) {
  const [schedule, setSchedule] = useState<ScheduleValue>(() => fromPost(post))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const endpoint = post.kind.startsWith('status_') ? `/status/${post.id}/schedule` : `/posts/${post.id}/schedule`

  const save = async () => {
    setSaving(true); setError(null)
    try {
      await api.patch(endpoint, {
        enabled: post.enabled,
        scheduledAt: schedule.scheduledAt ? new Date(schedule.scheduledAt).toISOString() : undefined,
        frequency: schedule.frequency,
        daysOfWeek: schedule.daysOfWeek,
        timesOfDay: schedule.timesOfDay,
        cronExpression: schedule.frequency === 'cron' ? schedule.cronExpression : null,
        recoveryPolicy: schedule.recoveryPolicy,
      })
      onSaved()
      onClose()
    } catch (e) { setError(String(e)) }
    finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} title="Editar programación" wide>
      <div className="space-y-5">
        <ErrorBox error={error} />
        <p className="text-sm text-slate-400">
          {post.mediaIds.length} archivo(s) · {post.recipients?.length ?? 0} destinatarios. Los cambios se aplican de inmediato: se descartan los huecos anteriores y se recalcula la próxima ejecución.
        </p>
        <ScheduleFields value={schedule} onChange={setSchedule} />
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Guardando...' : 'Guardar y aplicar ahora'}</button>
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </Modal>
  )
}
