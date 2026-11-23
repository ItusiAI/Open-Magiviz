"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 编辑分镜图后的「保存确认」弹窗。
 */
export function WorkflowSaveEditStoryboardDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const {
    showSaveEditStoryboardDialog,
    editedStoryboardData,
    editingStoryboardIndex,
    storyboardImages,
    storyboardImageFile,
  } = state

  return (
    <Dialog open={showSaveEditStoryboardDialog} onOpenChange={setters.setShowSaveEditStoryboardDialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{t('saveStoryboardEdit')}</DialogTitle>
        </DialogHeader>

        {editedStoryboardData && editingStoryboardIndex !== null && (() => {
          const originalStoryboard = storyboardImages[editingStoryboardIndex]
          const originalUrl = originalStoryboard?.url || ''
          // 检查 URL 是否变化，或者用户是否上传了新图片
          const imageUrlChanged = Boolean(editedStoryboardData.url && editedStoryboardData.url !== originalUrl)
          const imageChanged = imageUrlChanged || Boolean(storyboardImageFile)

          // 检查 prompt 是否被修改
          const currentPrompt = editedStoryboardData.prompt || ''
          const originalPrompt = originalStoryboard?.prompt || ''
          const promptChanged = currentPrompt.trim() !== originalPrompt.trim()

          const hasChanges = imageChanged || promptChanged

          return (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center">
                  <span className="text-lg">🎬</span>
                </div>
                <div className="flex-1">
                  <p className="font-medium">{t('sceneNumber', { number: editingStoryboardIndex + 1 })}</p>
                  <p className="text-sm text-muted-foreground">
                    {hasChanges ? t('saveStoryboardEditDesc') : t('noChanges')}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-medium text-sm">{t('saveStoryboardEditWarning')}</h4>
                <ul className="text-sm text-muted-foreground space-y-1 ml-4">
                  {imageChanged && !promptChanged && (
                    <>
                      <li>{t('replaceStoryboardImage')}</li>
                      <li>{t('regenerateSceneVideo')}</li>
                      <li>{t('updateFinalVideo')}</li>
                    </>
                  )}
                  {promptChanged && !imageChanged && (
                    <>
                      <li>{t('regenerateStoryboardWithNewPrompt')}</li>
                      <li>{t('regenerateSceneVideo')}</li>
                      <li>{t('updateFinalVideo')}</li>
                    </>
                  )}
                  {imageChanged && promptChanged && <li>{t('chooseImageOrPrompt')}</li>}
                  {!hasChanges && <li>{t('noChanges')}</li>}
                </ul>
              </div>

              <div className="flex gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setters.setShowSaveEditStoryboardDialog(false)}
                  className="flex-1"
                >
                  {t('cancel')}
                </Button>
                {hasChanges ? (
                  <Button onClick={actions.handleConfirmSaveEditedStoryboard} className="flex-1">
                    {t('confirmSave')}
                  </Button>
                ) : (
                  <Button variant="outline" disabled className="flex-1">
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
