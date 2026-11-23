"use client"

import { ChevronLeft, ChevronRight, Download, Eye, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'

import { useWorkflow } from '../workflow-context'

/**
 * 步骤 3：分镜图（场景行中的第二栏）。
 *
 * 支持首尾帧轮播、生成中/失败遮罩，以及查看 / 下载 / 编辑 / 重新生成操作。
 */
export function WorkflowStepStoryboard({ index }: { index: number }) {
  const t = useTranslations('operate')
  const { state, actions } = useWorkflow()
  const {
    storyboardImages,
    workflowLoading,
    workflowPaused,
    isRegeneratingStoryboard,
    downloadingKey,
    storyboardCarouselPositions,
  } = state

  // 与原实现保持一致：分镜数据在运行期结构不完全统一，这里保留宽松类型
  const sb: any = storyboardImages.find((s: any) => s?.sceneIndex === index) || storyboardImages?.[index]
  const hasTwoFrames = Boolean(sb?.lastFrameUrl && sb.lastFrameUrl !== sb.firstFrameUrl)
  const carouselPosition = storyboardCarouselPositions[index] || 'first'

  return (
    <div className="p-3 bg-background/50 border border-border rounded-md h-full">
      {sb ? (
        <>
          {/* 分镜图轮播展示（支持首尾帧模式） */}
          <div className="w-full overflow-hidden rounded-lg max-h-48">
            {sb.url || sb.firstFrameUrl || (sb as any)?.lastFrameUrl ? (
              <div className="relative group">
                {/* 轮播容器 */}
                <div
                  className="flex overflow-x-auto gap-1 snap-x snap-mandatory scrollbar-hide [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
                  style={{ scrollSnapType: 'x mandatory' }}
                  onScroll={(e) => {
                    const container = e.currentTarget
                    const scrollLeft = container.scrollLeft
                    const clientWidth = container.clientWidth
                    const position = scrollLeft < clientWidth / 2 ? 'first' : 'last'
                    actions.setStoryboardCarouselPosition(index, position)
                  }}
                >
                  {/* 首帧 */}
                  <div className="flex-shrink-0 snap-start relative w-full">
                    <img
                      src={sb.firstFrameUrl || sb.url}
                      alt={t('storyboardAlt', { index: index + 1 })}
                      className="w-full h-auto max-h-48 object-contain"
                    />
                    {hasTwoFrames && (
                      <span className="absolute top-1 left-1 px-1.5 py-0.5 text-[10px] bg-black/60 text-white rounded">
                        {sb.firstFrameUrl ? t('firstFrame') : '1/1'}
                      </span>
                    )}
                    {/* 生成中覆盖层 */}
                    {(isRegeneratingStoryboard === index || (sb as any)?.isGenerating) && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
                        <div className="flex items-center gap-2 text-white">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          {t('generating')}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 尾帧（如果有） */}
                  {sb.lastFrameUrl && sb.lastFrameUrl !== sb.firstFrameUrl && (
                    <div className="flex-shrink-0 snap-start relative w-full">
                      <img
                        src={sb.lastFrameUrl}
                        alt={t('storyboardAlt', { index: index + 1 }) + ' ' + t('lastFrame')}
                        className="w-full h-auto max-h-48 object-contain"
                      />
                      <span className="absolute top-1 left-1 px-1.5 py-0.5 text-[10px] bg-black/60 text-white rounded">
                        {t('lastFrame')}
                      </span>
                      {/* 生成中覆盖层 */}
                      {isRegeneratingStoryboard === index && (
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
                          <div className="flex items-center gap-2 text-white">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            {t('generating')}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 左右滑动按钮（如果有尾帧） */}
                {hasTwoFrames && (
                  <>
                    <button
                      onClick={(e) => {
                        const container = e.currentTarget.closest('.overflow-hidden')?.querySelector('.overflow-x-auto') as HTMLElement
                        if (container) {
                          container.scrollBy({ left: -container.clientWidth, behavior: 'smooth' })
                        }
                      }}
                      className="absolute left-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-black/40 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/60"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={(e) => {
                        const container = e.currentTarget.closest('.overflow-hidden')?.querySelector('.overflow-x-auto') as HTMLElement
                        if (container) {
                          container.scrollBy({ left: container.clientWidth, behavior: 'smooth' })
                        }
                      }}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-black/40 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/60"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="relative w-full h-48 bg-muted/30 flex items-center justify-center rounded-lg">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" className="w-full max-w-xs h-28 text-muted-foreground">
                  <rect x="2" y="2" width="196" height="116" rx="8" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.06" />
                  <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
                    <path d="M20 20 L180 100" opacity="0.12" />
                    <path d="M20 100 L180 20" opacity="0.08" />
                  </g>
                </svg>
                {sb?.error ? (
                  <div className="absolute inset-0 bg-red-500/80 flex items-center justify-center rounded-lg">
                    <div className="text-white text-xs text-center px-2">
                      <div className="font-medium mb-1">{t('generationFailed')}</div>
                      <div className="line-clamp-3">{sb.error}</div>
                    </div>
                  </div>
                ) : (
                  /* 旧图已清空时统一显示生成中（不保留原图）：重跑/编辑走 beginLocalEdit 清空后靠此占位提示 */
                  (isRegeneratingStoryboard === index || !(sb.url || sb.firstFrameUrl)) && (
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
                      <div className="flex items-center gap-2 text-white">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {t('generating')}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {/* 分镜图提示词在查看模式下已隐藏 */}
          <div className="flex flex-col sm:flex-row flex-wrap gap-2 mt-2 min-w-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => actions.openStoryboardPreview(index)}
              disabled={!sb.url || !!sb.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              <Eye className="w-3 h-3 mr-1" />
              {t('view')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // 如果有尾帧，根据当前轮播位置决定下载哪一帧
                const position = hasTwoFrames ? carouselPosition : 'first'
                const url = position === 'last' && sb.lastFrameUrl ? sb.lastFrameUrl : sb.firstFrameUrl || sb.url
                const key = `storyboard-${index}-${position}`
                actions.handleDownloadFile(url, `storyboard-${index + 1}-${position === 'first' ? 'first' : 'last'}.png`, key)
              }}
              disabled={!sb.url || !!sb.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              {downloadingKey?.includes(`storyboard-${index}`) ? (
                <>
                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                  {t('downloading')}
                </>
              ) : (
                <>
                  <Download className="w-3 h-3 mr-1" />
                  {hasTwoFrames ? (carouselPosition === 'last' ? t('downloadLast') : t('downloadFirst')) : t('download')}
                </>
              )}
            </Button>
            {/* 单个分镜编辑按钮 */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                // 如果有尾帧，根据当前轮播位置决定编辑哪一帧
                const position = hasTwoFrames ? carouselPosition : null
                actions.handleStartEditStoryboard(index, position || undefined)
              }}
              disabled={workflowLoading || isRegeneratingStoryboard === index}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a8 8 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                />
              </svg>
              {hasTwoFrames ? (carouselPosition === 'last' ? t('editLast') : t('editFirst')) : t('edit')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                // 如果有尾帧，根据当前轮播位置决定重新生成哪一帧
                if (hasTwoFrames) {
                  await actions.regenerateSingleFrame(index, carouselPosition)
                } else {
                  actions.handleShowRegenerateStoryboardDialog(index)
                }
              }}
              disabled={workflowLoading || isRegeneratingStoryboard === index || workflowPaused}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              {isRegeneratingStoryboard === index ? (
                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
              ) : (
                <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
              )}
              {hasTwoFrames ? (carouselPosition === 'last' ? t('regenerateLast') : t('regenerateFirst')) : t('regenerate')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="w-full rounded-lg bg-muted/30 h-48 flex items-center justify-center relative">
            <div className="text-center">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 200 120"
                className="mx-auto w-full max-w-xs h-28 text-muted-foreground"
                role="img"
                aria-label={t('storyboard') + ' ' + t('previewImageAlt')}
              >
                <rect x="2" y="2" width="196" height="116" rx="8" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.06" />
                <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
                  <path d="M20 20 L180 100" opacity="0.12" />
                  <path d="M20 100 L180 20" opacity="0.08" />
                </g>
              </svg>
            </div>
            {/* 失败状态显示（优先显示重新生成状态，然后才是错误） */}
            {isRegeneratingStoryboard === index ? (
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
                <div className="flex items-center gap-2 text-white">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('generating')}
                </div>
              </div>
            ) : sb?.error ? (
              <div className="absolute inset-0 bg-red-500/80 flex items-center justify-center rounded-lg">
                <div className="text-white text-xs text-center px-2">
                  <div className="font-medium mb-1">{t('generationFailed')}</div>
                  <div className="line-clamp-3">{sb.error}</div>
                </div>
              </div>
            ) : (
              /* 只要没有图片就显示"正在生成" */
              !sb?.url ? (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
                  <div className="flex items-center gap-2 text-white">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t('generating')}
                  </div>
                </div>
              ) : null
            )}
          </div>
          {/* 即使生成失败也显示按钮，但禁用 */}
          <div className="flex flex-col sm:flex-row flex-wrap gap-2 mt-2 min-w-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => actions.openStoryboardPreview(index)}
              disabled={!sb?.url || !!sb?.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              <Eye className="w-3 h-3 mr-1" />
              {t('view')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const url = sb?.url
                const key = `storyboard-${index}`
                actions.handleDownloadFile(url, `storyboard-${index + 1}.png`, key)
              }}
              disabled={!sb?.url || !!sb?.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              {downloadingKey === `storyboard-${index}` ? (
                <>
                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                  {t('downloading')}
                </>
              ) : (
                <>
                  <Download className="w-3 h-3 mr-1" />
                  {t('download')}
                </>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => actions.handleShowRegenerateStoryboardDialog(index)}
              disabled={workflowLoading || isRegeneratingStoryboard === index || workflowPaused}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              {t('regenerate')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
