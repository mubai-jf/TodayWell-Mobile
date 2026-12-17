let lockCount = 0
let savedScrollTop = 0

export function lockPageScroll(): void {
  lockCount++
  if (lockCount > 1) return
  if (typeof document === 'undefined' || !document.body) return
  savedScrollTop = typeof window !== 'undefined' ? window.scrollY || 0 : 0
  document.body.classList.add('modal-scroll-lock')
  document.body.style.top = `-${savedScrollTop}px`
}

export function unlockPageScroll(): void {
  if (lockCount === 0) return
  lockCount--
  if (lockCount > 0) return
  if (typeof document === 'undefined' || !document.body) return
  document.body.classList.remove('modal-scroll-lock')
  document.body.style.top = ''
  if (typeof window !== 'undefined') window.scrollTo(0, savedScrollTop)
}
