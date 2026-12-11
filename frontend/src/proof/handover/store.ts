import { seedState } from './seed'
import type { HandoverState } from './types'

/**
 * 校样转交办理的本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
 * 测试环境（无 localStorage）退化为内存态，可用 __resetForTests 重置。
 */
const STORAGE_KEY = 'exam-proof-desk:proof-handover-v1'

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined'
  } catch {
    return false
  }
}

let state: HandoverState | null = null

function persist(): void {
  if (hasLocalStorage() && state) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }
}

export function loadState(): HandoverState {
  if (state) {
    return state
  }
  if (hasLocalStorage()) {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      try {
        state = JSON.parse(raw) as HandoverState
        return state
      } catch {
        // 数据损坏时回到示例数据
      }
    }
  }
  state = seedState()
  persist()
  return state
}

export function saveState(next: HandoverState): void {
  state = next
  persist()
}

/** 测试专用：重置为示例数据（或指定状态）并落盘 */
export function __resetForTests(next?: HandoverState): void {
  state = next ?? seedState()
  persist()
}

export function storageKey(): string {
  return STORAGE_KEY
}
