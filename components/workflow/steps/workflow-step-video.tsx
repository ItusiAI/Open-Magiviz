"use client"

import { Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'

import { useWorkflow } from '../workflow-context'

/**
 * 步骤 5：完整视频展示。
 *
 * 合成完成后展示视频播放器与元信息，并提供下载入口；
 * 合成中则展示占位与加载态。
 */
export function WorkflowStepVideo() {
  const t = useTranslations('operate')
  const tWorkflow = useTranslations('operate.workflow')
  const { state, actions } = useWorkflow()
  const { videoData, workflowLoading, workflowStep, downloadingKey, scriptData } = state

  if (videoData) {
    return (
      <div className="p-4 rounded-lg bg-muted/50 border border-border space-y-3">
        <div>
          <h3 className="text-sm font-bold mb-2">🎬 {tWorkflow('videoTitle')}</h3>
          <video src={videoData.url} controls className="w-full rounded-lg" poster={videoData.thumbnailUrl} />
          <div className="mt-2 text-xs text-muted-foreground">
            <div className="flex flex-col sm:flex-row gap-2 min-w-0">
              <div className="w-full sm:w-auto whitespace-nowrap">
                {tWorkflow('videoDuration', { duration: videoData.duration ?? '' })}
              </div>
              <div className="w-full sm:w-auto whitespace-nowrap">
                {tWorkflow('videoAspectRatio', { ratio: videoData.aspectRatio ?? '' })}
              </div>
              <div className="w-full sm:w-auto whitespace-nowrap">
                {tWorkflow('videoSize', { size: videoData.fileSize ?? '' })}
              </div>
            </div>
          </div>
        </div>

        {/* 操作按钮（移动端每行一个） */}
        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border min-w-0">
          <Button
            size="sm"
            variant="default"
            className="w-full sm:flex-1 min-w-0"
            onClick={() => {
              const key = 'total-video'
              actions.handleDownloadFile(videoData.url, `${scriptData?.title || 'video'}.mp4`, key)
            }}
          >
            {downloadingKey === 'total-video' ? (
              <>
                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                {t('downloading')}
              </>
            ) : (
              <>
                <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                  />
                </svg>
                {t('downloadVideo')}
              </>
            )}
          </Button>
        </div>
      </div>
    )
  }

  if (workflowLoading && workflowStep === 'video') {
    return (
      <div className="p-4 rounded-lg bg-muted/50 border border-border space-y-3">
        <div>
          <h3 className="text-sm font-bold mb-2">🎬 {tWorkflow('videoTitle')}</h3>
          <div className="w-full rounded-lg bg-muted/30 h-48 flex items-center justify-center relative">
            <div className="text-center">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 200 120"
                className="mx-auto w-full max-w-xs h-28 text-muted-foreground"
                role="img"
                aria-label={tWorkflow('videoTitle') + ' ' + t('previewImageAlt')}
              >
                <rect x="2" y="2" width="196" height="116" rx="8" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.06" />
                <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
                  <path d="M20 20 L180 100" opacity="0.12" />
                  <path d="M20 100 L180 20" opacity="0.08" />
                </g>
              </svg>
            </div>
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
              <div className="flex items-center gap-2 text-white">
                <Loader2 className="w-4 h-4 animate-spin" />
                {tWorkflow('generatingVideo')}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return null
}
