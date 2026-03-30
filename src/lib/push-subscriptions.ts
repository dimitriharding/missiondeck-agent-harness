import fs from 'fs'
import path from 'path'
import type { PushSubscription } from 'web-push'

const STORE_PATH = path.join(process.cwd(), '.push-subscriptions.json')

function readStore(): PushSubscription[] {
  try {
    if (!fs.existsSync(STORE_PATH)) return []
    return JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8'))
  } catch {
    return []
  }
}

function writeStore(subs: PushSubscription[]): void {
  fs.writeFileSync(STORE_PATH, JSON.stringify(subs, null, 2), 'utf-8')
}

export function saveSubscription(sub: PushSubscription): void {
  const subs = readStore()
  // Deduplicate by endpoint
  const exists = subs.some((s) => s.endpoint === sub.endpoint)
  if (!exists) {
    subs.push(sub)
    writeStore(subs)
  }
}

export function getAllSubscriptions(): PushSubscription[] {
  return readStore()
}

export function removeSubscription(endpoint: string): void {
  const subs = readStore().filter((s) => s.endpoint !== endpoint)
  writeStore(subs)
}
