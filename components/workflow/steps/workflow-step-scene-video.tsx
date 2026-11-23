"use client"

import { Download, Eye, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'

import { useWorkflow } from '../workflow-context'

/**
 * 步骤 4：剧情视频（场景行中的第三栏）。
 *
 * 展示场景视频与生成状态，并提供查看 / 下载 / 编辑 / 重新生成操作。
 */
export function WorkflowStepSceneVideo({ index }: { index: number }) {
  const t = useTranslations('operate')
  const { state, actions } = useWorkflow()
  const {
    sceneVideos,
    storyboardImages,
    workflowLoading,
    workflowPaused,
    isRegeneratingSceneVideo,
    downloadingKey,
  } = state

  const sv = sceneVideos.find((v: any) => v?.sceneIndex === index) || sceneVideos?.[index]
  const sb = storyboardImages.find((s: any) => s?.sceneIndex === index) || storyboardImages?.[index]

  return (
    <div className="p-3 bg-background/50 border border-border rounded-md h-full">
      {sv?.videoUrl ? (
        <>
          <div className="w-full overflow-hidden rounded-lg max-h-48">
            <video
              src={sv.videoUrl}
              controls
              className="w-full h-auto max-h-48 object-contain"
              poster={sv.thumbnailUrl}
            />
          </div>
          {/* 剧情视频提示词在查看模式下已隐藏 */}
          <div className="flex flex-col sm:flex-row flex-wrap gap-2 mt-2 min-w-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => actions.openSceneVideoPreview(index)}
              disabled={!sv.videoUrl || !!sv.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              <Eye className="w-3 h-3 mr-1" />
              {t('view')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const key = `scene-video-${index}`
                actions.handleDownloadFile(sv.videoUrl, `scene-video-${index + 1}.mp4`, key)
              }}
              disabled={!sv.videoUrl || !!sv.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              {downloadingKey === `scene-video-${index}` ? (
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
              onClick={() => actions.handleStartEditSceneVideo(index)}
              disabled={workflowLoading}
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
              {t('edit')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => actions.handleShowRegenerateSceneVideoDialog(index)}
              disabled={workflowLoading || isRegeneratingSceneVideo === index || workflowPaused}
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
      ) : (
        <>
          <div className="w-full rounded-lg bg-muted/30 h-48 flex items-center justify-center relative">
            <div className="text-center">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 200 120"
                className="mx-auto w-full max-w-xs h-28 text-muted-foreground"
                role="img"
                aria-label={t('sceneVideo') + ' ' + t('previewImageAlt')}
              >
                <rect x="2" y="2" width="196" height="116" rx="8" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.06" />
                <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
                  <path d="M20 20 L180 100" opacity="0.12" />
                  <path d="M20 100 L180 20" opacity="0.08" />
                </g>
              </svg>
            </div>
            {/* 失败状态显示（优先显示重新生成状态，然后才是错误） */}
            {isRegeneratingSceneVideo === index ? (
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg">
                <div className="flex items-center gap-2 text-white">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('generating')}
                </div>
              </div>
            ) : sv?.error ? (
              <div className="absolute inset-0 bg-red-500/80 flex items-center justify-center rounded-lg">
                <div className="text-white text-xs text-center px-2">
                  <div className="font-medium mb-1">{t('generationFailed')}</div>
                  <div className="line-clamp-3">{sv.error}</div>
                </div>
              </div>
            ) : (
              /* 显示等待/生成中状态：
                 - 分镜图还没生成时显示"等待生成"
                 - 分镜图已生成但剧情视频未生成时显示"生成中"
              */
              !sb?.url ? (
                <div className="absolute inset-0 bg-muted/50 flex items-center justify-center rounded-lg">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    {t('waitingForGeneration')}
                  </div>
                </div>
              ) : !sv?.videoUrl ? (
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
              onClick={() => actions.openSceneVideoPreview(index)}
              disabled={!sv?.videoUrl || !!sv?.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              <Eye className="w-3 h-3 mr-1" />
              {t('view')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const key = `scene-video-${index}`
                actions.handleDownloadFile(sv?.videoUrl, `scene-video-${index + 1}.mp4`, key)
              }}
              disabled={!sv?.videoUrl || !!sv?.error}
              className="h-8 text-xs w-full sm:w-auto min-w-0"
            >
              {downloadingKey === `scene-video-${index}` ? (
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
              onClick={() => actions.handleStartEditSceneVideo(index)}
              disabled={workflowLoading}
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
              {t('edit')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => actions.handleShowRegenerateSceneVideoDialog(index)}
              disabled={workflowLoading || isRegeneratingSceneVideo === index || workflowPaused}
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
