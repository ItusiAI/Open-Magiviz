"use client"

import { Clock, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 剧情详情预览弹窗（编辑功能已禁用）。
 */
export function WorkflowScriptPreviewDialog() {
  const t = useTranslations('operate')
  const { state, setters } = useWorkflow()
  const { showScriptPreview, scriptData } = state

  return (
    <Dialog
      open={showScriptPreview}
      onOpenChange={(open) => {
        setters.setShowScriptPreview(open)
        if (!open) {
          setters.setIsEditingScript(false)
          setters.setEditedScriptData(null)
        }
      }}
    >
      <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{t('scriptDetails')}</DialogTitle>
        </DialogHeader>
        {scriptData && (
          <div className="space-y-4">
            {/* 标题和基本信息 */}
            <div>
              <h3 className="text-lg font-bold mb-2">{scriptData.title}</h3>
              <div className="flex gap-4 text-sm text-muted-foreground items-center whitespace-nowrap">
                <span>
                  {t('durationLabel')} {scriptData.totalDuration}
                  {t('seconds')}
                </span>
                <span className="flex items-center gap-2 whitespace-nowrap">
                  {t('aspectRatioLabel')}
                  <span>{scriptData.aspectRatio}</span>
                </span>
                <span>
                  {t('sceneCount')} {scriptData.scenes?.length || 0}
                </span>
              </div>
            </div>

            {/* 剧情场景列表 */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold">{t('sceneList')}</h4>
              </div>

              {scriptData.scenes?.map((scene: any) => (
                <div
                  key={scene.id}
                  className={`p-4 rounded-lg border space-y-2 ${
                    scene.isGenerating ? 'bg-muted/30 border-dashed animate-pulse' : 'bg-muted/50 border-border'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-1 rounded bg-primary/10 text-primary text-xs font-mono">
                        {scene.isGenerating ? (
                          <span className="flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            {t('generating')}
                          </span>
                        ) : (
                          t('sceneNumber', { number: scene.id })
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        <Clock className="w-3 h-3 inline mr-1" />
                        {scene.duration}
                        {t('seconds')}
                      </span>
                    </div>
                  </div>

                  {/* 剧情描述 */}
                  {scene.plot && (
                    <div>
                      <p className="text-sm font-medium mb-1">{t('sceneDescription')}</p>
                      <div className="p-3 rounded-lg bg-blue-50/50 border border-blue-200/50">
                        <p className="text-sm text-blue-900 leading-relaxed">{scene.plot}</p>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* 操作按钮 */}
            <div className="flex gap-2 pt-4 border-t border-border">
              <Button onClick={() => setters.setShowScriptPreview(false)} className="flex-1">
                {t('close')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
