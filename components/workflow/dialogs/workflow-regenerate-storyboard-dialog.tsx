"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 单个分镜图「重新生成」确认弹窗。
 */
export function WorkflowRegenerateStoryboardDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showRegenerateStoryboardDialog, storyboardToRegenerate, scriptData } = state

  return (
    <Dialog open={showRegenerateStoryboardDialog} onOpenChange={setters.setShowRegenerateStoryboardDialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{t('regenerateStoryboard')}</DialogTitle>
        </DialogHeader>

        {storyboardToRegenerate !== null && scriptData?.scenes?.[storyboardToRegenerate] && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
              <div className="w-12 h-12 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center">
                <span className="text-lg">🎬</span>
              </div>
              <div className="flex-1">
                <p className="font-medium">{t('sceneNumber', { number: storyboardToRegenerate + 1 })}</p>
                <p className="text-sm text-muted-foreground">{t('regenerateStoryboardDesc')}</p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-medium text-sm">{t('regenerateWarning')}</h4>
              <ul className="text-sm text-muted-foreground space-y-1 ml-4">
                <li>{t('clearStoryboard')}</li>
                <li>{t('regenerateStoryboardImage')}</li>
                <li>{t('regenerateSceneVideo')}</li>
                <li>{t('updateFinalVideo')}</li>
              </ul>
            </div>

            <div className="flex gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => setters.setShowRegenerateStoryboardDialog(false)}
                className="flex-1"
              >
                {t('cancel')}
              </Button>
              <Button onClick={actions.handleConfirmRegenerateStoryboard} className="flex-1">
                {t('confirmRegenerate')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
