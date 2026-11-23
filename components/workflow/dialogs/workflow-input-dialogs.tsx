"use client"

import { FolderOpen, Link } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { LibrarySelectorContent } from '@/components/library-selector'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

import { useWorkflow } from '../workflow-context'

/**
 * 素材库选择弹窗。
 */
export function WorkflowLibraryDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showLibraryDialog } = state

  return (
    <Dialog open={showLibraryDialog} onOpenChange={setters.setShowLibraryDialog}>
      <DialogContent className="sm:max-w-5xl max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader className="px-6 pt-6 pb-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
              <FolderOpen className="w-5 h-5 text-primary" />
            </div>
            <div>
              <DialogTitle className="text-lg font-semibold">{t('selectFromLibrary') || '从素材库选择'}</DialogTitle>
              <p className="text-sm text-muted-foreground mt-1">
                {t('selectFromLibraryDesc') || '选择已上传或生成的素材'}
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="px-6 pb-6 flex-1 overflow-y-auto min-h-0">
          <LibrarySelectorContent
            onSelect={(url) => {
              actions.addImageUrl(url)
              setters.setShowLibraryDialog(false)
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * 链接输入弹窗（用于把外部图片 URL 加入输入区）。
 */
export function WorkflowLinkInputDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showLinkInput, linkInput } = state

  return (
    <Dialog open={showLinkInput} onOpenChange={setters.setShowLinkInput}>
      <DialogContent className="sm:max-w-lg p-0 overflow-hidden">
        <div className="p-6 pb-4">
          <DialogHeader className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <Link className="w-5 h-5 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-lg font-semibold">{t('addLinkTitle')}</DialogTitle>
                <p className="text-sm text-muted-foreground mt-1">{t('addLinkDesc')}</p>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="px-6 pb-6">
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">{t('linkLabel')}</label>
              <Input
                placeholder={t('linkPlaceholder')}
                value={linkInput}
                onChange={(e) => setters.setLinkInput(e.target.value)}
                onKeyDown={actions.handleLinkInputKeyDown}
                className="h-11"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => {
                  setters.setShowLinkInput(false)
                  setters.setLinkInput('')
                }}
                className="px-4"
              >
                {t('cancel')}
              </Button>
              <Button onClick={actions.handleAddLink} disabled={!linkInput.trim()} className="px-6">
                <Link className="w-4 h-4 mr-2" />
                {t('addLink')}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
