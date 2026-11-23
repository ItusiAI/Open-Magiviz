"use client"

import { HardDrive, Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'

import { useWorkflow } from '../workflow-context'

/** 把字节数格式化为可读文本 */
function formatBytes(bytes: number): string {
  if (bytes < 0) return '无限制'
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)}GB`
}

/**
 * 文件大小超限弹窗。
 */
export function WorkflowFileSizeLimitDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showFileSizeLimitDialog, fileSizeLimitMB } = state

  return (
    <Dialog open={showFileSizeLimitDialog} onOpenChange={setters.setShowFileSizeLimitDialog}>
      <DialogContent className="sm:max-w-md">
        <div className="p-2">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 flex items-center justify-center">
                <Sparkles className="w-5 h-5 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-lg font-semibold">{t('fileTooLarge')}</DialogTitle>
                <p className="text-sm text-muted-foreground mt-1">{t('fileSizeLimitDesc', { limit: fileSizeLimitMB })}</p>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="px-6 pb-6">
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              autoFocus
              onClick={() => {
                setters.setShowFileSizeLimitDialog(false)
                actions.openUpgradeDialog()
              }}
              className="px-6 flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              {t('upgrade')}
            </Button>
            <Button variant="ghost" onClick={() => setters.setShowFileSizeLimitDialog(false)} className="px-4">
              {t('cancel')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * 存储空间超限弹窗。
 */
export function WorkflowStorageLimitDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showStorageLimitDialog, storageLimitInfo } = state

  return (
    <Dialog open={showStorageLimitDialog} onOpenChange={setters.setShowStorageLimitDialog}>
      <DialogContent className="sm:max-w-md">
        <div className="p-2">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 flex items-center justify-center bg-muted rounded-full">
                <HardDrive className="w-5 h-5 text-muted-foreground" />
              </div>
              <div>
                <DialogTitle className="text-lg font-semibold">
                  {t('storageLimitReached') || '存储空间已满'}
                </DialogTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  {t('storageLimitDesc') || '您的存储空间已用完，请升级套餐或清理文件'}
                </p>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="px-6 py-4">
          <div className="bg-muted/50 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{t('storageUsed') || '已使用'}</span>
              <span className="font-medium">
                {storageLimitInfo
                  ? `${formatBytes(storageLimitInfo.usedStorage)} / ${formatBytes(storageLimitInfo.storageLimit)}`
                  : '...'}
              </span>
            </div>
            <Progress
              value={
                storageLimitInfo && storageLimitInfo.storageLimit > 0
                  ? (storageLimitInfo.usedStorage / storageLimitInfo.storageLimit) * 100
                  : 0
              }
              className="h-2"
            />
          </div>
        </div>

        <div className="px-6 pb-6">
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              autoFocus
              onClick={() => {
                setters.setShowStorageLimitDialog(false)
                actions.openUpgradeDialog()
              }}
              className="px-6 flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              {t('upgrade')}
            </Button>
            <Button variant="ghost" onClick={() => setters.setShowStorageLimitDialog(false)} className="px-4">
              {t('cancel')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
