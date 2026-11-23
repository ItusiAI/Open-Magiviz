"use client"

import { Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

import { useWorkflow } from '../workflow-context'
import { WORKFLOW_STEPS } from '../workflow-steps'
import type { WorkflowStep } from '../workflow-types'

/**
 * 工作流步骤指示器。
 *
 * 展示 5 个步骤的当前进度（未开始 / 进行中 / 已完成），
 * 并承载「暂停/继续」与「继续生成」两个控制按钮。
 */
export function WorkflowStepIndicator() {
  const t = useTranslations('operate')
  const { state, actions } = useWorkflow()
  const {
    workflowStep,
    workflowLoading,
    workflowPaused,
    isGenerating,
    scriptData,
    characterData,
    storyboardImages,
    sceneVideos,
    videoData,
    currentProjectId,
  } = state

  /** 每个步骤是否已经完成（依据产物是否存在） */
  const isStepDone = (step: WorkflowStep): boolean => {
    switch (step) {
      case 'script':
        return Boolean(scriptData)
      case 'character':
        return characterData.length > 0
      case 'storyboard':
        return storyboardImages.length > 0
      case 'scenes':
        return sceneVideos.length > 0
      case 'video':
        return Boolean(videoData)
      default:
        return false
    }
  }

  /** 每个步骤的展示数量 */
  const getStepCount = (step: WorkflowStep): number => {
    switch (step) {
      case 'script':
        return scriptData?.scenes?.length || 0
      case 'character':
        return characterData.length
      case 'storyboard':
        return storyboardImages.length
      case 'scenes':
        return sceneVideos.length
      case 'video':
        return videoData ? 1 : 0
      default:
        return 0
    }
  }

  return (
    <div className="flex flex-col sm:flex-row gap-2 md:gap-3 overflow-x-auto justify-center items-center">
      {WORKFLOW_STEPS.map(({ step, order, countKey }) => {
        const done = isStepDone(step)
        const active = workflowStep === step
        return (
          <div
            key={step}
            className={cn(
              'flex items-center gap-2 px-3 py-2 rounded-lg border transition-all',
              active
                ? 'bg-primary/10 border-primary'
                : done
                  ? 'bg-green-500/10 border-green-500'
                  : 'bg-muted border-border'
            )}
          >
            <div
              className={cn(
                'w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold',
                active
                  ? 'bg-primary text-primary-foreground'
                  : done
                    ? 'bg-green-500 text-white'
                    : 'bg-muted-foreground/20 text-muted-foreground'
              )}
            >
              {done ? '✓' : order}
            </div>
            <span className="text-sm font-medium">
              {step === 'video' ? t('workflow.step5') : t(countKey, { count: getStepCount(step) })}
            </span>
            {active && workflowLoading && <Loader2 className="w-4 h-4 animate-spin ml-auto" />}
          </div>
        )
      })}

      {/* 工作流控制按钮 */}
      {(isGenerating || workflowPaused) && (
        <div
          className={cn(
            'flex items-center gap-2 px-3 py-2 rounded-lg border transition-all cursor-pointer',
            workflowPaused ? 'bg-primary/10 border-primary' : 'bg-muted border-border hover:bg-muted/80'
          )}
          onClick={() => {
            console.log('暂停按钮被点击')
            actions.handlePauseResumeWorkflow()
          }}
        >
          <div
            className={cn(
              'w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold',
              workflowPaused ? 'bg-primary text-primary-foreground' : 'bg-muted-foreground/20 text-muted-foreground'
            )}
          >
            {workflowPaused ? '▶' : '⏸'}
          </div>
          <span className="text-sm font-medium">
            {workflowPaused ? t('resumeWorkflow') : t('pauseWorkflow')}
          </span>
        </div>
      )}

      {/* 单独重试当前版本未完成的步骤。 */}
      {currentProjectId && scriptData && !isGenerating && !workflowPaused && !workflowLoading && !videoData?.url && (
        <div
          className={cn(
            'flex items-center gap-2 px-3 py-2 rounded-lg border transition-all cursor-pointer',
            'bg-muted border-border hover:bg-muted/80'
          )}
          onClick={actions.handleResumeContinue}
        >
          <div className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold bg-primary text-primary-foreground">
            ▶
          </div>
          <span className="text-sm font-medium">{t('resume.continueButton')}</span>
        </div>
      )}
    </div>
  )
}
