import { apiClient } from '@bakery/shared/data-access'
import { unwrap, type Employee } from './dienstplanApi'

export const TRAINING_KIND_LABELS = {
  ifsg_erstbelehrung: 'IfSG-Erstbelehrung',
  ifsg_belehrung: 'IfSG-Belehrung',
  hygieneschulung: 'Hygieneschulung',
  sonstige: 'Sonstige',
} as const

export type TrainingKind = keyof typeof TRAINING_KIND_LABELS
export type TrainingState = 'ok' | 'bald' | 'ueberfaellig' | 'offen'

export const TRAINING_STATE_LABELS: Record<TrainingState, string> = {
  ok: 'Aktuell',
  bald: 'Fällig',
  ueberfaellig: 'Überfällig',
  offen: 'Offen',
}

export interface TrainingInput {
  kind: TrainingKind
  date: string
  title?: string
}

export interface Training extends Omit<TrainingInput, 'title'> {
  id: number
  employeeId: number
  title: string | null
  createdAt: string
}

interface TrainingStatus {
  /** Pflicht nur in Verkauf und Backstube; sonst nie „offen“. */
  required: boolean
  obligations: {
    kind: 'ifsg_belehrung' | 'hygieneschulung'
    last: string | null
    due: string | null
    state: TrainingState
  }[]
  warnings: { code: string; message: string }[]
  alert: Exclude<TrainingState, 'ok'> | null
  trainings: Training[]
}

export interface TrainingProfile extends TrainingStatus {
  today: string
}

export interface TrainingOverview {
  today: string
  employees: (Pick<Employee, 'id' | 'displayName' | 'area'> & TrainingStatus)[]
}

export function trainingLabel(training: Training): string {
  return training.title
    ? `${TRAINING_KIND_LABELS[training.kind]} · ${training.title}`
    : TRAINING_KIND_LABELS[training.kind]
}

const BASE = '/api/dienstplan'
const employeePath = (id: number) => `${BASE}/employees/${id}/trainings`

export async function fetchTrainingOverview(): Promise<TrainingOverview> {
  return unwrap(await apiClient.get<TrainingOverview>(`${BASE}/trainings`))
}

export async function fetchTrainingProfile(
  id: number
): Promise<TrainingProfile> {
  return unwrap(await apiClient.get<TrainingProfile>(employeePath(id)))
}

export async function createTraining(id: number, input: TrainingInput) {
  await apiClient.post<Training>(employeePath(id), input)
}

export async function deleteTraining(id: number, trainingId: number) {
  await apiClient.delete(`${employeePath(id)}/${trainingId}`)
}
