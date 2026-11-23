"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 「重新生成全部剧情」确认弹窗。
 *
 * 该操作会清空所有下游产物并重跑整个工作流。
 */
export function WorkflowRegenerateScriptDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showRegenerateScriptDialog } = state

  return (
    <Dialog open={showRegenerateScriptDialog} onOpenChange={setters.setShowRegenerateScriptDialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{t('regenerateAllScript')}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
            <div className="w-12 h-12 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center">
              <span className="text-lg">📄</span>
            </div>
            <div className="flex-1">
              <p className="text-sm text-muted-foreground">{t('regenerateAllScriptDesc')}</p>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="font-medium text-sm">{t('regenerateAllScriptWarning')}</h4>
            <ul className="text-sm text-muted-foreground space-y-1 ml-4">
              <li>{t('clearAllScenes')}</li>
              <li>{t('clearAllCharacters')}</li>
              <li>{t('clearAllStoryboards')}</li>
              <li>{t('clearAllSceneVideos')}</li>
              <li>{t('clearFinalVideo')}</li>
              <li>{t('regenerateWorkflow')}</li>
            </ul>
          </div>

          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              onClick={() => setters.setShowRegenerateScriptDialog(false)}
              className="flex-1"
            >
              {t('cancel')}
            </Button>
            <Button onClick={actions.handleConfirmRegenerateScript} className="flex-1">
              {t('confirmRegenerate')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
