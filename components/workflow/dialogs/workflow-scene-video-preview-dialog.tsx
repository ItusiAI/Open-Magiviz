"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'

import { useWorkflow } from '../workflow-context'

/**
 * 剧情视频详情预览 / 编辑弹窗。
 */
export function WorkflowSceneVideoPreviewDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const {
    showSceneVideoPreview,
    isEditingSceneVideo,
    editingSceneVideoIndex,
    editedSceneVideoData,
    sceneVideos,
    scriptData,
    aspectRatio,
  } = state

  const originalVideo = editingSceneVideoIndex !== null ? sceneVideos[editingSceneVideoIndex] : undefined
  const currentData: any = isEditingSceneVideo ? editedSceneVideoData : originalVideo
  const videoUrl = isEditingSceneVideo
    ? originalVideo?.videoUrl || editedSceneVideoData?.videoUrl
    : originalVideo?.videoUrl
  const thumbnailUrl = isEditingSceneVideo
    ? originalVideo?.thumbnailUrl || editedSceneVideoData?.thumbnailUrl
    : originalVideo?.thumbnailUrl

  const sceneIndex = originalVideo?.sceneIndex ?? editingSceneVideoIndex ?? 0

  return (
    <Dialog
      open={showSceneVideoPreview}
      onOpenChange={(open) => {
        setters.setShowSceneVideoPreview(open)
        if (!open) {
          setters.setIsEditingSceneVideo(false)
          setters.setEditingSceneVideoIndex(null)
          setters.setEditedSceneVideoData(null)
        }
      }}
    >
      <DialogContent className="w-full max-w-4xl max-h-[80vh] overflow-y-auto p-4">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">
            {isEditingSceneVideo ? t('editSceneVideo') : t('sceneVideoDetails')}
          </DialogTitle>
        </DialogHeader>
        {currentData && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4">
              {/* 场景视频 */}
              <div className="flex-1">
                <div className="space-y-2">
                  <div className="text-sm font-medium">{t('sceneVideo')}</div>
                  {videoUrl ? (
                    <video src={videoUrl} controls className="w-full rounded-lg" poster={thumbnailUrl} />
                  ) : (
                    <div className="w-full h-48 bg-muted/30 flex items-center justify-center rounded-lg">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" className="w-full max-w-xs h-28 text-muted-foreground">
                        <rect x="2" y="2" width="196" height="116" rx="8" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.06" />
                        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
                          <path d="M20 20 L180 100" opacity="0.12" />
                          <path d="M20 100 L180 20" opacity="0.08" />
                        </g>
                      </svg>
                    </div>
                  )}
                </div>
              </div>

              {/* 场景信息 */}
              <div className="w-full sm:w-80 space-y-4">
                <div>
                  <div>
                    <div className="text-sm font-medium mb-2">{t('sceneInfo')}</div>
                    <div className="p-3 rounded-lg bg-muted/50 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{t('sceneNumberLabel')}</span>
                        <span className="text-sm font-medium">{t('sceneNumber', { number: sceneIndex + 1 })}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{t('durationLabel2')}</span>
                        <span className="text-sm font-medium">
                          {originalVideo?.duration}
                          {t('seconds')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{t('aspectRatioLabel3')}</span>
                        <span className="text-sm font-medium">{originalVideo?.aspectRatio || aspectRatio}</span>
                      </div>
                    </div>
                  </div>

                  {/* 剧情描述 */}
                  {scriptData?.scenes?.[sceneIndex] && (
                    <div>
                      <div className="text-sm font-medium mb-2">{t('sceneDescriptionLabel')}</div>
                      <div className="p-3 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground">{scriptData.scenes[sceneIndex].plot}</p>
                      </div>
                    </div>
                  )}

                  {/* 场景旁白 */}
                  {scriptData?.scenes?.[sceneIndex]?.narration && (
                    <div>
                      <div className="text-sm font-medium mb-2">{t('sceneNarration')}</div>
                      <div className="p-3 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground italic">
                          "{scriptData.scenes[sceneIndex].narration}"
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 编辑区域 */}
            {isEditingSceneVideo && (
              <div className="pt-4 border-t border-border">
                {/* 提示词输入 */}
                <div>
                  <div className="text-sm font-medium mb-2">{t('prompt')}</div>
                  <Textarea
                    value={editedSceneVideoData?.prompt || ''}
                    onChange={(e) =>
                      setters.setEditedSceneVideoData({
                        ...editedSceneVideoData,
                        prompt: e.target.value,
                      })
                    }
                    placeholder={t('promptPlaceholder')}
                    className="min-h-[80px] resize-none"
                  />
                </div>
              </div>
            )}

            {/* 操作按钮 */}
            <div className="flex gap-2 pt-4 border-t border-border">
              {isEditingSceneVideo ? (
                <>
                  <Button variant="outline" onClick={actions.handleCancelEditSceneVideo} className="flex-1">
                    {t('cancel')}
                  </Button>
                  <Button onClick={actions.handleShowSaveEditSceneVideoDialog} className="flex-1">
                    {t('saveChanges')}
                  </Button>
                </>
              ) : (
                <Button onClick={() => setters.setShowSceneVideoPreview(false)} className="flex-1">
                  {t('close')}
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
