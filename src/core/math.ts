export type Rect = {
  x: number
  y: number
  width: number
  height: number
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount
}

export function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min)
}

export function randomInt(min: number, max: number): number {
  return Math.floor(randomBetween(min, max + 1))
}

export function easeOutCubic(value: number): number {
  const t = clamp(value, 0, 1) - 1
  return t * t * t + 1
}

export function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

export function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function formatResultTime(ms: number): string {
  const seconds = Math.max(0, ms / 1000)
  return `${seconds.toFixed(2)}s`
}

export function formatDistance(distance: number): string {
  const meters = Math.max(0, Math.floor(distance))
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)}km`
  return `${meters}m`
}
