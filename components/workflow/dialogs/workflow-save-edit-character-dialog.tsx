"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 编辑主角后的「保存确认」弹窗。
 *
 * 对比原始角色数据，判断图片 / 提示词是否变化，并列出受影响的产物。
 */
export function WorkflowSaveEditCharacterDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showSaveEditCharacterDialog, editedCharacterData, characterData, characterImageFile } = state

  return (
    <Dialog open={showSaveEditCharacterDialog} onOpenChange={setters.setShowSaveEditCharacterDialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{t('saveCharacterEdit')}</DialogTitle>
        </DialogHeader>

        {editedCharacterData && characterData && (() => {
          const originalCharacter = characterData.find((char: any) => char.id === editedCharacterData.id)
          const originalImageUrl = originalCharacter
            ? (originalCharacter.imageUrl ?? originalCharacter.thumbnailUrl ?? '')
            : ''
          // 检查 URL 是否变化，或者用户是否上传了新图片
          const imageUrlChanged = Boolean(
            editedCharacterData.imageUrl && editedCharacterData.imageUrl !== originalImageUrl
          )
          const imageChanged = imageUrlChanged || Boolean(characterImageFile)

          // 检查 prompt 是否被修改 - 更宽松的比较
          const originalPrompt = originalCharacter
            ? (originalCharacter.generationPrompt ??
              originalCharacter.prompt ??
              originalCharacter.generation_prompt ??
              '')
            : ''
          const currentPrompt = editedCharacterData.generationPrompt || editedCharacterData.prompt || ''
          const promptChanged = currentPrompt.trim() !== originalPrompt.trim()

          const hasChanges = imageChanged || promptChanged

          return (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center">
                  <span className="text-lg">👤</span>
                </div>
                <div className="flex-1">
                  <p className="font-medium">{editedCharacterData.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {hasChanges ? t('saveCharacterEditDesc') : t('noChanges')}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-medium text-sm">{t('saveCharacterEditWarning')}</h4>
                <ul className="text-sm text-muted-foreground space-y-1 ml-4">
                  {imageChanged && !promptChanged && (
                    <>
                      <li>{t('replaceCharacterImage')}</li>
                      <li>{t('regenerateStoryboardWithCharacter')}</li>
                      <li>{t('regenerateSceneVideoWithCharacter')}</li>
                      <li>{t('updateFinalVideo')}</li>
                    </>
                  )}
                  {promptChanged && !imageChanged && (
                    <>
                      <li>{t('regenerateCharacterWithNewPrompt')}</li>
                      <li>{t('regenerateStoryboardWithCharacter')}</li>
                      <li>{t('regenerateSceneVideoWithCharacter')}</li>
                      <li>{t('updateFinalVideo')}</li>
                    </>
                  )}
                  {imageChanged && promptChanged && (
                    <>
                      <li>{t('replaceCharacterImage')}</li>
                      <li>{t('regenerateStoryboardWithCharacter')}</li>
                      <li>{t('regenerateSceneVideoWithCharacter')}</li>
                      <li>{t('updateFinalVideo')}</li>
                    </>
                  )}
                  {!hasChanges && <li>{t('noChanges')}</li>}
                </ul>
              </div>

              <div className="flex gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setters.setShowSaveEditCharacterDialog(false)}
                  className="flex-1"
                >
                  {t('cancel')}
                </Button>
                {hasChanges ? (
                  <Button onClick={actions.handleConfirmSaveEditedCharacter} className="flex-1">
                    {t('saveCharacter')}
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
