"use client"

import { useRef } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { useWorkflow } from '../workflow-context'

/**
 * 图片全屏预览遮罩。
 *
 * 支持左右切换（多图时）与移动端左右滑动切换。
 */
export function WorkflowImagePreviewOverlay() {
  const t = useTranslations('operate')
  const { state, actions } = useWorkflow()
  const { previewImage, previewIndex, imageUrls } = state

  const touchStart = useRef<number | null>(null)
  if (!previewImage) return null

  const canNavigate = previewIndex !== null && imageUrls.length > 1
  const move = (delta: number) => {
    if (!canNavigate) return
    const index = (previewIndex + delta + imageUrls.length) % imageUrls.length
    actions.openPreviewAt(index)
  }

  return (
    <>
      {/* 全屏黑色背景遮罩 */}
      <div className="fixed inset-0 bg-black z-50" onClick={actions.closePreview} />
      {/* 图片显示层 */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
        onTouchStart={e => { touchStart.current = e.touches.length === 1 ? e.touches[0].clientX : null }}
        onTouchCancel={() => { touchStart.current = null }}
        onTouchEnd={e => {
          const start = touchStart.current
          touchStart.current = null
          if (start === null) return
          const dx = e.changedTouches[0].clientX - start
          if (Math.abs(dx) > 50) move(dx > 0 ? -1 : 1)
        }}
      >
        <div className="relative max-w-5xl max-h-full flex items-center justify-center">
          <img
            src={previewImage}
            alt={t('previewImageAlt')}
            className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
          {canNavigate && (
            <>
              <button
                onClick={() => move(-1)}
                className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-background/80 hover:bg-background shadow-md flex items-center justify-center"
              >
                <ChevronLeft className="w-5 h-5 text-foreground" />
              </button>
              <button
                onClick={() => move(1)}
                className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-background/80 hover:bg-background shadow-md flex items-center justify-center"
              >
                <ChevronRight className="w-5 h-5 text-foreground" />
              </button>
            </>
          )}
          <button
            onClick={actions.closePreview}
            className="absolute top-4 right-4 w-12 h-12 bg-background/90 hover:bg-background rounded-full flex items-center justify-center text-foreground hover:text-primary transition-colors shadow-lg"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      </div>
    </>
  )
}
