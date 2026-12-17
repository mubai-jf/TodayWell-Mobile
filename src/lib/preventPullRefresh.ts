function scrollTop(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0
  return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0
}

/** 禁止浏览器下拉刷新：顶部向下拖拽时阻止默认行为（弹窗内部滚动不受影响） */
export function installPreventPullRefresh(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  let startY = 0
  let tracking = false

  document.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) {
        tracking = false
        return
      }
      startY = e.touches[0].clientY
      tracking = scrollTop() <= 0
    },
    { passive: true },
  )

  document.addEventListener(
    'touchmove',
    (e) => {
      if (!tracking || e.touches.length !== 1) return
      const dy = e.touches[0].clientY - startY
      if (dy <= 0 || scrollTop() > 0) return
      const target = e.target as { closest?: (sel: string) => unknown } | null
      if (target && typeof target.closest === 'function' && target.closest('.modal-card')) return
      if (e.cancelable) e.preventDefault()
    },
    { passive: false },
  )

  document.addEventListener(
    'touchend',
    () => {
      tracking = false
    },
    { passive: true },
  )
}
