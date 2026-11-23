"use client"

import { Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'

import { useWorkflow } from '../workflow-context'

/**
 * 步骤 1：剧情展示。
 *
 * 展示模型生成的脚本（标题、总时长、比例、场景列表），
 * 并提供「重新生成全部剧情」入口。
 */
export function WorkflowStepScript() {
  const t = useTranslations('operate')
  const { state, actions } = useWorkflow()
  const { scriptData, workflowLoading, workflowPaused } = state

  if (!scriptData) return null

  return (
    <div className="p-6 rounded-lg bg-muted/50 border border-border space-y-4">
      {/* 标题和基本信息 */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <h3 className="text-lg font-bold mb-2">📝 {scriptData.title}</h3>
          <div className="flex flex-col md:flex-row gap-2 text-sm text-muted-foreground">
            <div className="w-full md:w-auto whitespace-nowrap">
              {t('totalDurationLabel', { duration: scriptData.totalDuration })}
            </div>
            <div className="w-full md:w-auto whitespace-nowrap">
              {t('aspectRatioDisplay', { ratio: scriptData.aspectRatio })}
            </div>
            <div className="w-full md:w-auto whitespace-nowrap">
              {t('sceneCountDisplay', { count: scriptData.scenes?.length || 0 })}
            </div>
          </div>
        </div>
      </div>

      {/* 场景详细列表 */}
      <div className="space-y-4">
        <h4 className="font-semibold text-sm flex items-center gap-2">
          <span className="w-2 h-2 bg-primary rounded-full"></span>
          {t('scriptDetailsWithCount', { count: scriptData.scenes?.length || 0 })}
        </h4>
        {scriptData.scenes?.map((scene: any, index: number) => (
          <div key={scene.id} className="p-4 rounded-lg bg-background/50 border border-border space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 border border-primary/20">
                <span className="text-sm font-bold text-primary">{scene.id}</span>
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium">{t('sceneNumberDisplay', { number: scene.id })}</span>
                  <span className="text-muted-foreground">•</span>
                  <span className="text-muted-foreground">{scene.duration}秒</span>
                </div>
              </div>
            </div>

            {/* 剧情描述 */}
            {scene.plot && (
              <div>
                <div className="text-sm font-medium mb-2 flex items-center gap-2">
                  <span className="w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                  {t('scenePlotLabel')}
                </div>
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
        <Button
          variant="outline"
          size="sm"
          onClick={actions.handleShowRegenerateScriptDialog}
          disabled={workflowLoading || workflowPaused}
          className="flex-1"
        >
          {workflowLoading ? (
            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
          ) : (
            <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          )}
          {t('regenerateAllScriptButton')}
        </Button>
      </div>
    </div>
  )
}
