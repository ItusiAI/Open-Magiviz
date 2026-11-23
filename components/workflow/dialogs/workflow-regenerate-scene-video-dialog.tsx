"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 单个剧情视频「重新生成」确认弹窗。
 */
export function WorkflowRegenerateSceneVideoDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showRegenerateSceneVideoDialog, sceneVideoToRegenerate, scriptData } = state

  return (
    <Dialog open={showRegenerateSceneVideoDialog} onOpenChange={setters.setShowRegenerateSceneVideoDialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{t('regenerateSceneVideoTitle')}</DialogTitle>
        </DialogHeader>

        {sceneVideoToRegenerate !== null && scriptData?.scenes?.[sceneVideoToRegenerate] && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
              <div className="w-12 h-12 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center">
                <span className="text-lg">🎥</span>
              </div>
              <div className="flex-1">
                <p className="font-medium">{t('sceneNumber', { number: sceneVideoToRegenerate + 1 })}</p>
                <p className="text-sm text-muted-foreground">{t('regenerateSceneVideoDesc')}</p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-medium text-sm">{t('regenerateWarning')}</h4>
              <ul className="text-sm text-muted-foreground space-y-1 ml-4">
                <li>{t('clearSceneVideo')}</li>
                <li>{t('regenerateVideoSegment')}</li>
                <li>{t('updateFinalVideo')}</li>
              </ul>
            </div>

            <div className="flex gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => setters.setShowRegenerateSceneVideoDialog(false)}
                className="flex-1"
              >
                {t('cancel')}
              </Button>
              <Button onClick={actions.handleConfirmRegenerateSceneVideo} className="flex-1">
                {t('confirmRegenerate')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
