import { ref } from 'vue'
import { kvGet, kvSet } from './kv'

export type DoneIcon = 'crown' | 'hundred' | 'sun'
export type FontSize = 'small' | 'medium' | 'large'

function read(key: string): string | null {
  return kvGet(key)
}

function write(key: string, value: string): void {
  kvSet(key, value)
}

function readDoneIcon(): DoneIcon {
  const v = read('tw-done-icon')
  return v === 'crown' || v === 'hundred' || v === 'sun' ? v : 'crown'
}

function readFontSize(): FontSize {
  const v = read('tw-font-size')
  return v === 'medium' || v === 'large' ? v : 'small'
}

export const doneIcon = ref<DoneIcon>(readDoneIcon())
export const fontSize = ref<FontSize>(readFontSize())

export function setDoneIcon(v: DoneIcon): void {
  doneIcon.value = v
  write('tw-done-icon', v)
}

export function setFontSize(v: FontSize): void {
  fontSize.value = v
  write('tw-font-size', v)
}
