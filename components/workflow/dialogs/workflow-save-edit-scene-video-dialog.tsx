"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 编辑剧情视频后的「保存确认」弹窗。
 */
export function WorkflowSaveEditSceneVideoDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showSaveEditSceneVideoDialog, editedSceneVideoData, editingSceneVideoIndex, sceneVideos } = state

  return (
    <Dialog open={showSaveEditSceneVideoDialog} onOpenChange={setters.setShowSaveEditSceneVideoDialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{t('saveSceneVideoEdit')}</DialogTitle>
        </DialogHeader>

        {editedSceneVideoData && editingSceneVideoIndex !== null && (() => {
          const originalSceneVideo = sceneVideos[editingSceneVideoIndex]
          // 更宽松的比较，处理空值和空格
          const currentPrompt = editedSceneVideoData.prompt || ''
          const originalPrompt = originalSceneVideo?.prompt || ''
          const promptChanged = currentPrompt.trim() !== originalPrompt.trim()

          return (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center">
                  <span className="text-lg">🎥</span>
                </div>
                <div className="flex-1">
                  <p className="font-medium">{t('sceneNumber', { number: editingSceneVideoIndex + 1 })}</p>
                  <p className="text-sm text-muted-foreground">
                    {promptChanged ? t('saveSceneVideoEditDesc') : t('noChanges')}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-medium text-sm">{t('saveSceneVideoEditWarning')}</h4>
                <ul className="text-sm text-muted-foreground space-y-1 ml-4">
                  {promptChanged && (
                    <>
                      <li>{t('regenerateSceneVideoFromEdit')}</li>
                      <li>{t('updateFinalVideo')}</li>
                    </>
                  )}
                  {!promptChanged && <li>{t('noChanges')}</li>}
                </ul>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setters.setShowSaveEditSceneVideoDialog(false)}
                  className="w-full sm:flex-1"
                >
                  {t('cancel')}
                </Button>
                {promptChanged ? (
                  <Button onClick={actions.handleConfirmSaveEditedSceneVideo} className="w-full sm:flex-1">
                    {t('confirmSave')}
                  </Button>
                ) : (
                  <Button variant="outline" disabled className="w-full sm:flex-1">
                    {t('noChanges')}
                  </Button>
                )}
              </div>
            </div>
          )
        })()}
      </DialogContent>
    </Dialog>
  )
}
