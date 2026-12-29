/** iPadは、Macと同じ名前を名乗ることがある */
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isAndroid = () => /Android/.test(navigator.userAgent)
