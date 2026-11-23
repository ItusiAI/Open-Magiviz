"use client"

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 单个主角「重新生成」确认弹窗。
 */
export function WorkflowRegenerateCharacterDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showRegenerateCharacterDialog, characterToRegenerate } = state

  return (
    <Dialog open={showRegenerateCharacterDialog} onOpenChange={setters.setShowRegenerateCharacterDialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{t('regenerateCharacter')}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
            <div className="w-12 h-12 rounded-full overflow-hidden bg-primary/10 flex items-center justify-center">
              <span className="text-lg">👤</span>
            </div>
            <div className="flex-1">
              <p className="font-medium">{characterToRegenerate?.name || t('characterTitle')}</p>
              <p className="text-sm text-muted-foreground">{t('regenerateCharacterDesc')}</p>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="font-medium text-sm">{t('regenerateWarning')}</h4>
            <ul className="text-sm text-muted-foreground space-y-1 ml-4">
              <li>{t('clearCharacterImage')}</li>
              <li>{t('regenerateCharacterImage')}</li>
              <li>{t('regenerateStoryboardWithCharacter')}</li>
              <li>{t('regenerateSceneVideoWithCharacter')}</li>
              <li>{t('updateFinalVideo')}</li>
            </ul>
          </div>

          <div className="flex gap-3 pt-2">
            <Button variant="outline" onClick={() => setters.setShowRegenerateCharacterDialog(false)} className="flex-1">
              {t('cancel')}
            </Button>
            <Button onClick={actions.handleConfirmRegenerateCharacter} className="flex-1">
              {t('confirmRegenerate')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
